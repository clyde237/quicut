use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportJob {
    pub id: String,
    pub project_id: String,
    pub aspect_ratio: String,
    pub resolution: String,
    pub fps: i64,
    pub status: String,
    pub progress: i64,
    pub output_path: Option<String>,
    pub error_message: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateExportRequest {
    pub aspect_ratios: Vec<String>,
    pub resolution: String,
    pub fps: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum WsEvent {
    #[serde(rename = "export_progress")]
    ExportProgress {
        job_id: String,
        project_id: String,
        aspect_ratio: String,
        status: String,
        progress: i64,
        output_path: Option<String>,
        error_message: Option<String>,
    },
    #[serde(rename = "media_proxy_ready")]
    MediaProxyReady {
        media_id: String,
        project_id: String,
        proxy_status: String,
        proxy_path: Option<String>,
        thumbnail_path: Option<String>,
        waveform_json: Option<String>,
    },
}
