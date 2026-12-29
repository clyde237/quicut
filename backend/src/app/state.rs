use super::controllers::{agent_bridge::Bridge, chatgpt::Shared};
use sqlx::SqlitePool;
use tokio::sync::broadcast;

use crate::{
    app::{models::export_job::WsEvent, services::storage_service::StorageService},
    config::AppConfig,
};

/// Shared application state injected into all controllers and background workers.
#[derive(Clone)]
pub struct AppState {
    pub db: SqlitePool,
    pub config: AppConfig,
    pub storage: StorageService,
    pub ws_tx: broadcast::Sender<WsEvent>,
    pub bridge: Bridge,
    pub chatgpt: Shared,
    pub http_client: reqwest::Client,
}

impl AppState {
    pub fn new(db: SqlitePool, config: AppConfig, storage: StorageService) -> Self {
        let (ws_tx, _) = broadcast::channel(256);
        Self {
            db,
            config,
            storage,
            ws_tx,
            bridge: Bridge::default(),
            chatgpt: Shared::default(),
            http_client: reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(std::time::Duration::from_secs(15))
                .build()
                .expect("Client HTTP"),
        }
    }

    pub fn emit_ws(&self, event: WsEvent) {
        let _ = self.ws_tx.send(event);
    }
}
