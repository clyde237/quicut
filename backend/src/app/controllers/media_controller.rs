use axum::{
    extract::{Multipart, Path, State},
    http::StatusCode,
    Json,
};
use chrono::Utc;
use sqlx::Row;
use tokio::io::AsyncWriteExt;
use uuid::Uuid;

use crate::{
    app::{
        jobs::worker::spawn_media_processing_job,
        models::media::MediaAsset,
        services::ffmpeg_service::{generate_thumbnail, probe_media},
        state::AppState,
    },
    error::{AppError, AppResult},
};

fn row_to_media(row: sqlx::sqlite::SqliteRow) -> AppResult<MediaAsset> {
    let has_audio: i64 = row.try_get("has_audio")?;
    Ok(MediaAsset {
        id: row.try_get("id")?,
        project_id: row.try_get("project_id")?,
        name: row.try_get("name")?,
        media_type: row.try_get("media_type")?,
        mime_type: row.try_get("mime_type")?,
        file_path: row.try_get("file_path")?,
        proxy_path: row.try_get("proxy_path")?,
        thumbnail_path: row.try_get("thumbnail_path")?,
        waveform_json: row.try_get("waveform_json")?,
        duration_ms: row.try_get("duration_ms")?,
        width: row.try_get("width")?,
        height: row.try_get("height")?,
        has_audio: has_audio != 0,
        size_bytes: row.try_get("size_bytes")?,
        proxy_status: row.try_get("proxy_status")?,
        created_at: row.try_get("created_at")?,
    })
}

fn infer_media_type(mime: &str, filename: &str) -> Option<&'static str> {
    if mime.starts_with("video/") {
        return Some("video");
    }
    if mime.starts_with("image/") {
        return Some("image");
    }
    if mime.starts_with("audio/") {
        return Some("audio");
    }
    let ext = filename.rsplit('.').next().unwrap_or("").to_lowercase();
    match ext.as_str() {
        "mp4" | "mov" | "webm" | "mkv" | "avi" => Some("video"),
        "png" | "jpg" | "jpeg" | "webp" | "gif" => Some("image"),
        "mp3" | "wav" | "aac" | "m4a" | "ogg" | "flac" => Some("audio"),
        _ => None,
    }
}

/// GET /api/projects/:project_id/media
pub async fn index(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
) -> AppResult<Json<Vec<MediaAsset>>> {
    let rows = sqlx::query(
        "SELECT * FROM media_assets WHERE project_id = ? ORDER BY created_at DESC",
    )
    .bind(&project_id)
    .fetch_all(&state.db)
    .await?;

    let mut list = Vec::with_capacity(rows.len());
    for row in rows {
        list.push(row_to_media(row)?);
    }
    Ok(Json(list))
}

/// POST /api/projects/:project_id/media
pub async fn upload(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    mut multipart: Multipart,
) -> AppResult<(StatusCode, Json<Vec<MediaAsset>>)> {
    // Ensure project exists
    let exists = sqlx::query("SELECT id FROM projects WHERE id = ?")
        .bind(&project_id)
        .fetch_optional(&state.db)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound("Projet introuvable".to_string()));
    }

    let mut uploaded = Vec::new();

    while let Some(mut field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("Erreur upload multipart : {}", e)))?
    {
        let orig_name = field
            .file_name()
            .map(|s| s.to_string())
            .unwrap_or_else(|| "media.bin".to_string());
        let mime_type = field
            .content_type()
            .map(|s| s.to_string())
            .unwrap_or_else(|| "application/octet-stream".to_string());

        let media_type = infer_media_type(&mime_type, &orig_name).ok_or_else(|| {
            AppError::BadRequest(format!("Format de fichier non supporté : {}", orig_name))
        })?;

        let media_id = Uuid::new_v4().to_string();
        let ext = orig_name
            .rsplit('.')
            .next()
            .filter(|e| !e.is_empty() && e.len() <= 8)
            .unwrap_or("bin");
        let stored_filename = format!("{}.{}", media_id, ext);
        let abs_path = state.storage.media_path(&stored_filename);
        let rel_path = format!("media/{}", stored_filename);

        let mut file = tokio::fs::File::create(&abs_path).await?;
        let mut size_bytes: i64 = 0;
        while let Some(chunk) = field
            .chunk()
            .await
            .map_err(|e| AppError::BadRequest(format!("Erreur lecture flux : {}", e)))?
        {
            size_bytes += chunk.len() as i64;
            file.write_all(&chunk).await?;
        }
        file.flush().await?;

        let meta = probe_media(&state.config.ffprobe_bin, &abs_path).await?;
        let duration_ms = if media_type == "image" {
            5000 // Default 5s for images
        } else {
            meta.duration_ms.max(100)
        };

        let mut thumbnail_rel: Option<String> = None;
        if media_type == "video" || media_type == "image" {
            let thumb_filename = format!("{}.jpg", media_id);
            let thumb_abs = state.storage.thumbnail_path(&thumb_filename);
            if generate_thumbnail(&state.config.ffmpeg_bin, &abs_path, &thumb_abs, media_type)
                .await
                .is_ok()
            {
                thumbnail_rel = Some(format!("thumbnails/{}", thumb_filename));
            }
        }

        let proxy_status = if media_type == "video" && meta.width > 1280 {
            "pending".to_string()
        } else {
            "ready".to_string()
        };

        let now = Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT INTO media_assets (id, project_id, name, media_type, mime_type, file_path, proxy_path, thumbnail_path, waveform_json, duration_ms, width, height, has_audio, size_bytes, proxy_status, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&media_id)
        .bind(&project_id)
        .bind(&orig_name)
        .bind(media_type)
        .bind(&mime_type)
        .bind(&rel_path)
        .bind(&thumbnail_rel)
        .bind(duration_ms)
        .bind(meta.width)
        .bind(meta.height)
        .bind(if meta.has_audio { 1i64 } else { 0i64 })
        .bind(size_bytes)
        .bind(&proxy_status)
        .bind(&now)
        .execute(&state.db)
        .await?;

        let asset = MediaAsset {
            id: media_id.clone(),
            project_id: project_id.clone(),
            name: orig_name,
            media_type: media_type.to_string(),
            mime_type,
            file_path: rel_path.clone(),
            proxy_path: None,
            thumbnail_path: thumbnail_rel,
            waveform_json: None,
            duration_ms,
            width: meta.width,
            height: meta.height,
            has_audio: meta.has_audio,
            size_bytes,
            proxy_status,
            created_at: now,
        };

        spawn_media_processing_job(
            state.clone(),
            media_id,
            project_id.clone(),
            media_type.to_string(),
            rel_path,
            meta.width,
            meta.has_audio,
        );

        uploaded.push(asset);
    }

    if uploaded.is_empty() {
        return Err(AppError::BadRequest("Aucun fichier reçu".to_string()));
    }

    Ok((StatusCode::CREATED, Json(uploaded)))
}

/// DELETE /api/media/:id
pub async fn destroy(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> AppResult<StatusCode> {
    let row = sqlx::query("SELECT file_path, proxy_path, thumbnail_path FROM media_assets WHERE id = ?")
        .bind(&id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Média introuvable".to_string()))?;

    let file_path: String = row.try_get("file_path")?;
    let proxy_path: Option<String> = row.try_get("proxy_path")?;
    let thumb_path: Option<String> = row.try_get("thumbnail_path")?;

    sqlx::query("DELETE FROM media_assets WHERE id = ?")
        .bind(&id)
        .execute(&state.db)
        .await?;

    state
        .storage
        .remove_if_exists(&state.storage.resolve_relative(&file_path))
        .await;
    if let Some(p) = proxy_path {
        state
            .storage
            .remove_if_exists(&state.storage.resolve_relative(&p))
            .await;
    }
    if let Some(t) = thumb_path {
        state
            .storage
            .remove_if_exists(&state.storage.resolve_relative(&t))
            .await;
    }

    Ok(StatusCode::NO_CONTENT)
}
