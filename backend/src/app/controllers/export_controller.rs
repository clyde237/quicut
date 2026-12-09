use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use chrono::Utc;
use sqlx::Row;
use uuid::Uuid;

use crate::{
    app::{
        jobs::worker::spawn_export_job,
        models::{
            export_job::{CreateExportRequest, ExportJob},
            project::TimelineProject,
        },
        state::AppState,
    },
    error::{AppError, AppResult},
};

fn row_to_export(row: sqlx::sqlite::SqliteRow) -> AppResult<ExportJob> {
    Ok(ExportJob {
        id: row.try_get("id")?,
        project_id: row.try_get("project_id")?,
        aspect_ratio: row.try_get("aspect_ratio")?,
        resolution: row.try_get("resolution")?,
        fps: row.try_get("fps")?,
        status: row.try_get("status")?,
        progress: row.try_get("progress")?,
        output_path: row.try_get("output_path")?,
        error_message: row.try_get("error_message")?,
        created_at: row.try_get("created_at")?,
        updated_at: row.try_get("updated_at")?,
    })
}

/// GET /api/projects/:project_id/exports
pub async fn index(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
) -> AppResult<Json<Vec<ExportJob>>> {
    let rows = sqlx::query(
        "SELECT * FROM export_jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 30",
    )
    .bind(&project_id)
    .fetch_all(&state.db)
    .await?;

    let mut list = Vec::with_capacity(rows.len());
    for row in rows {
        list.push(row_to_export(row)?);
    }
    Ok(Json(list))
}

/// POST /api/projects/:project_id/exports
pub async fn store(
    State(state): State<AppState>,
    Path(project_id): Path<String>,
    Json(payload): Json<CreateExportRequest>,
) -> AppResult<(StatusCode, Json<Vec<ExportJob>>)> {
    if payload.aspect_ratios.is_empty() {
        return Err(AppError::BadRequest(
            "Sélectionnez au moins un format d'export (16:9, 9:16, 1:1, 4:5)".to_string(),
        ));
    }

    let proj_row = sqlx::query("SELECT timeline_json FROM projects WHERE id = ?")
        .bind(&project_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Projet introuvable".to_string()))?;

    let timeline_json: String = proj_row.try_get("timeline_json")?;
    let timeline: TimelineProject = serde_json::from_str(&timeline_json)?;
    let fps = payload.fps.clamp(24, 60);
    let resolution = if payload.resolution == "720p" {
        "720p".to_string()
    } else {
        "1080p".to_string()
    };

    let mut jobs = Vec::new();
    let now = Utc::now().to_rfc3339();

    for ratio in payload.aspect_ratios {
        let valid_ratio = match ratio.as_str() {
            "16:9" | "9:16" | "1:1" | "4:5" => ratio,
            _ => continue,
        };

        let job_id = Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO export_jobs (id, project_id, aspect_ratio, resolution, fps, status, progress, output_path, error_message, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'queued', 0, NULL, NULL, ?, ?)",
        )
        .bind(&job_id)
        .bind(&project_id)
        .bind(&valid_ratio)
        .bind(&resolution)
        .bind(fps)
        .bind(&now)
        .bind(&now)
        .execute(&state.db)
        .await?;

        let job = ExportJob {
            id: job_id.clone(),
            project_id: project_id.clone(),
            aspect_ratio: valid_ratio.clone(),
            resolution: resolution.clone(),
            fps,
            status: "queued".to_string(),
            progress: 0,
            output_path: None,
            error_message: None,
            created_at: now.clone(),
            updated_at: now.clone(),
        };

        spawn_export_job(
            state.clone(),
            job_id,
            project_id.clone(),
            timeline.clone(),
            valid_ratio,
            resolution.clone(),
            fps as u32,
        );

        jobs.push(job);
    }

    if jobs.is_empty() {
        return Err(AppError::BadRequest(
            "Aucun format d'export valide fourni".to_string(),
        ));
    }

    Ok((StatusCode::CREATED, Json(jobs)))
}
