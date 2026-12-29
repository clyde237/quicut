use std::{collections::HashMap, path::Path, process::Stdio, sync::OnceLock};
use tokio::process::Command;

use crate::{
    app::models::{
        media::FfprobeMetadata,
        project::{Clip, ClipKind, TimelineProject, TrackKind, Transition},
    },
    error::{AppError, AppResult},
};

use super::isf_export::{build_hook_shader, hash_shader};

/// Resolve target (width, height) as even integers for a given aspect ratio and quality preset.
pub fn resolve_dimensions(aspect_ratio: &str, resolution: &str) -> (u32, u32) {
    let is_1080 = resolution == "1080p";
    match aspect_ratio {
        "9:16" => {
            if is_1080 {
                (1080, 1920)
            } else {
                (720, 1280)
            }
        }
        "1:1" => {
            if is_1080 {
                (1080, 1080)
            } else {
                (720, 720)
            }
        }
        "4:5" => {
            if is_1080 {
                (1080, 1350)
            } else {
                (720, 900)
            }
        }
        _ => {
            // Default 16:9
            if is_1080 {
                (1920, 1080)
            } else {
                (1280, 720)
            }
        }
    }
}

static LIBPLACEBO_AVAILABLE: OnceLock<bool> = OnceLock::new();

/// Vérifie une fois que FFmpeg peut exécuter des shaders libplacebo
/// (nécessite un backend Vulkan fonctionnel). Résultat mis en cache.
pub async fn probe_libplacebo(ffmpeg_bin: &str) -> bool {
    if let Some(available) = LIBPLACEBO_AVAILABLE.get() {
        return *available;
    }

    let hook_path = std::env::temp_dir().join("quicut_isf_probe.hook");
    let hook = "//!HOOK MAIN\n//!BIND HOOKED\nvec4 hook() { return HOOKED_tex(HOOKED_pos); }\n";

    let available = if std::fs::write(&hook_path, hook).is_ok() {
        let filter = format!("libplacebo=custom_shader_path={}", hook_path.display());
        let status = Command::new(ffmpeg_bin)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=black:s=8x8:d=0.05",
                "-vf",
                &filter,
                "-frames:v",
                "1",
                "-f",
                "null",
                "-",
            ])
            .status()
            .await;
        matches!(status, Ok(status) if status.success())
    } else {
        false
    };

    if !available {
        tracing::warn!(
            "libplacebo/Vulkan indisponible : les effets ISF seront ignorés à l'export"
        );
    }

    let _ = LIBPLACEBO_AVAILABLE.set(available);
    available
}

/// Inspect media file metadata using ffprobe.
pub async fn probe_media(ffprobe_bin: &str, path: &Path) -> AppResult<FfprobeMetadata> {    let output = Command::new(ffprobe_bin)
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(path)
        .output()
        .await
        .map_err(|e| AppError::Internal(format!("Impossible de lancer ffprobe : {}", e)))?;

    if !output.status.success() {
        return Err(AppError::BadRequest(
            "Fichier média invalide ou illisible par ffprobe".to_string(),
        ));
    }

    let json: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    let duration_sec = json["format"]["duration"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(0.0);

    let mut width = 0i64;
    let mut height = 0i64;
    let mut has_audio = false;

    if let Some(streams) = json["streams"].as_array() {
        for stream in streams {
            match stream["codec_type"].as_str() {
                Some("video") => {
                    if width == 0 {
                        width = stream["width"].as_i64().unwrap_or(0);
                        height = stream["height"].as_i64().unwrap_or(0);
                    }
                }
                Some("audio") => {
                    has_audio = true;
                }
                _ => {}
            }
        }
    }

    Ok(FfprobeMetadata {
        duration_ms: (duration_sec * 1000.0).round() as i64,
        width,
        height,
        has_audio,
    })
}

/// Generate a JPEG thumbnail for video or image media.
pub async fn generate_thumbnail(
    ffmpeg_bin: &str,
    input: &Path,
    output: &Path,
    media_type: &str,
) -> AppResult<()> {
    let mut cmd = Command::new(ffmpeg_bin);
    cmd.arg("-y");
    if media_type == "video" {
        cmd.args(["-ss", "0.5"]);
    }
    cmd.arg("-i").arg(input);
    cmd.args(["-vframes", "1", "-vf", "scale=320:-2", "-q:v", "4"])
        .arg(output)
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    let status = cmd.status().await?;
    if !status.success() {
        // Retry at 0.0s in case video is shorter than 0.5s
        let retry = Command::new(ffmpeg_bin)
            .arg("-y")
            .arg("-i")
            .arg(input)
            .args(["-vframes", "1", "-vf", "scale=320:-2", "-q:v", "4"])
            .arg(output)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .await?;
        if !retry.success() {
            return Err(AppError::Internal("Échec génération miniature".to_string()));
        }
    }
    Ok(())
}

/// Generate a lightweight 720p proxy MP4 for smooth browser scrubbing.
pub async fn generate_proxy(ffmpeg_bin: &str, input: &Path, output: &Path) -> AppResult<()> {
    let status = Command::new(ffmpeg_bin)
        .arg("-y")
        .arg("-i")
        .arg(input)
        .args([
            "-vf",
            "scale='min(1280,iw)':-2",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "26",
            "-g",
            "30",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
        ])
        .arg(output)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await?;

    if !status.success() {
        return Err(AppError::Internal("Échec génération proxy".to_string()));
    }
    Ok(())
}

/// Extract ~100 normalized amplitude peaks (0.0..1.0) for waveform display.
pub async fn extract_waveform(ffmpeg_bin: &str, input: &Path) -> AppResult<Vec<f32>> {
    let output = Command::new(ffmpeg_bin)
        .arg("-i")
        .arg(input)
        .args([
            "-vn",
            "-ac",
            "1",
            "-ar",
            "4000",
            "-f",
            "s16le",
            "pipe:1",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .await?;

    if !output.status.success() || output.stdout.len() < 4 {
        return Ok(vec![]);
    }

    let samples: Vec<f32> = output
        .stdout
        .chunks_exact(2)
        .map(|chunk| {
            let val = i16::from_le_bytes([chunk[0], chunk[1]]);
            (val as f32).abs() / 32768.0
        })
        .collect();

    let buckets = 100usize;
    let chunk_size = (samples.len() / buckets).max(1);
    let mut peaks: Vec<f32> = samples
        .chunks(chunk_size)
        .take(buckets)
        .map(|c| c.iter().copied().fold(0.0f32, f32::max))
        .collect();

    let max_peak = peaks.iter().copied().fold(0.0f32, f32::max);
    if max_peak > 0.001 {
        for p in &mut peaks {
            *p = (*p / max_peak * 100.0).round() / 100.0;
        }
    }

    Ok(peaks)
}

/// Build an FFmpeg `atempo` filter chain supporting speeds from 0.25x to 4.0x.
fn build_atempo_chain(speed: f64) -> String {
    let mut s = speed.clamp(0.25, 4.0);
    let mut filters = Vec::new();
    while s > 2.0 {
        filters.push("atempo=2.0".to_string());
        s /= 2.0;
    }
    while s < 0.5 {
        filters.push("atempo=0.5".to_string());
        s /= 0.5;
    }
    filters.push(format!("atempo={:.4}", s));
    filters.join(",")
}

/// Escape a single-quoted drawtext value at both filter-graph and option level.
/// Text expansion is disabled separately so user/agent captions stay literal.
fn escape_drawtext(input: &str) -> String {
    input
        .replace('\\', "\\\\")
        .replace(':', "\\:")
        .replace('\'', r"'\\\''")
}

/// Compute total timeline duration in milliseconds.
pub fn compute_timeline_duration_ms(timeline: &TimelineProject) -> u64 {
    let mut max_end = 0u64;
    for track in &timeline.tracks {
        for clip in &track.clips {
            let end = clip.start_ms + clip.duration_ms;
            if end > max_end {
                max_end = end;
            }
        }
    }
    max_end.max(1000)
}

#[derive(Debug, Clone)]
pub struct MediaSourceInfo {
    pub file_path: String,
    pub has_audio: bool,
}

/// Compile a declarative TimelineProject into an FFmpeg CLI argument list.
pub fn compile_export_args(
    timeline: &TimelineProject,
    media_map: &HashMap<String, MediaSourceInfo>,
    output_path: &Path,
    aspect_ratio: &str,
    resolution: &str,
    fps: u32,
    isf_dir: Option<&Path>,
) -> AppResult<(Vec<String>, u64)> {
    let (out_w, out_h) = resolve_dimensions(aspect_ratio, resolution);
    let total_ms = compute_timeline_duration_ms(timeline);
    let total_s = total_ms as f64 / 1000.0;

    let mut args: Vec<String> = vec!["-y".to_string()];
    let mut filter_parts: Vec<String> = Vec::new();
    let mut input_index: usize = 0;

    // Base black canvas for the entire timeline duration
    filter_parts.push(format!(
        "color=c={}:s={}x{}:r={}:d={:.3}[base0]",
        timeline.background_color.replace('#', "0x"),
        out_w,
        out_h,
        fps,
        total_s
    ));
    let mut current_video = "base0".to_string();
    let mut audio_labels: Vec<String> = Vec::new();
    let mut stage_counter: usize = 0;

    // 1. Collect MainVideo clips (sorted by start_ms) + transitions
    let main_track = timeline
        .tracks
        .iter()
        .find(|t| t.kind == TrackKind::MainVideo);

    if let Some(track) = main_track {
        let mut clips = track.clips.clone();
        clips.sort_by_key(|c| c.start_ms);

        if !clips.is_empty() {
            let mut prepared_labels: Vec<(String, &Clip)> = Vec::new();
            for clip in &clips {
                let media_id = clip.media_id.as_ref().ok_or_else(|| {
                    AppError::BadRequest(format!("Clip '{}' sans média associé", clip.name))
                })?;
                let source = media_map.get(media_id).ok_or_else(|| {
                    AppError::NotFound(format!("Média '{}' introuvable", media_id))
                })?;

                let idx = input_index;
                input_index += 1;

                if clip.kind == ClipKind::Image {
                    args.push("-loop".to_string());
                    args.push("1".to_string());
                    args.push("-t".to_string());
                    args.push(format!("{:.3}", clip.duration_ms as f64 / 1000.0));
                }
                args.push("-i".to_string());
                args.push(source.file_path.clone());

                let lbl = format!("main_prep_{}", stage_counter);
                stage_counter += 1;
                let vf = build_visual_clip_filter(
                    idx,
                    clip,
                    out_w,
                    out_h,
                    fps,
                    &lbl,
                    false,
                    isf_dir,
                );
                filter_parts.push(vf);
                prepared_labels.push((lbl, clip));

                // Audio from main video clip
                if clip.kind == ClipKind::Video && source.has_audio && !track.muted && !clip.audio.muted {
                    let albl = format!("aud_main_{}", stage_counter);
                    let af = build_audio_clip_filter(idx, clip, &albl);
                    filter_parts.push(af);
                    audio_labels.push(albl);
                }
            }

            // Chain main clips onto base0 (using xfade when transition exists between adjacent clips)
            let transitions_map: HashMap<(&str, &str), &Transition> = track
                .transitions
                .iter()
                .map(|t| ((t.from_clip_id.as_str(), t.to_clip_id.as_str()), t))
                .collect();

            let mut chain_lbl = prepared_labels[0].0.clone();
            let mut chain_end_ms = prepared_labels[0].1.start_ms + prepared_labels[0].1.duration_ms;
            let chain_start_ms = prepared_labels[0].1.start_ms;

            for i in 1..prepared_labels.len() {
                let (ref next_lbl, next_clip) = prepared_labels[i];
                let prev_clip = prepared_labels[i - 1].1;
                let next_out = format!("main_chain_{}", stage_counter);
                stage_counter += 1;

                if let Some(tr) = transitions_map.get(&(prev_clip.id.as_str(), next_clip.id.as_str())) {
                    let tr_dur_s = (tr.duration_ms as f64 / 1000.0).max(0.1);
                    let offset_s = ((chain_end_ms.saturating_sub(chain_start_ms)) as f64 / 1000.0 - tr_dur_s).max(0.0);
                    let xfade_name = map_transition_kind(&tr.kind);
                    filter_parts.push(format!(
                        "[{}][{}]xfade=transition={}:duration={:.3}:offset={:.3}[{}]",
                        chain_lbl, next_lbl, xfade_name, tr_dur_s, offset_s, next_out
                    ));
                    chain_end_ms = next_clip.start_ms + next_clip.duration_ms;
                } else {
                    // Overlay next clip at its exact start_ms
                    let start_s = next_clip.start_ms as f64 / 1000.0;
                    let end_s = (next_clip.start_ms + next_clip.duration_ms) as f64 / 1000.0;
                    let shifted = format!("main_shift_{}", stage_counter);
                    filter_parts.push(format!(
                        "[{}]setpts=PTS-STARTPTS+{:.3}/TB[{}]",
                        next_lbl, start_s, shifted
                    ));
                    filter_parts.push(format!(
                        "[{}][{}]overlay=0:0:enable='between(t,{:.3},{:.3})'[{}]",
                        chain_lbl, shifted, start_s, end_s, next_out
                    ));
                    chain_end_ms = chain_end_ms.max(next_clip.start_ms + next_clip.duration_ms);
                }
                chain_lbl = next_out;
            }

            // Composite the main chain onto base0 at chain_start_ms
            let start_s = chain_start_ms as f64 / 1000.0;
            let end_s = chain_end_ms as f64 / 1000.0;
            let main_shifted = format!("main_base_shift_{}", stage_counter);
            let next_base = format!("comp_main_{}", stage_counter);
            stage_counter += 1;
            filter_parts.push(format!(
                "[{}]setpts=PTS-STARTPTS+{:.3}/TB[{}]",
                chain_lbl, start_s, main_shifted
            ));
            filter_parts.push(format!(
                "[{}][{}]overlay=0:0:enable='between(t,{:.3},{:.3})'[{}]",
                current_video, main_shifted, start_s, end_s, next_base
            ));
            current_video = next_base;
        }
    }

    // 2. Overlay tracks (images / PiP videos)
    for track in timeline.tracks.iter().filter(|t| t.kind == TrackKind::Overlay) {
        for clip in &track.clips {
            let media_id = match &clip.media_id {
                Some(id) => id,
                None => continue,
            };
            let source = match media_map.get(media_id) {
                Some(s) => s,
                None => continue,
            };

            let idx = input_index;
            input_index += 1;
            if clip.kind == ClipKind::Image {
                args.push("-loop".to_string());
                args.push("1".to_string());
                args.push("-t".to_string());
                args.push(format!("{:.3}", clip.duration_ms as f64 / 1000.0));
            }
            args.push("-i".to_string());
            args.push(source.file_path.clone());

            let prep_lbl = format!("ov_prep_{}", stage_counter);
            let next_base = format!("comp_ov_{}", stage_counter);
            stage_counter += 1;

            let vf = build_visual_clip_filter(idx, clip, out_w, out_h, fps, &prep_lbl, true, isf_dir);
            filter_parts.push(vf);

            let start_s = clip.start_ms as f64 / 1000.0;
            let end_s = (clip.start_ms + clip.duration_ms) as f64 / 1000.0;
            let ox = format!("({:.4}*W-w/2)", clip.transform.x);
            let oy = format!("({:.4}*H-h/2)", clip.transform.y);
            filter_parts.push(format!(
                "[{}][{}]overlay=x={}:y={}:enable='between(t,{:.3},{:.3})'[{}]",
                current_video, prep_lbl, ox, oy, start_s, end_s, next_base
            ));
            current_video = next_base;

            if clip.kind == ClipKind::Video && source.has_audio && !track.muted && !clip.audio.muted {
                let albl = format!("aud_ov_{}", stage_counter);
                filter_parts.push(build_audio_clip_filter(idx, clip, &albl));
                audio_labels.push(albl);
            }
        }
    }

    // 3. Text tracks
    for track in timeline.tracks.iter().filter(|t| t.kind == TrackKind::Text) {
        for clip in &track.clips {
            let Some(ref text) = clip.text else { continue };
            let next_base = format!("comp_txt_{}", stage_counter);
            stage_counter += 1;

            let start_s = clip.start_ms as f64 / 1000.0;
            let end_s = (clip.start_ms + clip.duration_ms) as f64 / 1000.0;
            let font_px = ((text.font_size_pct * out_h as f64) * clip.transform.scale).round().max(14.0) as u32;
            let escaped = escape_drawtext(&text.content);
            let x_expr = format!("(w*{:.4}-text_w/2)", clip.transform.x);
            let y_expr = format!("(h*{:.4}-text_h/2)", clip.transform.y);

            let mut draw = format!(
                "[{}]drawtext=text='{}':expansion=none:fontsize={}:fontcolor={}:x={}:y={}",
                current_video,
                escaped,
                font_px,
                text.color.replace('#', "0x"),
                x_expr,
                y_expr
            );

            if let Some(ref bg) = text.background_color {
                if !bg.is_empty() {
                    draw.push_str(&format!(
                        ":box=1:boxcolor={}@0.8:boxborderw=14",
                        bg.replace('#', "0x")
                    ));
                }
            }
            if let Some(ref stroke) = text.stroke_color {
                if text.stroke_width > 0.0 {
                    draw.push_str(&format!(
                        ":borderw={:.1}:bordercolor={}",
                        text.stroke_width,
                        stroke.replace('#', "0x")
                    ));
                }
            }
            if text.shadow {
                draw.push_str(":shadowx=2:shadowy=2:shadowcolor=0x000000@0.6");
            }
            draw.push_str(&format!(
                ":enable='between(t,{:.3},{:.3})'[{}]",
                start_s, end_s, next_base
            ));

            filter_parts.push(draw);
            current_video = next_base;
        }
    }

    // 4. Audio tracks
    for track in timeline.tracks.iter().filter(|t| t.kind == TrackKind::Audio) {
        if track.muted {
            continue;
        }
        for clip in &track.clips {
            if clip.audio.muted {
                continue;
            }
            let Some(ref media_id) = clip.media_id else { continue };
            let Some(source) = media_map.get(media_id) else { continue };
            if !source.has_audio {
                continue;
            }
            let idx = input_index;
            input_index += 1;
            args.push("-i".to_string());
            args.push(source.file_path.clone());

            let albl = format!("aud_trk_{}", stage_counter);
            stage_counter += 1;
            filter_parts.push(build_audio_clip_filter(idx, clip, &albl));
            audio_labels.push(albl);
        }
    }

    // Mix audio or generate silent track
    let final_audio = if audio_labels.is_empty() {
        filter_parts.push(format!(
            "anullsrc=r=44100:cl=stereo:d={:.3}[aout]",
            total_s
        ));
        "aout".to_string()
    } else if audio_labels.len() == 1 {
        let lbl = audio_labels.remove(0);
        filter_parts.push(format!("[{}]apad=whole_dur={:.3}[aout]", lbl, total_s));
        "aout".to_string()
    } else {
        let joined: String = audio_labels.iter().map(|l| format!("[{}]", l)).collect();
        filter_parts.push(format!(
            "{}amix=inputs={}:duration=longest:normalize=0,apad=whole_dur={:.3}[aout]",
            joined,
            audio_labels.len(),
            total_s
        ));
        "aout".to_string()
    };

    args.push("-filter_complex".to_string());
    args.push(filter_parts.join(";"));
    args.push("-map".to_string());
    args.push(format!("[{}]", current_video));
    args.push("-map".to_string());
    args.push(format!("[{}]", final_audio));
    args.extend([
        "-c:v".to_string(),
        "libx264".to_string(),
        "-preset".to_string(),
        "medium".to_string(),
        "-crf".to_string(),
        "20".to_string(),
        "-pix_fmt".to_string(),
        "yuv420p".to_string(),
        "-c:a".to_string(),
        "aac".to_string(),
        "-b:a".to_string(),
        "192k".to_string(),
        "-t".to_string(),
        format!("{:.3}", total_s),
        "-movflags".to_string(),
        "+faststart".to_string(),
        "-progress".to_string(),
        "pipe:1".to_string(),
        "-nostats".to_string(),
        output_path.to_string_lossy().to_string(),
    ]);

    Ok((args, total_ms))
}

fn build_visual_clip_filter(
    input_idx: usize,
    clip: &Clip,
    out_w: u32,
    out_h: u32,
    fps: u32,
    out_label: &str,
    is_overlay: bool,
    isf_dir: Option<&Path>,
) -> String {
    let mut chain = Vec::new();
    let src_start_s = clip.source_start_ms as f64 / 1000.0;
    let src_end_s = clip.source_end_ms as f64 / 1000.0;
    let speed = clip.speed.clamp(0.25, 4.0);

    if clip.kind == ClipKind::Video {
        chain.push(format!("trim=start={:.3}:end={:.3}", src_start_s, src_end_s));
        chain.push("setpts=PTS-STARTPTS".to_string());
        if (speed - 1.0).abs() > 0.01 {
            chain.push(format!("setpts=PTS/{:.4}", speed));
        }
    } else {
        chain.push("setpts=PTS-STARTPTS".to_string());
    }

    if is_overlay {
        let target_w = ((out_w as f64 * 0.45 * clip.transform.scale).round() as u32).max(32);
        chain.push(format!("scale={}:-2", target_w));
        let start_s = clip.start_ms as f64 / 1000.0;
        chain.push(format!("setpts=PTS+{:.3}/TB", start_s));
    } else {
        match clip.framing.mode.as_str() {
            "contain_black" => {
                chain.push(format!(
                    "scale={}:{}:force_original_aspect_ratio=decrease,pad={}:{}:(ow-iw)/2:(oh-ih)/2:black",
                    out_w, out_h, out_w, out_h
                ));
            }
            "contain_blur" => {
                // Simple high-compatibility fit with dark slate pad for single-chain or split blur
                chain.push(format!(
                    "scale={}:{}:force_original_aspect_ratio=decrease,pad={}:{}:(ow-iw)/2:(oh-ih)/2:#111118",
                    out_w, out_h, out_w, out_h
                ));
            }
            _ => {
                // "cover" with focal point
                let fx = clip.framing.focal_x.clamp(0.0, 1.0);
                let fy = clip.framing.focal_y.clamp(0.0, 1.0);
                chain.push(format!(
                    "scale={}:{}:force_original_aspect_ratio=increase,crop={}:{}:(iw-{})*{:.3}:(ih-{})*{:.3}",
                    out_w, out_h, out_w, out_h, out_w, fx, out_h, fy
                ));
            }
        }
    }

    // Color & visual effects
    let fx = &clip.effects;
    if fx.brightness.abs() > 0.01 || (fx.contrast - 1.0).abs() > 0.01 || (fx.saturation - 1.0).abs() > 0.01 {
        chain.push(format!(
            "eq=brightness={:.3}:contrast={:.3}:saturation={:.3}",
            fx.brightness.clamp(-1.0, 1.0),
            fx.contrast.clamp(0.0, 2.0),
            fx.saturation.clamp(0.0, 2.0)
        ));
    }
    if fx.blur > 0.1 {
        chain.push(format!("boxblur={:.1}:1", fx.blur.clamp(0.0, 20.0)));
    }
    if fx.flip_horizontal {
        chain.push("hflip".to_string());
    }
    match fx.filter_preset.as_str() {
        "grayscale" => chain.push("hue=s=0".to_string()),
        "sepia" => chain.push("colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131".to_string()),
        "vignette" => chain.push("vignette".to_string()),
        _ => {}
    }

    // Effet ISF : conversion en shader libplacebo (GPU) si disponible.
    if let (Some(isf), Some(dir)) = (&fx.isf, isf_dir) {
        if isf.vertex_source.is_some() {
            tracing::warn!(
                shader = %isf.name,
                "effet ISF avec vertex shader : aperçu uniquement, ignoré à l'export"
            );
        } else {
            match build_hook_shader(&isf.source, &isf.params) {
                Ok(hook) => {
                    let filename = format!("{}.hook", hash_shader(&hook));
                    let path = dir.join(&filename);
                    if !path.exists() {
                        if let Err(err) = std::fs::write(&path, &hook) {
                            tracing::warn!(
                                "impossible d'écrire le shader ISF '{}': {}",
                                isf.name,
                                err
                            );
                        }
                    }
                    if path.exists() {
                        let escaped = path
                            .to_string_lossy()
                            .replace('\\', "\\\\")
                            .replace(':', "\\:");
                        chain.push(format!("libplacebo=custom_shader_path={}", escaped));
                    }
                }
                Err(err) => {
                    tracing::warn!("effet ISF '{}' non exportable : {}", isf.name, err);
                }
            }
        }
    }

    chain.push(format!("fps={}", fps));
    chain.push("format=rgba".to_string());

    format!("[{}:v]{}[{}]", input_idx, chain.join(","), out_label)
}

fn build_audio_clip_filter(input_idx: usize, clip: &Clip, out_label: &str) -> String {
    let mut chain = Vec::new();
    let src_start_s = clip.source_start_ms as f64 / 1000.0;
    let src_end_s = clip.source_end_ms as f64 / 1000.0;
    let speed = clip.speed.clamp(0.25, 4.0);
    let dur_s = clip.duration_ms as f64 / 1000.0;

    chain.push(format!("atrim=start={:.3}:end={:.3}", src_start_s, src_end_s));
    chain.push("asetpts=PTS-STARTPTS".to_string());

    if (speed - 1.0).abs() > 0.01 {
        chain.push(build_atempo_chain(speed));
    }
    if (clip.audio.volume - 1.0).abs() > 0.01 {
        chain.push(format!("volume={:.3}", clip.audio.volume.clamp(0.0, 2.0)));
    }
    if clip.audio.fade_in_ms > 0 {
        chain.push(format!(
            "afade=t=in:st=0:d={:.3}",
            clip.audio.fade_in_ms as f64 / 1000.0
        ));
    }
    if clip.audio.fade_out_ms > 0 && dur_s > 0.1 {
        let fade_d = (clip.audio.fade_out_ms as f64 / 1000.0).min(dur_s);
        let st = (dur_s - fade_d).max(0.0);
        chain.push(format!("afade=t=out:st={:.3}:d={:.3}", st, fade_d));
    }
    if clip.start_ms > 0 {
        chain.push(format!("adelay={}|{}", clip.start_ms, clip.start_ms));
    }

    format!("[{}:a]{}[{}]", input_idx, chain.join(","), out_label)
}

fn map_transition_kind(kind: &str) -> &'static str {
    match kind {
        // Historique : noms déjà compatibles xfade
        "fade" => "fade",
        "fadeblack" => "fadeblack",
        "slideleft" => "slideleft",
        "slideright" => "slideright",
        "slideup" => "slideup",
        "slidedown" => "slidedown",
        "wipeleft" => "wipeleft",
        "zoomin" => "zoomin",

        // gl-transitions : équivalents xfade les plus proches
        "Fade" | "FadeColor" | "CrossWarp" | "StaticFade" => "fade",
        "FadeGrayscale" => "fadegrays",
        "FlashFade" => "fadewhite",
        "CircleOpen" | "CircleBurst" | "CirclePacking" => "circleopen",
        "CircleIris" | "RectangleIris" | "IrisFold" => "circlecrop",
        "HorizontalOpen" => "horzopen",
        "HorizontalClose" => "horzclose",
        "VerticalOpen" => "vertopen",
        "VerticalClose" => "vertclose",
        "TopBottom" => "vertopen",
        "LeftRight" => "horzopen",
        "Pixelize" | "Hexagonalize" | "Mosaic" => "pixelize",
        "RadialWipe" | "ClockWipe" | "RadarSweep" | "Pinwheel" | "RingsWipe" => "radial",
        "DirectionalWipe" | "Directional" | "DirectionalEased" => "wipeleft",
        "Squeeze" => "squeezeh",
        "WhipPan" => "smoothleft",
        "WhipTilt" => "smoothup",
        "SlideAwayRight" => "slideright",
        "WindowBlinds" | "InterlaceWipe" | "VhsTracking" => "hlslice",
        "Curtains" | "CurtainRise" => "coverup",
        "DefocusBlur" => "hblur",
        "ZoomWipeLeft" => "wipeleft",
        "ZoomWipeRight" => "wiperight",
        "ZoomInCircles" | "SimpleZoom" | "SimpleZoomOut" | "CrossZoom" => "zoomin",

        // Familles : heuristique sur le nom
        _ => {
            let lower = kind.to_ascii_lowercase();
            if lower.contains("dissolve") || lower.contains("glitch") {
                "dissolve"
            } else if lower.contains("zoom") {
                "zoomin"
            } else if lower.contains("pixel") || lower.contains("hexagon") {
                "pixelize"
            } else if lower.contains("blur") {
                "hblur"
            } else if lower.contains("wipe") {
                "wipeleft"
            } else if lower.contains("slide")
                || lower.contains("push")
                || lower.contains("pan")
            {
                "slideleft"
            } else if lower.contains("circle") {
                "circleopen"
            } else if lower.contains("iris") {
                "circlecrop"
            } else if lower.contains("fold") || lower.contains("burn") {
                "fadeblack"
            } else {
                "fade"
            }
        }
    }
}


#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::models::project::TimelineProject;

    #[test]
    fn test_resolve_dimensions() {
        assert_eq!(resolve_dimensions("16:9", "1080p"), (1920, 1080));
        assert_eq!(resolve_dimensions("9:16", "1080p"), (1080, 1920));
        assert_eq!(resolve_dimensions("1:1", "720p"), (720, 720));
        assert_eq!(resolve_dimensions("4:5", "1080p"), (1080, 1350));
    }

    #[test]
    fn test_atempo_chain_bounds() {
        assert_eq!(build_atempo_chain(1.0), "atempo=1.0000");
        assert_eq!(build_atempo_chain(4.0), "atempo=2.0,atempo=2.0000");
        assert_eq!(build_atempo_chain(0.25), "atempo=0.5,atempo=0.5000");
    }

    #[test]
    fn test_map_transition_kind() {
        assert_eq!(map_transition_kind("fade"), "fade");
        assert_eq!(map_transition_kind("slideleft"), "slideleft");
        assert_eq!(map_transition_kind("CrossWarp"), "fade");
        assert_eq!(map_transition_kind("CircleOpen"), "circleopen");
        assert_eq!(map_transition_kind("HorizontalOpen"), "horzopen");
        assert_eq!(map_transition_kind("Pixelize"), "pixelize");
        assert_eq!(map_transition_kind("GlitchMemories"), "dissolve");
        assert_eq!(map_transition_kind("FilmDissolve"), "dissolve");
        assert_eq!(map_transition_kind("WhipPan"), "smoothleft");
        assert_eq!(map_transition_kind("Inconnue"), "fade");
    }

    #[test]
    fn test_compile_empty_timeline() {
        let tl = TimelineProject::empty("9:16", 30);
        let media = HashMap::new();
        let out = Path::new("/tmp/out.mp4");
        let (args, total_ms) =
            compile_export_args(&tl, &media, out, "9:16", "1080p", 30, None).unwrap();
        assert_eq!(total_ms, 1000);
        assert!(args.contains(&"-filter_complex".to_string()));
        assert!(args.contains(&"/tmp/out.mp4".to_string()));
    }

    #[test]
    fn test_isf_effect_adds_libplacebo_filter() {
        let clip = Clip {
            id: "clip-isf".to_string(),
            kind: ClipKind::Image,
            name: "ISF".to_string(),
            media_id: Some("media-1".to_string()),
            start_ms: 0,
            duration_ms: 1000,
            source_start_ms: 0,
            source_end_ms: 1000,
            speed: 1.0,
            transform: Default::default(),
            framing: Default::default(),
            effects: crate::app::models::project::EffectSettings {
                isf: Some(crate::app::models::project::IsfEffect {
                    name: "Vibrance".to_string(),
                    source: r#"/*{
                        "INPUTS": [
                            { "NAME": "inputImage", "TYPE": "image" },
                            { "NAME": "vibrance", "TYPE": "float", "DEFAULT": 0.0 }
                        ]
                    }*/
                    void main() {
                        vec4 c = IMG_THIS_PIXEL(inputImage);
                        c.rgb += vibrance;
                        gl_FragColor = c;
                    }"#
                    .to_string(),
                    vertex_source: None,
                    params: HashMap::new(),
                }),
                ..Default::default()
            },
            audio: Default::default(),
            text: None,
        };

        let dir = std::env::temp_dir().join("quicut-isf-test");
        std::fs::create_dir_all(&dir).unwrap();

        let filter = build_visual_clip_filter(0, &clip, 640, 360, 30, "out", false, Some(&dir));
        assert!(filter.contains("libplacebo=custom_shader_path="));
        assert!(filter.contains(".hook"));

        // Sans répertoire ISF (ou sans libplacebo), l'effet est simplement ignoré.
        let fallback = build_visual_clip_filter(0, &clip, 640, 360, 30, "out", false, None);
        assert!(!fallback.contains("libplacebo"));
    }
}
