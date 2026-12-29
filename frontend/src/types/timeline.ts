export type AspectRatio = "16:9" | "9:16" | "1:1" | "4:5";

export type TrackKind = "mainVideo" | "overlay" | "text" | "effect" | "audio";

export type ClipKind = "video" | "image" | "audio" | "text" | "effect";

export type FramingMode = "cover" | "contain_blur" | "contain_black";

/**
 * Nom d'une transition gl-transitions (PascalCase, ex. "CrossWarp", "CircleOpen")
 * ou ancien identifiant historique ("fade", "slideleft"...).
 */
export type TransitionKind = string;

export interface Transform {
  x: number; // 0..1 normalized center X
  y: number; // 0..1 normalized center Y
  scale: number; // 1.0 default
  rotation: number; // degrees
  opacity: number; // 0..1
}

export interface FramingSettings {
  mode: FramingMode;
  focalX: number; // 0..1
  focalY: number; // 0..1
}

export type IsfParamValue = number | boolean | number[];

/** Effet ISF appliqué à un clip (shader + valeurs des paramètres). */
export interface IsfEffectSettings {
  /** Nom du shader (ex. « Vibrance »). */
  name: string;
  /** Code source .fs complet : rend le projet autonome à l'export. */
  source: string;
  /** Vertex shader compagnon (.vs), si le shader en utilise un. */
  vertexSource?: string | null;
  params: Record<string, IsfParamValue>;
}

export interface EffectSettings {
  brightness: number; // -1..1
  contrast: number; // 0..2
  saturation: number; // 0..2
  blur: number; // 0..20
  filterPreset: "none" | "grayscale" | "sepia" | "vignette";
  kenBurns: "none" | "zoom_in" | "zoom_out";
  flipHorizontal: boolean;
  isf?: IsfEffectSettings | null;
}

export interface AudioSettings {
  volume: number; // 0..2
  muted: boolean;
  fadeInMs: number;
  fadeOutMs: number;
}

export interface TextSettings {
  content: string;
  fontFamily: string;
  fontSizePct: number; // % of canvas height (e.g. 0.055)
  fontWeight: "normal" | "bold";
  color: string;
  backgroundColor?: string | null;
  strokeColor?: string | null;
  strokeWidth: number;
  shadow: boolean;
  align: "left" | "center" | "right";
  animationIn: "none" | "fade" | "slide_up" | "pop";
  animationOut: "none" | "fade";
}

export interface Clip {
  id: string;
  kind: ClipKind;
  name: string;
  mediaId?: string;
  startMs: number;
  durationMs: number;
  sourceStartMs: number;
  sourceEndMs: number;
  speed: number;
  transform: Transform;
  framing: FramingSettings;
  effects: EffectSettings;
  audio: AudioSettings;
  text?: TextSettings;
}

export interface Transition {
  id: string;
  fromClipId: string;
  toClipId: string;
  kind: TransitionKind;
  durationMs: number;
}

export interface Track {
  id: string;
  kind: TrackKind;
  name: string;
  muted: boolean;
  locked: boolean;
  clips: Clip[];
  transitions: Transition[];
}

export interface TimelineProject {
  version: number;
  defaultRatio: AspectRatio;
  fps: number;
  backgroundColor: string;
  tracks: Track[];
}

export interface ProjectRecord {
  id: string;
  name: string;
  default_ratio: AspectRatio;
  fps: number;
  timeline_json: string;
  thumbnail_path: string | null;
  created_at: string;
  updated_at: string;
}

export interface MediaAsset {
  id: string;
  projectId: string;
  name: string;
  mediaType: "video" | "image" | "audio";
  mimeType: string;
  filePath: string;
  proxyPath: string | null;
  thumbnailPath: string | null;
  waveformJson: string | null;
  durationMs: number;
  width: number;
  height: number;
  hasAudio: boolean;
  sizeBytes: number;
  proxyStatus: "pending" | "processing" | "ready" | "failed";
  missing?: boolean;
  createdAt: string;
}

export interface ExportJob {
  id: string;
  projectId: string;
  aspectRatio: AspectRatio;
  resolution: "720p" | "1080p";
  fps: number;
  status: "queued" | "running" | "completed" | "failed";
  progress: number;
  outputPath: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export type WsEvent =
  | {
      type: "export_progress";
      jobId: string;
      projectId: string;
      aspectRatio: AspectRatio;
      status: ExportJob["status"];
      progress: number;
      outputPath: string | null;
      errorMessage: string | null;
    }
  | {
      type: "media_proxy_ready";
      mediaId: string;
      projectId: string;
      proxyStatus: MediaAsset["proxyStatus"];
      proxyPath: string | null;
      thumbnailPath: string | null;
      waveformJson: string | null;
    };

export const DEFAULT_TRANSFORM: Transform = {
  x: 0.5,
  y: 0.5,
  scale: 1,
  rotation: 0,
  opacity: 1,
};

export const DEFAULT_FRAMING: FramingSettings = {
  mode: "cover",
  focalX: 0.5,
  focalY: 0.5,
};

export const DEFAULT_EFFECTS: EffectSettings = {
  brightness: 0,
  contrast: 1,
  saturation: 1,
  blur: 0,
  filterPreset: "none",
  kenBurns: "none",
  flipHorizontal: false,
  isf: null,
};

export const DEFAULT_AUDIO: AudioSettings = {
  volume: 1,
  muted: false,
  fadeInMs: 0,
  fadeOutMs: 0,
};
