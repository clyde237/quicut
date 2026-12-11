use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub default_ratio: String,
    pub fps: i64,
    pub timeline_json: String,
    pub thumbnail_path: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateProjectRequest {
    pub name: String,
    pub default_ratio: Option<String>,
    pub fps: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProjectRequest {
    pub name: Option<String>,
    pub default_ratio: Option<String>,
    pub fps: Option<i64>,
    pub timeline: Option<TimelineProject>,
}

/// Declarative TimelineProject JSON schema shared between React Canvas preview and FFmpeg compiler.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineProject {
    pub version: u32,
    pub default_ratio: String,
    pub fps: u32,
    pub background_color: String,
    pub tracks: Vec<Track>,
}

impl TimelineProject {
    pub fn empty(default_ratio: &str, fps: u32) -> Self {
        Self {
            version: 1,
            default_ratio: default_ratio.to_string(),
            fps,
            background_color: "#000000".to_string(),
            tracks: vec![
                Track {
                    id: "track-main".to_string(),
                    kind: TrackKind::MainVideo,
                    name: "Piste principale".to_string(),
                    muted: false,
                    locked: false,
                    clips: vec![],
                    transitions: vec![],
                },
                Track {
                    id: "track-overlay-1".to_string(),
                    kind: TrackKind::Overlay,
                    name: "Superposition 1".to_string(),
                    muted: false,
                    locked: false,
                    clips: vec![],
                    transitions: vec![],
                },
                Track {
                    id: "track-text-1".to_string(),
                    kind: TrackKind::Text,
                    name: "Textes".to_string(),
                    muted: false,
                    locked: false,
                    clips: vec![],
                    transitions: vec![],
                },
                Track {
                    id: "track-effect-1".to_string(),
                    kind: TrackKind::Effect,
                    name: "Effets".to_string(),
                    muted: false,
                    locked: false,
                    clips: vec![],
                    transitions: vec![],
                },
                Track {
                    id: "track-audio-1".to_string(),
                    kind: TrackKind::Audio,
                    name: "Audio 1".to_string(),
                    muted: false,
                    locked: false,
                    clips: vec![],
                    transitions: vec![],
                },
            ],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum TrackKind {
    MainVideo,
    Overlay,
    Text,
    Effect,
    Audio,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    pub kind: TrackKind,
    pub name: String,
    pub muted: bool,
    pub locked: bool,
    pub clips: Vec<Clip>,
    #[serde(default)]
    pub transitions: Vec<Transition>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
    pub id: String,
    pub kind: ClipKind,
    pub name: String,
    pub media_id: Option<String>,
    /// Start position on timeline in milliseconds.
    pub start_ms: u64,
    /// Duration on timeline in milliseconds (already reflects speed).
    pub duration_ms: u64,
    /// Trim start inside source media in milliseconds.
    pub source_start_ms: u64,
    /// Trim end inside source media in milliseconds.
    pub source_end_ms: u64,
    /// Playback speed (0.25 to 4.0).
    #[serde(default = "default_one_f64")]
    pub speed: f64,
    #[serde(default)]
    pub transform: Transform,
    #[serde(default)]
    pub framing: FramingSettings,
    #[serde(default)]
    pub effects: EffectSettings,
    #[serde(default)]
    pub audio: AudioSettings,
    pub text: Option<TextSettings>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ClipKind {
    Video,
    Image,
    Audio,
    Text,
    Effect,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transform {
    /// Normalized center X (0.0 to 1.0, default 0.5).
    #[serde(default = "default_half")]
    pub x: f64,
    /// Normalized center Y (0.0 to 1.0, default 0.5).
    #[serde(default = "default_half")]
    pub y: f64,
    /// Scale multiplier (default 1.0).
    #[serde(default = "default_one_f64")]
    pub scale: f64,
    /// Rotation in degrees.
    #[serde(default)]
    pub rotation: f64,
    /// Opacity (0.0 to 1.0).
    #[serde(default = "default_one_f64")]
    pub opacity: f64,
}

impl Default for Transform {
    fn default() -> Self {
        Self {
            x: 0.5,
            y: 0.5,
            scale: 1.0,
            rotation: 0.0,
            opacity: 1.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FramingSettings {
    /// "cover" (crop to fill) | "contain_blur" (fit with blurred background) | "contain_black" (fit with black bars)
    #[serde(default = "default_framing_mode")]
    pub mode: String,
    /// Focal point X (0.0 to 1.0) used when mode == "cover".
    #[serde(default = "default_half")]
    pub focal_x: f64,
    /// Focal point Y (0.0 to 1.0) used when mode == "cover".
    #[serde(default = "default_half")]
    pub focal_y: f64,
}

impl Default for FramingSettings {
    fn default() -> Self {
        Self {
            mode: "cover".to_string(),
            focal_x: 0.5,
            focal_y: 0.5,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct IsfEffect {
    /// Nom du shader ISF (ex. "Vibrance").
    #[serde(default)]
    pub name: String,
    /// Source .fs complète : l'effet est autonome, sans dépendre du catalogue.
    #[serde(default)]
    pub source: String,
    /// Vertex shader compagnon : présent = effet réservé à l'aperçu.
    #[serde(default)]
    pub vertex_source: Option<String>,
    /// Valeurs des paramètres exposés par le shader.
    #[serde(default)]
    pub params: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct EffectSettings {
    /// -1.0 to 1.0
    #[serde(default)]
    pub brightness: f64,
    /// 0.0 to 2.0 (default 1.0)
    #[serde(default = "default_one_f64")]
    pub contrast: f64,
    /// 0.0 to 2.0 (default 1.0)
    #[serde(default = "default_one_f64")]
    pub saturation: f64,
    /// 0.0 to 20.0
    #[serde(default)]
    pub blur: f64,
    /// "none" | "grayscale" | "sepia" | "vignette"
    #[serde(default = "default_none")]
    pub filter_preset: String,
    /// Ken Burns zoom on images ("none" | "zoom_in" | "zoom_out")
    #[serde(default = "default_none")]
    pub ken_burns: String,
    #[serde(default)]
    pub flip_horizontal: bool,
    /// Effet ISF (shader GLSL + paramètres), optionnel.
    #[serde(default)]
    pub isf: Option<IsfEffect>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioSettings {
    /// 0.0 to 2.0 (default 1.0 = 100%)
    #[serde(default = "default_one_f64")]
    pub volume: f64,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub fade_in_ms: u64,
    #[serde(default)]
    pub fade_out_ms: u64,
}

impl Default for AudioSettings {
    fn default() -> Self {
        Self {
            volume: 1.0,
            muted: false,
            fade_in_ms: 0,
            fade_out_ms: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextSettings {
    pub content: String,
    #[serde(default = "default_font_family")]
    pub font_family: String,
    /// Font size normalized as % of canvas height (e.g. 0.055 = 5.5% of height).
    #[serde(default = "default_font_size_pct")]
    pub font_size_pct: f64,
    #[serde(default = "default_font_weight")]
    pub font_weight: String,
    #[serde(default = "default_white")]
    pub color: String,
    pub background_color: Option<String>,
    pub stroke_color: Option<String>,
    #[serde(default)]
    pub stroke_width: f64,
    #[serde(default)]
    pub shadow: bool,
    /// "center" | "left" | "right"
    #[serde(default = "default_align")]
    pub align: String,
    /// "none" | "fade" | "slide_up" | "pop"
    #[serde(default = "default_none")]
    pub animation_in: String,
    /// "none" | "fade"
    #[serde(default = "default_none")]
    pub animation_out: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transition {
    pub id: String,
    pub from_clip_id: String,
    pub to_clip_id: String,
    /// Identifiant gl-transitions (ex. "CrossWarp") ou historique ("fade"...)
    pub kind: String,
    pub duration_ms: u64,
}

fn default_one_f64() -> f64 {
    1.0
}
fn default_half() -> f64 {
    0.5
}
fn default_framing_mode() -> String {
    "cover".to_string()
}
fn default_none() -> String {
    "none".to_string()
}
fn default_font_family() -> String {
    "Inter".to_string()
}
fn default_font_size_pct() -> f64 {
    0.055
}
fn default_font_weight() -> String {
    "bold".to_string()
}
fn default_white() -> String {
    "#FFFFFF".to_string()
}
fn default_align() -> String {
    "center".to_string()
}
