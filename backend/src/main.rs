mod app;
mod config;
mod error;
mod routes;

use sqlx::sqlite::SqlitePoolOptions;
use tower_http::cors::{Any, CorsLayer};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::{
    app::{services::storage_service::StorageService, state::AppState},
    config::AppConfig,
    routes::build_router,
};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "quicut_backend=debug,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = AppConfig::from_env();
    let storage = StorageService::new(config.storage_dir.clone());
    storage.ensure_dirs().await?;

    let pool = SqlitePoolOptions::new()
        .max_connections(8)
        .connect(&config.database_url)
        .await?;

    // Run idempotent SQLite migrations
    let migration_sql = include_str!("../migrations/001_init.sql");
    sqlx::raw_sql(migration_sql).execute(&pool).await?;

    let state = AppState::new(pool, config.clone(), storage);
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = build_router(state).layer(cors);
    let addr = format!("{}:{}", config.host, config.port);
    tracing::info!("{} backend démarré sur http://{}", config.app_name, addr);

    let listener = tokio::net::TcpListener::bind(&addr).await?;
    axum::serve(listener, app.into_make_service_with_connect_info::<std::net::SocketAddr>()).await?;

    Ok(())
}
