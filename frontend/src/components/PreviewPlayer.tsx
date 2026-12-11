import { useEffect, useRef, useState } from "react";
import { Pause, Play, SkipBack, Volume2, VolumeX } from "lucide-react";
import { storageUrl } from "../api/client";
import {
  findActiveTransition,
  getCanvasLogicalSize,
  MediaElementMap,
  renderTimelineFrame,
} from "../engine/previewRenderer";
import { loadGlTransitions } from "../engine/glTransitions";

import type { AspectRatio, MediaAsset, TimelineProject } from "../types/timeline";

interface PreviewPlayerProps {
  timeline: TimelineProject;
  media: MediaAsset[];
  previewRatio: AspectRatio;
  onChangePreviewRatio: (ratio: AspectRatio) => void;
  playheadMs: number;
  durationMs: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onSeek: (ms: number) => void;
}

const RATIOS: AspectRatio[] = ["16:9", "9:16", "1:1", "4:5"];

function formatTimecode(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((ms % 1000) / 100);
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}.${tenths}`;
}

export function PreviewPlayer({
  timeline,
  media,
  previewRatio,
  onChangePreviewRatio,
  playheadMs,
  durationMs,
  isPlaying,
  onTogglePlay,
  onSeek,
}: PreviewPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const elementsRef = useRef<MediaElementMap>(new Map());
  const [muted, setMuted] = useState(false);
  const [glReady, setGlReady] = useState(false);
  const [mediaVersion, setMediaVersion] = useState(0);
  const hasTransitions = timeline.tracks.some((t) => t.transitions.length > 0);

  // Charge la collection gl-transitions uniquement si la timeline en contient.
  useEffect(() => {
    if (!hasTransitions) return;
    let cancelled = false;
    loadGlTransitions()
      .then(() => {
        if (!cancelled) setGlReady(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hasTransitions]);

  // Sync HTML media elements for loaded assets
  useEffect(() => {
    const map = elementsRef.current;
    const validIds = new Set(media.map((m) => m.id));

    for (const [id, el] of map.entries()) {
      if (!validIds.has(id)) {
        if (el instanceof HTMLMediaElement) el.pause();
        map.delete(id);
      }
    }

    for (const asset of media) {
      const src = storageUrl(asset.proxyPath || asset.filePath);
      if (!src) continue;
      if (!map.has(asset.id)) {
        if (asset.mediaType === "video") {
          const video = document.createElement("video");
          video.crossOrigin = "anonymous";
          video.preload = "auto";
          video.playsInline = true;
          video.src = src;
          video.addEventListener(
            "loadeddata",
            () => setMediaVersion((v) => v + 1),
            { once: true }
          );
          map.set(asset.id, video);
        } else if (asset.mediaType === "image") {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => setMediaVersion((v) => v + 1);
          img.src = src;
          map.set(asset.id, img);
        } else if (asset.mediaType === "audio") {
          const audio = document.createElement("audio");
          audio.src = src;
          audio.preload = "auto";
          map.set(asset.id, audio);
        }
      }
    }
  }, [media]);

  // Synchronize video/audio elements with playheadMs and render Canvas frame
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { width, height } = getCanvasLogicalSize(previewRatio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const activeMediaIds = new Set<string>();
    const activeTransition = findActiveTransition(timeline, playheadMs);
    const transitionClipIds = new Set<string>();
    if (activeTransition) {
      transitionClipIds.add(activeTransition.fromClip.id);
      transitionClipIds.add(activeTransition.toClip.id);
    }

    for (const track of timeline.tracks) {
      for (const clip of track.clips) {
        if (!clip.mediaId) continue;
        const el = elementsRef.current.get(clip.mediaId);
        if (!el || !(el instanceof HTMLMediaElement)) continue;

        const isActive =
          playheadMs >= clip.startMs && playheadMs < clip.startMs + clip.durationMs;
        const inTransition = transitionClipIds.has(clip.id);
        if (!isActive && !inTransition) continue;

        activeMediaIds.add(clip.mediaId);
        const relMs = Math.max(0, playheadMs - clip.startMs);
        const targetSec = (clip.sourceStartMs + relMs * clip.speed) / 1000;
        const shouldPlay =
          isPlaying && (isActive || (inTransition && playheadMs >= clip.startMs));

        el.playbackRate = clip.speed;
        el.muted = muted || track.muted || clip.audio.muted;
        el.volume = Math.max(0, Math.min(1, clip.audio.volume));

        if (Math.abs(el.currentTime - targetSec) > (isPlaying ? 0.25 : 0.06)) {
          el.currentTime = Math.max(0, targetSec);
        }
        if (shouldPlay && el.paused) {
          el.play().catch(() => {});
        } else if (!shouldPlay && !el.paused) {
          el.pause();
        }
      }
    }

    for (const [id, el] of elementsRef.current.entries()) {
      if (el instanceof HTMLMediaElement && !activeMediaIds.has(id) && !el.paused) {
        el.pause();
      }
    }

    renderTimelineFrame(ctx, timeline, elementsRef.current, previewRatio, playheadMs);
  }, [timeline, previewRatio, playheadMs, isPlaying, muted, glReady, mediaVersion]);

  const { width, height } = getCanvasLogicalSize(previewRatio);

  return (
    <section className="flex-1 bg-[#0b0b10] flex flex-col min-w-0 min-h-0">
      {/* Top Ratio Bar */}
      <div className="px-4 py-2 border-b border-zinc-800/70 flex items-center justify-between bg-[#101017]">
        <span className="text-xs text-zinc-400">Prévisualisation en direct</span>
        <div className="flex items-center gap-1 bg-[#0b0b10] p-1 rounded-lg border border-zinc-800">
          {RATIOS.map((r) => (
            <button
              key={r}
              onClick={() => onChangePreviewRatio(r)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                previewRatio === r
                  ? "bg-cyan-500 text-zinc-950 font-semibold"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Canvas Stage */}
      <div className="flex-1 flex items-center justify-center p-4 min-h-0 overflow-hidden">
        <div
          className="relative max-h-full max-w-full flex items-center justify-center shadow-2xl shadow-black/80 border border-zinc-800 rounded-lg overflow-hidden bg-black"
          style={{ aspectRatio: `${width} / ${height}` }}
        >
          <canvas
            ref={canvasRef}
            className="w-full h-full object-contain block"
          />
        </div>
      </div>

      {/* Transport Controls */}
      <div className="px-4 py-2.5 border-t border-zinc-800/70 bg-[#101017] flex items-center justify-between">
        <div className="text-xs font-mono text-zinc-300 w-36">
          <span className="text-cyan-400">{formatTimecode(playheadMs)}</span>
          <span className="text-zinc-600"> / </span>
          <span>{formatTimecode(durationMs)}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => onSeek(0)}
            className="p-2 rounded-lg hover:bg-zinc-800 text-zinc-300 cursor-pointer"
            title="Revenir au début"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            onClick={onTogglePlay}
            className="w-9 h-9 rounded-full bg-cyan-500 hover:bg-cyan-400 text-zinc-950 flex items-center justify-center transition cursor-pointer shadow-lg shadow-cyan-500/20"
            title="Lecture / Pause (Espace)"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
        </div>

        <div className="w-36 flex justify-end">
          <button
            onClick={() => setMuted((m) => !m)}
            className="p-2 rounded-lg hover:bg-zinc-800 text-zinc-300 cursor-pointer"
            title={muted ? "Réactiver le son" : "Couper le son"}
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </section>
  );
}
