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
        models::project::{CreateProjectRequest, Project, TimelineProject, UpdateProjectRequest},
        state::AppState,
    },
    error::{AppError, AppResult},
};

fn row_to_project(row: sqlx::sqlite::SqliteRow) -> AppResult<Project> {
    Ok(Project {
        id: row.try_get("id")?,
        name: row.try_get("name")?,
        default_ratio: row.try_get("default_ratio")?,
        fps: row.try_get("fps")?,
        timeline_json: row.try_get("timeline_json")?,
        thumbnail_path: row.try_get("thumbnail_path")?,
        created_at: row.try_get("created_at")?,
        updated_at: row.try_get("updated_at")?,
    })
}

/// GET /api/projects
pub async fn index(State(state): State<AppState>) -> AppResult<Json<Vec<Project>>> {
    let rows = sqlx::query("SELECT * FROM projects ORDER BY updated_at DESC")
        .fetch_all(&state.db)
        .await?;

    let mut projects = Vec::with_capacity(rows.len());
    for row in rows {
        projects.push(row_to_project(row)?);
    }
    Ok(Json(projects))
}

/// POST /api/projects
pub async fn store(
    State(state): State<AppState>,
    Json(payload): Json<CreateProjectRequest>,
) -> AppResult<(StatusCode, Json<Project>)> {
    let name = payload.name.trim();
    if name.is_empty() {
        return Err(AppError::BadRequest(
            "Le nom du projet est obligatoire".to_string(),
        ));
    }

    let id = Uuid::new_v4().to_string();
    let default_ratio = payload.default_ratio.unwrap_or_else(|| "16:9".to_string());
    let fps = payload.fps.unwrap_or(30).clamp(24, 60);
    let timeline = TimelineProject::empty(&default_ratio, fps as u32);
    let timeline_json = serde_json::to_string(&timeline)?;
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT INTO projects (id, name, default_ratio, fps, timeline_json, thumbnail_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)",
    )
    .bind(&id)
    .bind(name)
    .bind(&default_ratio)
    .bind(fps)
    .bind(&timeline_json)
    .bind(&now)
    .bind(&now)
    .execute(&state.db)
    .await?;

    let project = Project {
        id,
        name: name.to_string(),
        default_ratio,
        fps,
        timeline_json,
        thumbnail_path: None,
        created_at: now.clone(),
        updated_at: now,
    };

    Ok((StatusCode::CREATED, Json(project)))
}

/// GET /api/projects/:id
pub async fn show(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> AppResult<Json<Project>> {
    let row = sqlx::query("SELECT * FROM projects WHERE id = ?")
        .bind(&id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Projet introuvable".to_string()))?;

    Ok(Json(row_to_project(row)?))
}

/// PUT /api/projects/:id
pub async fn update(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(payload): Json<UpdateProjectRequest>,
) -> AppResult<Json<Project>> {
    let existing = sqlx::query("SELECT * FROM projects WHERE id = ?")
        .bind(&id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Projet introuvable".to_string()))?;
    let mut project = row_to_project(existing)?;

    if let Some(name) = payload.name {
        let trimmed = name.trim().to_string();
        if !trimmed.is_empty() {
            project.name = trimmed;
        }
    }
    if let Some(ratio) = payload.default_ratio {
        project.default_ratio = ratio;
    }
    if let Some(fps) = payload.fps {
        project.fps = fps.clamp(24, 60);
    }
    if let Some(timeline) = payload.timeline {
        project.timeline_json = serde_json::to_string(&timeline)?;
    }
    project.updated_at = Utc::now().to_rfc3339();

    sqlx::query(
        "UPDATE projects SET name = ?, default_ratio = ?, fps = ?, timeline_json = ?, updated_at = ? WHERE id = ?",
    )
    .bind(&project.name)
    .bind(&project.default_ratio)
    .bind(project.fps)
    .bind(&project.timeline_json)
    .bind(&project.updated_at)
    .bind(&id)
    .execute(&state.db)
    .await?;

    Ok(Json(project))
}

/// POST /api/projects/:id/duplicate
pub async fn duplicate(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> AppResult<(StatusCode, Json<Project>)> {
    let existing = sqlx::query("SELECT * FROM projects WHERE id = ?")
        .bind(&id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Projet introuvable".to_string()))?;
    let src = row_to_project(existing)?;

    let new_id = Uuid::new_v4().to_string();
    let new_name = format!("{} (copie)", src.name);
    let now = Utc::now().to_rfc3339();

    sqlx::query(
        "INSERT INTO projects (id, name, default_ratio, fps, timeline_json, thumbnail_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&new_id)
    .bind(&new_name)
    .bind(&src.default_ratio)
    .bind(src.fps)
    .bind(&src.timeline_json)
    .bind(&src.thumbnail_path)
    .bind(&now)
    .bind(&now)
    .execute(&state.db)
    .await?;

    // Also duplicate media_assets DB references pointing to the same physical files
    let media_rows = sqlx::query("SELECT * FROM media_assets WHERE project_id = ?")
        .bind(&id)
        .fetch_all(&state.db)
        .await?;

    for m in media_rows {
        let mid: String = m.try_get("id")?;
        let m_name: String = m.try_get("name")?;
        let media_type: String = m.try_get("media_type")?;
        let mime_type: String = m.try_get("mime_type")?;
        let file_path: String = m.try_get("file_path")?;
        let proxy_path: Option<String> = m.try_get("proxy_path")?;
        let thumb_path: Option<String> = m.try_get("thumbnail_path")?;
        let waveform_json: Option<String> = m.try_get("waveform_json")?;
        let duration_ms: i64 = m.try_get("duration_ms")?;
        let width: i64 = m.try_get("width")?;
        let height: i64 = m.try_get("height")?;
        let has_audio: i64 = m.try_get("has_audio")?;
        let size_bytes: i64 = m.try_get("size_bytes")?;
        let proxy_status: String = m.try_get("proxy_status")?;
        let _ = mid;

        sqlx::query(
            "INSERT INTO media_assets (id, project_id, name, media_type, mime_type, file_path, proxy_path, thumbnail_path, waveform_json, duration_ms, width, height, has_audio, size_bytes, proxy_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&new_id)
        .bind(m_name)
        .bind(media_type)
        .bind(mime_type)
        .bind(file_path)
        .bind(proxy_path)
        .bind(thumb_path)
        .bind(waveform_json)
        .bind(duration_ms)
        .bind(width)
        .bind(height)
        .bind(has_audio)
        .bind(size_bytes)
        .bind(proxy_status)
        .bind(&now)
        .execute(&state.db)
        .await?;
    }

    Ok((
        StatusCode::CREATED,
        Json(Project {
            id: new_id,
            name: new_name,
            default_ratio: src.default_ratio,
            fps: src.fps,
            timeline_json: src.timeline_json,
            thumbnail_path: src.thumbnail_path,
            created_at: now.clone(),
            updated_at: now,
        }),
    ))
}

/// DELETE /api/projects/:id
pub async fn destroy(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> AppResult<StatusCode> {
    let res = sqlx::query("DELETE FROM projects WHERE id = ?")
        .bind(&id)
        .execute(&state.db)
        .await?;

    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("Projet introuvable".to_string()));
    }

    Ok(StatusCode::NO_CONTENT)
}
