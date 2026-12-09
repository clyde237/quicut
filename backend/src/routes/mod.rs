use axum::{
    extract::DefaultBodyLimit,
    routing::{delete, get, post},
    Json, Router,
};
use serde_json::json;
use tower_http::services::ServeDir;

use crate::app::{
    controllers::{export_controller, media_controller, project_controller, ws_controller},
    state::AppState,
};

pub fn build_router(state: AppState) -> Router {
    let max_bytes = state.config.max_upload_mb * 1024 * 1024;

    let api = Router::new()
        .route("/health", get(|| async { Json(json!({ "status": "ok", "app": "QuiCut" })) }))
        // Projects
        .route("/projects", get(project_controller::index).post(project_controller::store))
        .route(
            "/projects/:id",
            get(project_controller::show)
                .put(project_controller::update)
                .delete(project_controller::destroy),
        )
        .route("/projects/:id/duplicate", post(project_controller::duplicate))
        // Media
        .route(
            "/projects/:project_id/media",
            get(media_controller::index).post(media_controller::upload),
        )
        .route("/media/:id", delete(media_controller::destroy))
        // Exports
        .route(
            "/projects/:project_id/exports",
            get(export_controller::index).post(export_controller::store),
        )
        .layer(DefaultBodyLimit::max(max_bytes));

    Router::new()
        .nest("/api", api)
        .route("/ws", get(ws_controller::handler))
        .nest_service("/storage", ServeDir::new(&state.storage.root))
        .with_state(state)
}
