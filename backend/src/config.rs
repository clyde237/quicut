use std::path::PathBuf;

/// Application configuration loaded from `.env` and environment variables.
#[derive(Clone, Debug)]
pub struct AppConfig {
    pub app_name: String,
    pub host: String,
    pub port: u16,
    pub database_url: String,
    pub storage_dir: PathBuf,
    pub ffmpeg_bin: String,
    pub ffprobe_bin: String,
    pub max_upload_mb: usize,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let _ = dotenvy::from_path("../.env");
        let _ = dotenvy::dotenv();

        let storage_dir = std::env::var("STORAGE_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("../storage"));

        let database_url = std::env::var("DATABASE_URL").unwrap_or_else(|_| {
            format!(
                "sqlite://{}/quicut.db?mode=rwc",
                storage_dir.to_string_lossy()
            )
        });

        Self {
            app_name: std::env::var("APP_NAME").unwrap_or_else(|_| "QuiCut".to_string()),
            host: std::env::var("APP_HOST").unwrap_or_else(|_| "127.0.0.1".to_string()),
            port: std::env::var("APP_PORT")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(8080),
            database_url,
            storage_dir,
            ffmpeg_bin: std::env::var("FFMPEG_BIN").unwrap_or_else(|_| "ffmpeg".to_string()),
            ffprobe_bin: std::env::var("FFPROBE_BIN").unwrap_or_else(|_| "ffprobe".to_string()),
            max_upload_mb: std::env::var("MAX_UPLOAD_MB")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(2048),
        }
    }
}
