use std::{collections::HashMap, process::Stdio};
use chrono::Utc;
use sqlx::Row;
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::Command,
};

use crate::app::{
    models::{
        export_job::WsEvent,
        project::TimelineProject,
    },
    services::ffmpeg_service::{
        compile_export_args, extract_waveform, generate_proxy, probe_libplacebo,
        MediaSourceInfo,
    },
    state::AppState,
};

/// Background job: generate lightweight proxy & audio waveform for uploaded media.
pub fn spawn_media_processing_job(
    state: AppState,
    media_id: String,
    project_id: String,
    media_type: String,
    file_rel_path: String,
    width: i64,
    has_audio: bool,
) {
    tokio::spawn(async move {
        let input_path = state.storage.resolve_relative(&file_rel_path);
        let mut proxy_rel: Option<String> = None;
        let mut proxy_status = "ready".to_string();
        let mut waveform_json: Option<String> = None;

        if media_type == "video" && width > 1280 {
            let _ = sqlx::query("UPDATE media_assets SET proxy_status = 'processing' WHERE id = ?")
                .bind(&media_id)
                .execute(&state.db)
                .await;

            let proxy_name = format!("{}.mp4", media_id);
            let proxy_abs = state.storage.proxy_path(&proxy_name);
            match generate_proxy(&state.config.ffmpeg_bin, &input_path, &proxy_abs).await {
                Ok(_) => {
                    proxy_rel = Some(format!("proxies/{}", proxy_name));
                    proxy_status = "ready".to_string();
                }
                Err(err) => {
                    tracing::warn!("Proxy generation failed for {}: {}", media_id, err);
                    proxy_status = "failed".to_string();
                }
            }
        }

        if has_audio || media_type == "audio" {
            if let Ok(peaks) = extract_waveform(&state.config.ffmpeg_bin, &input_path).await {
                if !peaks.is_empty() {
                    waveform_json = serde_json::to_string(&peaks).ok();
                }
            }
        }

        let _ = sqlx::query(
            "UPDATE media_assets SET proxy_path = COALESCE(?, proxy_path), proxy_status = ?, waveform_json = COALESCE(?, waveform_json) WHERE id = ?",
        )
        .bind(&proxy_rel)
        .bind(&proxy_status)
        .bind(&waveform_json)
        .bind(&media_id)
        .execute(&state.db)
        .await;

        let thumb_row = sqlx::query("SELECT thumbnail_path FROM media_assets WHERE id = ?")
            .bind(&media_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
        let thumbnail_path = thumb_row.and_then(|r| r.try_get::<Option<String>, _>("thumbnail_path").ok().flatten());

        state.emit_ws(WsEvent::MediaProxyReady {
            media_id,
            project_id,
            proxy_status,
            proxy_path: proxy_rel,
            thumbnail_path,
            waveform_json,
        });
    });
}

/// Background job: compile FFmpeg filter_complex and execute video export with live WS progress.
pub fn spawn_export_job(
    state: AppState,
    job_id: String,
    project_id: String,
    timeline: TimelineProject,
    aspect_ratio: String,
    resolution: String,
    fps: u32,
) {
    tokio::spawn(async move {
        let now = Utc::now().to_rfc3339();
        let _ = sqlx::query(
            "UPDATE export_jobs SET status = 'running', progress = 1, updated_at = ? WHERE id = ?",
        )
        .bind(&now)
        .bind(&job_id)
        .execute(&state.db)
        .await;

        state.emit_ws(WsEvent::ExportProgress {
            job_id: job_id.clone(),
            project_id: project_id.clone(),
            aspect_ratio: aspect_ratio.clone(),
            status: "running".to_string(),
            progress: 1,
            output_path: None,
            error_message: None,
        });

        let result = run_export(&state, &job_id, &project_id, &timeline, &aspect_ratio, &resolution, fps).await;
        let done_at = Utc::now().to_rfc3339();

        match result {
            Ok(rel_output) => {
                let _ = sqlx::query(
                    "UPDATE export_jobs SET status = 'completed', progress = 100, output_path = ?, updated_at = ? WHERE id = ?",
                )
                .bind(&rel_output)
                .bind(&done_at)
                .bind(&job_id)
                .execute(&state.db)
                .await;

                state.emit_ws(WsEvent::ExportProgress {
                    job_id,
                    project_id,
                    aspect_ratio,
                    status: "completed".to_string(),
                    progress: 100,
                    output_path: Some(rel_output),
                    error_message: None,
                });
            }
            Err(err_msg) => {
                tracing::error!("Export job {} failed: {}", job_id, err_msg);
                let _ = sqlx::query(
                    "UPDATE export_jobs SET status = 'failed', error_message = ?, updated_at = ? WHERE id = ?",
                )
                .bind(&err_msg)
                .bind(&done_at)
                .bind(&job_id)
                .execute(&state.db)
                .await;

                state.emit_ws(WsEvent::ExportProgress {
                    job_id,
                    project_id,
                    aspect_ratio,
                    status: "failed".to_string(),
                    progress: 0,
                    output_path: None,
                    error_message: Some(err_msg),
                });
            }
        }
    });
}

async fn run_export(
    state: &AppState,
    job_id: &str,
    project_id: &str,
    timeline: &TimelineProject,
    aspect_ratio: &str,
    resolution: &str,
    fps: u32,
) -> Result<String, String> {
    let rows = sqlx::query("SELECT id, file_path, has_audio FROM media_assets WHERE project_id = ?")
        .bind(project_id)
        .fetch_all(&state.db)
        .await
        .map_err(|e| format!("DB error: {}", e))?;

    let mut media_map = HashMap::new();
    for row in rows {
        let id: String = row.try_get("id").map_err(|e| e.to_string())?;
        let rel_path: String = row.try_get("file_path").map_err(|e| e.to_string())?;
        let has_audio: i64 = row.try_get("has_audio").unwrap_or(0);
        let abs = state.storage.resolve_relative(&rel_path);
        media_map.insert(
            id,
            MediaSourceInfo {
                file_path: abs.to_string_lossy().to_string(),
                has_audio: has_audio != 0,
            },
        );
    }

    let safe_ratio = aspect_ratio.replace(':', "x");
    let filename = format!("{}_{}_{}.mp4", job_id, safe_ratio, resolution);
    let output_abs = state.storage.export_path(&filename);
    let output_rel = format!("exports/{}", filename);

    // Effets ISF : shaders libplacebo générés à la volée, si le GPU suit.
    let isf_dir = state.storage.root.join("isf");
    let isf_enabled = probe_libplacebo(&state.config.ffmpeg_bin).await;
    let isf_path = if isf_enabled {
        let _ = tokio::fs::create_dir_all(&isf_dir).await;
        Some(isf_dir.as_path())
    } else {
        None
    };

    let (args, total_ms) = compile_export_args(
        timeline,
        &media_map,
        &output_abs,
        aspect_ratio,
        resolution,
        fps,
        isf_path,
    )
    .map_err(|e| e.to_string())?;

    let mut child = Command::new(&state.config.ffmpeg_bin)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Impossible de démarrer FFmpeg : {}", e))?;

    let stdout = child.stdout.take().ok_or("Missing ffmpeg stdout")?;
    let stderr = child.stderr.take().ok_or("Missing ffmpeg stderr")?;

    let stderr_task = tokio::spawn(async move {
        let mut reader = BufReader::new(stderr).lines();
        let mut last_lines = Vec::new();
        while let Ok(Some(line)) = reader.next_line().await {
            last_lines.push(line);
            if last_lines.len() > 25 {
                last_lines.remove(0);
            }
        }
        last_lines.join("\n")
    });

    let mut reader = BufReader::new(stdout).lines();
    let mut last_pct: i64 = 1;
    while let Ok(Some(line)) = reader.next_line().await {
        if let Some(val) = line.strip_prefix("out_time_ms=") {
            if let Ok(us) = val.trim().parse::<u64>() {
                // FFmpeg out_time_ms is actually in microseconds!
                let current_ms = us / 1000;
                let pct = ((current_ms as f64 / total_ms.max(1) as f64) * 98.0)
                    .round()
                    .clamp(1.0, 99.0) as i64;
                if pct > last_pct {
                    last_pct = pct;
                    let _ = sqlx::query("UPDATE export_jobs SET progress = ? WHERE id = ?")
                        .bind(pct)
                        .bind(job_id)
                        .execute(&state.db)
                        .await;
                    state.emit_ws(WsEvent::ExportProgress {
                        job_id: job_id.to_string(),
                        project_id: project_id.to_string(),
                        aspect_ratio: aspect_ratio.to_string(),
                        status: "running".to_string(),
                        progress: pct,
                        output_path: None,
                        error_message: None,
                    });
                }
            }
        }
    }

    let status = child.wait().await.map_err(|e| e.to_string())?;
    let stderr_tail = stderr_task.await.unwrap_or_default();

    if !status.success() {
        return Err(format!("FFmpeg a échoué : {}", stderr_tail));
    }

    Ok(output_rel)
}
