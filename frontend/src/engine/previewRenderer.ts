import type {
  AspectRatio,
  Clip,
  TimelineProject,
  Transition,
} from "../types/timeline";
import { findGlTransition } from "./glTransitions";
import { renderGlTransitionFrame } from "./glTransitionRenderer";
import { renderIsfFrame } from "../isf/isfRenderer";

export function getCanvasLogicalSize(ratio: AspectRatio): { width: number; height: number } {
  switch (ratio) {
    case "9:16":
      return { width: 540, height: 960 };
    case "1:1":
      return { width: 720, height: 720 };
    case "4:5":
      return { width: 640, height: 800 };
    case "16:9":
    default:
      return { width: 960, height: 540 };
  }
}

export type MediaElementMap = Map<
  string,
  HTMLVideoElement | HTMLImageElement | HTMLAudioElement
>;

function buildCssFilter(clip: Clip): string {
  const parts: string[] = [];
  const fx = clip.effects;
  const b = Math.max(0, 1 + fx.brightness);
  if (Math.abs(b - 1) > 0.01) parts.push(`brightness(${b.toFixed(2)})`);
  if (Math.abs(fx.contrast - 1) > 0.01) parts.push(`contrast(${fx.contrast.toFixed(2)})`);
  if (Math.abs(fx.saturation - 1) > 0.01) parts.push(`saturate(${fx.saturation.toFixed(2)})`);
  if (fx.blur > 0.1) parts.push(`blur(${fx.blur.toFixed(1)}px)`);
  if (fx.filterPreset === "grayscale") parts.push("grayscale(100%)");
  if (fx.filterPreset === "sepia") parts.push("sepia(100%)");
  return parts.length > 0 ? parts.join(" ") : "none";
}

function drawClipContent(
  ctx: CanvasRenderingContext2D,
  el: HTMLVideoElement | HTMLImageElement,
  clip: Clip,
  canvasW: number,
  canvasH: number,
  playheadMs: number,
  isOverlay: boolean,
  applyOpacity: boolean
) {
  const srcW = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
  const srcH = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
  if (!srcW || !srcH) return;

  ctx.save();
  if (applyOpacity) {
    ctx.globalAlpha = Math.max(0, Math.min(1, clip.transform.opacity));
  }
  ctx.filter = buildCssFilter(clip);

  // Ken Burns progress 0..1
  let kbScale = 1;
  if (clip.kind === "image" && clip.effects.kenBurns !== "none") {
    const p = Math.max(0, Math.min(1, (playheadMs - clip.startMs) / Math.max(1, clip.durationMs)));
    kbScale = clip.effects.kenBurns === "zoom_in" ? 1 + 0.15 * p : 1.15 - 0.15 * p;
  }

  if (isOverlay) {
    const targetW = canvasW * 0.45 * clip.transform.scale * kbScale;
    const targetH = targetW * (srcH / srcW);
    const cx = clip.transform.x * canvasW;
    const cy = clip.transform.y * canvasH;
    ctx.translate(cx, cy);
    ctx.rotate((clip.transform.rotation * Math.PI) / 180);
    if (clip.effects.flipHorizontal) ctx.scale(-1, 1);
    ctx.drawImage(el, -targetW / 2, -targetH / 2, targetW, targetH);
  } else {
    const mode = clip.framing.mode;
    if (mode === "contain_blur" || mode === "contain_black") {
      if (mode === "contain_blur") {
        ctx.save();
        ctx.filter = "blur(24px) brightness(0.55)";
        const coverScale = Math.max(canvasW / srcW, canvasH / srcH);
        const bw = srcW * coverScale;
        const bh = srcH * coverScale;
        ctx.drawImage(el, (canvasW - bw) / 2, (canvasH - bh) / 2, bw, bh);
        ctx.restore();
      }
      const fitScale = Math.min(canvasW / srcW, canvasH / srcH) * clip.transform.scale * kbScale;
      const dw = srcW * fitScale;
      const dh = srcH * fitScale;
      const dx = (canvasW - dw) / 2;
      const dy = (canvasH - dh) / 2;
      ctx.translate(canvasW / 2, canvasH / 2);
      if (clip.effects.flipHorizontal) ctx.scale(-1, 1);
      ctx.drawImage(el, dx - canvasW / 2, dy - canvasH / 2, dw, dh);
    } else {
      // "cover" with focalX / focalY
      const coverScale = Math.max(canvasW / srcW, canvasH / srcH) * clip.transform.scale * kbScale;
      const dw = srcW * coverScale;
      const dh = srcH * coverScale;
      const dx = -(dw - canvasW) * clip.framing.focalX;
      const dy = -(dh - canvasH) * clip.framing.focalY;
      if (clip.effects.flipHorizontal) {
        ctx.translate(canvasW, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(el, dx, dy, dw, dh);
    }

    if (clip.effects.filterPreset === "vignette") {
      ctx.filter = "none";
      const grad = ctx.createRadialGradient(
        canvasW / 2,
        canvasH / 2,
        canvasW * 0.25,
        canvasW / 2,
        canvasH / 2,
        Math.max(canvasW, canvasH) * 0.72
      );
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, "rgba(0,0,0,0.65)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvasW, canvasH);
    }
  }

  ctx.restore();
}

const isfScratch = document.createElement("canvas");

/**
 * Dessine un clip en appliquant ses effets. Si un effet ISF est présent, le
 * contenu est d'abord composé hors écran puis passé au shader GLSL (WebGL2)
 * avant d'être déposé sur le canvas de prévisualisation.
 */
function drawVisualSource(
  ctx: CanvasRenderingContext2D,
  el: HTMLVideoElement | HTMLImageElement,
  clip: Clip,
  canvasW: number,
  canvasH: number,
  playheadMs: number,
  isOverlay: boolean
) {
  const isf = clip.effects.isf;
  if (!isf) {
    drawClipContent(ctx, el, clip, canvasW, canvasH, playheadMs, isOverlay, true);
    return;
  }

  if (isfScratch.width !== canvasW || isfScratch.height !== canvasH) {
    isfScratch.width = canvasW;
    isfScratch.height = canvasH;
  }
  const scratchCtx = isfScratch.getContext("2d");
  if (!scratchCtx) {
    drawClipContent(ctx, el, clip, canvasW, canvasH, playheadMs, isOverlay, true);
    return;
  }

  scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
  scratchCtx.clearRect(0, 0, canvasW, canvasH);
  drawClipContent(scratchCtx, el, clip, canvasW, canvasH, playheadMs, isOverlay, false);

  const rendered = renderIsfFrame({
    name: isf.name,
    source: isf.source,
    vertexSource: isf.vertexSource,
    params: isf.params,
    input: isfScratch,
    width: canvasW,
    height: canvasH,
    timeSec: Math.max(0, playheadMs - clip.startMs) / 1000,
  });

  if (!rendered) {
    drawClipContent(ctx, el, clip, canvasW, canvasH, playheadMs, isOverlay, true);
    return;
  }

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, clip.transform.opacity));
  ctx.drawImage(rendered, 0, 0, canvasW, canvasH);
  ctx.restore();
}

function drawTextOverlay(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  canvasW: number,
  canvasH: number,
  playheadMs: number
) {
  const t = clip.text;
  if (!t || !t.content) return;

  const elapsed = playheadMs - clip.startMs;
  const remaining = clip.startMs + clip.durationMs - playheadMs;
  const animDur = 350;

  let alpha = clip.transform.opacity;
  let offsetY = 0;
  let scaleAnim = 1;

  if (t.animationIn === "fade" && elapsed < animDur) {
    alpha *= Math.max(0, elapsed / animDur);
  } else if (t.animationIn === "slide_up" && elapsed < animDur) {
    const p = 1 - Math.max(0, elapsed / animDur);
    offsetY = p * canvasH * 0.06;
    alpha *= 1 - p;
  } else if (t.animationIn === "pop" && elapsed < animDur) {
    const p = Math.max(0, elapsed / animDur);
    scaleAnim = 0.7 + 0.3 * p;
  }

  if (t.animationOut === "fade" && remaining < animDur) {
    alpha *= Math.max(0, remaining / animDur);
  }

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  const fontPx = Math.max(12, Math.round(t.fontSizePct * canvasH * clip.transform.scale));
  ctx.font = `${t.fontWeight} ${fontPx}px ${t.fontFamily}, sans-serif`;
  ctx.textAlign = t.align;
  ctx.textBaseline = "middle";

  const cx = clip.transform.x * canvasW;
  const cy = clip.transform.y * canvasH + offsetY;
  ctx.translate(cx, cy);
  ctx.rotate((clip.transform.rotation * Math.PI) / 180);
  ctx.scale(scaleAnim, scaleAnim);

  const lines = t.content.split("\n");
  const lineHeight = fontPx * 1.25;
  const totalH = lines.length * lineHeight;
  const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 20);

  if (t.backgroundColor) {
    const padX = fontPx * 0.45;
    const padY = fontPx * 0.28;
    const boxW = maxW + padX * 2;
    const boxH = totalH + padY * 2;
    const boxX = t.align === "center" ? -boxW / 2 : t.align === "left" ? -padX : -boxW + padX;
    const boxY = -boxH / 2;
    ctx.fillStyle = `${t.backgroundColor}cc`;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 10);
    ctx.fill();
  }

  if (t.shadow) {
    ctx.shadowColor = "rgba(0,0,0,0.65)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 2;
  }

  lines.forEach((line, idx) => {
    const y = -totalH / 2 + lineHeight * (idx + 0.5);
    if (t.strokeColor && t.strokeWidth > 0) {
      ctx.lineWidth = t.strokeWidth;
      ctx.strokeStyle = t.strokeColor;
      ctx.strokeText(line, 0, y);
    }
    ctx.fillStyle = t.color;
    ctx.fillText(line, 0, y);
  });

  ctx.restore();
}

const transitionScratch = {
  from: document.createElement("canvas"),
  to: document.createElement("canvas"),
};

function prepareScratchCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number
): CanvasRenderingContext2D | null {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
  ctx?.clearRect(0, 0, width, height);
  return ctx;
}

/** Compose les deux images puis applique le shader GLSL (gl-transitions). */
function drawGlTransitionFrame(
  ctx: CanvasRenderingContext2D,
  fromEl: HTMLVideoElement | HTMLImageElement,
  toEl: HTMLVideoElement | HTMLImageElement,
  fromClip: Clip,
  toClip: Clip,
  tr: Transition,
  progress: number,
  w: number,
  h: number,
  playheadMs: number
): boolean {
  const fromCtx = prepareScratchCanvas(transitionScratch.from, w, h);
  const toCtx = prepareScratchCanvas(transitionScratch.to, w, h);
  if (!fromCtx || !toCtx) return false;

  drawVisualSource(fromCtx, fromEl, fromClip, w, h, playheadMs, false);
  drawVisualSource(toCtx, toEl, toClip, w, h, playheadMs, false);

  return renderGlTransitionFrame({
    kind: tr.kind,
    from: transitionScratch.from,
    to: transitionScratch.to,
    progress,
    width: w,
    height: h,
    target: ctx,
  });
}

/** Transition active au playhead : elle se termine sur la coupe (comme xfade à l'export). */
export interface ActiveTransition {
  transition: Transition;
  fromClip: Clip;
  toClip: Clip;
  progress: number;
}

export function findActiveTransition(
  timeline: TimelineProject,
  playheadMs: number
): ActiveTransition | null {
  const mainTrack = timeline.tracks.find((t) => t.kind === "mainVideo");
  if (!mainTrack) return null;

  for (const tr of mainTrack.transitions) {
    const fromClip = mainTrack.clips.find((c) => c.id === tr.fromClipId);
    const toClip = mainTrack.clips.find((c) => c.id === tr.toClipId);
    if (!fromClip || !toClip) continue;

    const boundary = fromClip.startMs + fromClip.durationMs;
    const start = Math.max(fromClip.startMs, boundary - tr.durationMs);
    const end = boundary;
    if (end <= start) continue;

    if (playheadMs >= start && playheadMs < end) {
      return {
        transition: tr,
        fromClip,
        toClip,
        progress: (playheadMs - start) / (end - start),
      };
    }
  }

  return null;
}

function drawTransitionFrame(
  ctx: CanvasRenderingContext2D,
  fromEl: HTMLVideoElement | HTMLImageElement,
  toEl: HTMLVideoElement | HTMLImageElement,
  fromClip: Clip,
  toClip: Clip,
  tr: Transition,
  progress: number, // 0..1
  w: number,
  h: number,
  playheadMs: number
) {
  const p = Math.max(0, Math.min(1, progress));

  if (findGlTransition(tr.kind) && drawGlTransitionFrame(
    ctx,
    fromEl,
    toEl,
    fromClip,
    toClip,
    tr,
    p,
    w,
    h,
    playheadMs
  )) {
    return;
  }

  switch (tr.kind) {
    case "fadeblack": {
      if (p < 0.5) {
        drawVisualSource(ctx, fromEl, fromClip, w, h, playheadMs, false);
        ctx.fillStyle = `rgba(0,0,0,${p * 2})`;
        ctx.fillRect(0, 0, w, h);
      } else {
        drawVisualSource(ctx, toEl, toClip, w, h, playheadMs, false);
        ctx.fillStyle = `rgba(0,0,0,${(1 - p) * 2})`;
        ctx.fillRect(0, 0, w, h);
      }
      break;
    }
    case "slideleft": {
      ctx.save();
      ctx.translate(-p * w, 0);
      drawVisualSource(ctx, fromEl, fromClip, w, h, playheadMs, false);
      ctx.restore();
      ctx.save();
      ctx.translate((1 - p) * w, 0);
      drawVisualSource(ctx, toEl, toClip, w, h, playheadMs, false);
      ctx.restore();
      break;
    }
    case "slideright": {
      ctx.save();
      ctx.translate(p * w, 0);
      drawVisualSource(ctx, fromEl, fromClip, w, h, playheadMs, false);
      ctx.restore();
      ctx.save();
      ctx.translate(-(1 - p) * w, 0);
      drawVisualSource(ctx, toEl, toClip, w, h, playheadMs, false);
      ctx.restore();
      break;
    }
    case "wipeleft": {
      drawVisualSource(ctx, fromEl, fromClip, w, h, playheadMs, false);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w * p, h);
      ctx.clip();
      drawVisualSource(ctx, toEl, toClip, w, h, playheadMs, false);
      ctx.restore();
      break;
    }
    case "zoomin": {
      ctx.save();
      const s = 1 + p * 0.25;
      ctx.translate(w / 2, h / 2);
      ctx.scale(s, s);
      ctx.translate(-w / 2, -h / 2);
      drawVisualSource(ctx, fromEl, fromClip, w, h, playheadMs, false);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = p;
      drawVisualSource(ctx, toEl, toClip, w, h, playheadMs, false);
      ctx.restore();
      break;
    }
    case "fade":
    default: {
      drawVisualSource(ctx, fromEl, fromClip, w, h, playheadMs, false);
      ctx.save();
      ctx.globalAlpha = p;
      drawVisualSource(ctx, toEl, toClip, w, h, playheadMs, false);
      ctx.restore();
      break;
    }
  }
}

export function renderTimelineFrame(
  ctx: CanvasRenderingContext2D,
  timeline: TimelineProject,
  mediaElements: MediaElementMap,
  ratio: AspectRatio,
  playheadMs: number
) {
  const { width: w, height: h } = getCanvasLogicalSize(ratio);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = timeline.backgroundColor || "#000000";
  ctx.fillRect(0, 0, w, h);

  // 1. Main Video Track (+ transitions)
  const mainTrack = timeline.tracks.find((t) => t.kind === "mainVideo");
  if (mainTrack) {
    let renderedTransition = false;
    const activeTransition = findActiveTransition(timeline, playheadMs);

    if (activeTransition) {
      const { transition: tr, fromClip, toClip, progress } = activeTransition;
      const fromEl = fromClip.mediaId ? mediaElements.get(fromClip.mediaId) : undefined;
      const toEl = toClip.mediaId ? mediaElements.get(toClip.mediaId) : undefined;
      if (
        fromEl &&
        toEl &&
        !(fromEl instanceof HTMLAudioElement) &&
        !(toEl instanceof HTMLAudioElement)
      ) {
        drawTransitionFrame(
          ctx,
          fromEl,
          toEl,
          fromClip,
          toClip,
          tr,
          progress,
          w,
          h,
          playheadMs
        );
        renderedTransition = true;
      }
    }

    if (!renderedTransition) {
      const activeMain = mainTrack.clips.find(
        (c) => playheadMs >= c.startMs && playheadMs < c.startMs + c.durationMs
      );
      if (activeMain && activeMain.mediaId) {
        const el = mediaElements.get(activeMain.mediaId);
        if (el && !(el instanceof HTMLAudioElement)) {
          drawVisualSource(ctx, el, activeMain, w, h, playheadMs, false);
        }
      }
    }
  }

  // 2. Overlay tracks
  for (const track of timeline.tracks.filter((t) => t.kind === "overlay")) {
    for (const clip of track.clips) {
      if (playheadMs >= clip.startMs && playheadMs < clip.startMs + clip.durationMs && clip.mediaId) {
        const el = mediaElements.get(clip.mediaId);
        if (el && !(el instanceof HTMLAudioElement)) {
          drawVisualSource(ctx, el, clip, w, h, playheadMs, true);
        }
      }
    }
  }

  // 3. Global Effect tracks (if any effect clip active, apply subtle overlay)
  for (const track of timeline.tracks.filter((t) => t.kind === "effect")) {
    for (const clip of track.clips) {
      if (playheadMs >= clip.startMs && playheadMs < clip.startMs + clip.durationMs) {
        if (clip.effects.filterPreset === "vignette") {
          const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, Math.max(w, h) * 0.72);
          grad.addColorStop(0, "rgba(0,0,0,0)");
          grad.addColorStop(1, "rgba(0,0,0,0.65)");
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
        }
      }
    }
  }

  // 4. Text tracks
  for (const track of timeline.tracks.filter((t) => t.kind === "text")) {
    for (const clip of track.clips) {
      if (playheadMs >= clip.startMs && playheadMs < clip.startMs + clip.durationMs) {
        drawTextOverlay(ctx, clip, w, h, playheadMs);
      }
    }
  }
}
