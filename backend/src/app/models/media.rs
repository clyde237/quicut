use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaAsset {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub media_type: String,
    pub mime_type: String,
    pub file_path: String,
    pub proxy_path: Option<String>,
    pub thumbnail_path: Option<String>,
    pub waveform_json: Option<String>,
    pub duration_ms: i64,
    pub width: i64,
    pub height: i64,
    pub has_audio: bool,
    pub size_bytes: i64,
    pub proxy_status: String,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub struct FfprobeMetadata {
    pub duration_ms: i64,
    pub width: i64,
    pub height: i64,
    pub has_audio: bool,
}
