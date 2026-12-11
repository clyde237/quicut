import { useMemo, useRef, useState } from "react";
import {
  Copy,
  Magnet,
  Maximize2,
  Plus,
  Redo2,
  Scissors,
  Trash2,
  Undo2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type {
  Clip,
  MediaAsset,
  TimelineProject,
  TrackKind,
  Transition,
} from "../types/timeline";
import { prettifyTransitionName } from "../engine/glTransitions";

interface TimelineProps {
  height?: number;
  timeline: TimelineProject;
  media: MediaAsset[];
  playheadMs: number;
  durationMs: number;
  selectedClipId: string | null;
  selectedTransitionId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onSeek: (ms: number) => void;
  onSelectClip: (clipId: string | null) => void;
  onSelectTransition: (transitionId: string | null) => void;
  onSplit: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onAddTrack: (kind: TrackKind) => void;
  onToggleTrackMute: (trackId: string) => void;
  onMoveClip: (clipId: string, newStartMs: number) => void;
  onTrimClip: (clipId: string, edge: "left" | "right", newMs: number) => void;
}

export function Timeline({
  height,
  timeline,
  media,
  playheadMs,
  durationMs,
  selectedClipId,
  selectedTransitionId,
  canUndo,
  canRedo,
  onSeek,
  onSelectClip,
  onSelectTransition,
  onSplit,
  onDelete,
  onDuplicate,
  onUndo,
  onRedo,
  onAddTrack,
  onToggleTrackMute,
  onMoveClip,
  onTrimClip,
}: TimelineProps) {
  const [pxPerSec, setPxPerSec] = useState(50);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const mediaById = useMemo(() => {
    const map = new Map<string, MediaAsset>();
    media.forEach((m) => map.set(m.id, m));
    return map;
  }, [media]);

  const totalWidth = Math.max(900, ((durationMs + 5000) / 1000) * pxPerSec);
  const msToPx = (ms: number) => (ms / 1000) * pxPerSec;
  const pxToMs = (px: number) => Math.max(0, Math.round((px / pxPerSec) * 1000));

  const snapPoints = useMemo(() => {
    const pts = new Set<number>([0, playheadMs]);
    for (const t of timeline.tracks) {
      for (const c of t.clips) {
        pts.add(c.startMs);
        pts.add(c.startMs + c.durationMs);
      }
    }
    return Array.from(pts);
  }, [timeline, playheadMs]);

  const applySnap = (ms: number) => {
    if (!snapEnabled) return Math.max(0, ms);
    const thresholdMs = pxToMs(10);
    for (const pt of snapPoints) {
      if (Math.abs(pt - ms) <= thresholdMs) return pt;
    }
    return Math.max(0, ms);
  };

  const handleRulerMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const updateFromClientX = (clientX: number) => {
      const x = Math.max(0, clientX - rect.left);
      onSeek(pxToMs(x));
    };
    updateFromClientX(e.clientX);

    const onMove = (ev: MouseEvent) => updateFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startDragClip = (e: React.MouseEvent, clip: Clip) => {
    e.stopPropagation();
    onSelectClip(clip.id);
    const startX = e.clientX;
    const origStart = clip.startMs;

    const onMove = (ev: MouseEvent) => {
      const deltaMs = pxToMs(ev.clientX - startX) * (ev.clientX < startX ? -1 : 1);
      // Wait: pxToMs clamps >=0, so compute signed delta directly:
      const signedDeltaMs = Math.round(((ev.clientX - startX) / pxPerSec) * 1000);
      const _unused = deltaMs;
      void _unused;
      const target = applySnap(Math.max(0, origStart + signedDeltaMs));
      onMoveClip(clip.id, target);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startTrimClip = (
    e: React.MouseEvent,
    clip: Clip,
    edge: "left" | "right"
  ) => {
    e.stopPropagation();
    onSelectClip(clip.id);
    const startX = e.clientX;
    const origVal = edge === "left" ? clip.startMs : clip.startMs + clip.durationMs;

    const onMove = (ev: MouseEvent) => {
      const signedDeltaMs = Math.round(((ev.clientX - startX) / pxPerSec) * 1000);
      const target = applySnap(Math.max(0, origVal + signedDeltaMs));
      onTrimClip(clip.id, edge, target);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const fitToScreen = () => {
    const containerW = scrollRef.current?.clientWidth ?? 900;
    const target = Math.max(15, Math.min(200, (containerW - 80) / Math.max(5, durationMs / 1000)));
    setPxPerSec(Math.round(target));
  };

  // Ruler ticks every N seconds depending on zoom
  const tickStepSec = pxPerSec < 25 ? 5 : pxPerSec < 60 ? 2 : 1;
  const tickCount = Math.ceil((totalWidth / pxPerSec) / tickStepSec);

  const clipColor = (kind: Clip["kind"]) => {
    switch (kind) {
      case "video":
        return "bg-cyan-600/35 border-cyan-500/60";
      case "image":
        return "bg-indigo-600/35 border-indigo-500/60";
      case "text":
        return "bg-amber-600/35 border-amber-500/60";
      case "audio":
        return "bg-emerald-600/35 border-emerald-500/60";
      default:
        return "bg-fuchsia-600/35 border-fuchsia-500/60";
    }
  };

  return (
    <section
      className="h-72 shrink-0 bg-[#12121a] border-t border-zinc-800/80 flex flex-col select-none"
      style={height !== undefined ? { height } : undefined}
    >
      {/* Timeline Toolbar */}
      <div className="px-3 py-1.5 border-b border-zinc-800/80 bg-[#151520] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="p-1.5 rounded-md hover:bg-zinc-800 disabled:opacity-30 text-zinc-300 cursor-pointer"
            title="Annuler (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="p-1.5 rounded-md hover:bg-zinc-800 disabled:opacity-30 text-zinc-300 cursor-pointer"
            title="Rétablir (Ctrl+Y)"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <div className="h-4 w-px bg-zinc-800 mx-1" />

          <button
            onClick={onSplit}
            disabled={!selectedClipId}
            className="px-2.5 py-1 rounded-md hover:bg-zinc-800 disabled:opacity-35 text-xs text-zinc-200 flex items-center gap-1.5 cursor-pointer"
            title="Couper au curseur (S)"
          >
            <Scissors className="w-3.5 h-3.5 text-cyan-400" />
            Couper
          </button>
          <button
            onClick={onDuplicate}
            disabled={!selectedClipId}
            className="px-2 py-1 rounded-md hover:bg-zinc-800 disabled:opacity-35 text-xs text-zinc-200 flex items-center gap-1 cursor-pointer"
            title="Dupliquer"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onDelete}
            disabled={!selectedClipId}
            className="px-2 py-1 rounded-md hover:bg-rose-500/20 disabled:opacity-35 text-xs text-zinc-200 hover:text-rose-400 flex items-center gap-1 cursor-pointer"
            title="Effacer (Suppr)"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Effacer
          </button>

          <div className="h-4 w-px bg-zinc-800 mx-1" />

          <button
            onClick={() => setSnapEnabled((s) => !s)}
            className={`px-2 py-1 rounded-md text-xs flex items-center gap-1 cursor-pointer ${
              snapEnabled
                ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                : "text-zinc-400 hover:bg-zinc-800"
            }`}
            title="Aimant (Snap)"
          >
            <Magnet className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-zinc-800 mx-1" />

          <button
            onClick={() => onAddTrack("overlay")}
            className="px-2 py-1 rounded bg-zinc-800/80 hover:bg-zinc-700 text-[11px] text-zinc-300 flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" /> Superposition
          </button>
          <button
            onClick={() => onAddTrack("audio")}
            className="px-2 py-1 rounded bg-zinc-800/80 hover:bg-zinc-700 text-[11px] text-zinc-300 flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" /> Audio
          </button>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setPxPerSec((z) => Math.max(15, z - 15))}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 cursor-pointer"
            title="Dézoomer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={15}
            max={200}
            value={pxPerSec}
            onChange={(e) => setPxPerSec(Number(e.target.value))}
            className="w-24 accent-cyan-400"
          />
          <button
            onClick={() => setPxPerSec((z) => Math.min(200, z + 15))}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 cursor-pointer"
            title="Zoomer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={fitToScreen}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 cursor-pointer"
            title="Ajuster à l'écran"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tracks + Ruler Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Track Headers */}
        <div className="w-40 shrink-0 bg-[#101018] border-r border-zinc-800/80 flex flex-col">
          <div className="h-7 border-b border-zinc-800/80 px-2 flex items-center text-[10px] text-zinc-500">
            Pistes
          </div>
          <div className="flex-1 overflow-y-auto">
            {timeline.tracks.map((track) => (
              <div
                key={track.id}
                className="h-12 px-2.5 border-b border-zinc-800/60 flex items-center justify-between text-xs text-zinc-300"
              >
                <span className="truncate text-[11px]">{track.name}</span>
                {(track.kind === "mainVideo" || track.kind === "audio" || track.kind === "overlay") && (
                  <button
                    onClick={() => onToggleTrackMute(track.id)}
                    className={`p-1 rounded cursor-pointer ${
                      track.muted ? "text-rose-400 bg-rose-500/15" : "text-zinc-500 hover:text-zinc-200"
                    }`}
                    title={track.muted ? "Réactiver piste" : "Couper piste"}
                  >
                    <VolumeX className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Scrollable Timeline Canvas */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-auto relative bg-[#0d0d13]"
          onClick={() => {
            onSelectClip(null);
            onSelectTransition(null);
          }}
        >
          <div style={{ width: totalWidth }} className="relative min-h-full">
            {/* Ruler */}
            <div
              onMouseDown={handleRulerMouseDown}
              className="h-7 border-b border-zinc-800/80 bg-[#14141e] relative cursor-pointer sticky top-0 z-20"
            >
              {Array.from({ length: tickCount }).map((_, i) => {
                const sec = i * tickStepSec;
                const left = sec * pxPerSec;
                return (
                  <div
                    key={sec}
                    style={{ left }}
                    className="absolute top-0 bottom-0 border-l border-zinc-700/70 pl-1 text-[10px] text-zinc-500 leading-7"
                  >
                    {sec}s
                  </div>
                );
              })}
            </div>

            {/* Track Lanes */}
            {timeline.tracks.map((track) => (
              <div
                key={track.id}
                className="h-12 border-b border-zinc-800/50 relative"
              >
                {track.clips.map((clip) => {
                  const left = msToPx(clip.startMs);
                  const width = Math.max(24, msToPx(clip.durationMs));
                  const isSelected = selectedClipId === clip.id;
                  const asset = clip.mediaId ? mediaById.get(clip.mediaId) : undefined;
                  const peaks: number[] = useMemoPlaceholder(asset?.waveformJson);

                  return (
                    <div
                      key={clip.id}
                      style={{ left, width }}
                      onMouseDown={(e) => startDragClip(e, clip)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectClip(clip.id);
                        onSelectTransition(null);
                      }}
                      className={`absolute top-1.5 bottom-1.5 rounded-md border overflow-hidden cursor-grab active:cursor-grabbing flex items-center px-2 ${clipColor(
                        clip.kind
                      )} ${isSelected ? "ring-2 ring-cyan-400 border-cyan-300 z-10" : ""}`}
                    >
                      {/* Waveform background for audio */}
                      {clip.kind === "audio" && peaks.length > 0 && (
                        <div className="absolute inset-0 flex items-center gap-[1px] px-1 opacity-45 pointer-events-none">
                          {peaks.slice(0, 48).map((pk, idx) => (
                            <div
                              key={idx}
                              style={{ height: `${Math.max(12, pk * 90)}%` }}
                              className="flex-1 bg-emerald-300 rounded-full"
                            />
                          ))}
                        </div>
                      )}

                      {/* Left trim handle */}
                      <div
                        onMouseDown={(e) => startTrimClip(e, clip, "left")}
                        className="absolute left-0 top-0 bottom-0 w-1.5 bg-white/20 hover:bg-cyan-400 cursor-ew-resize"
                      />

                      <span className="relative z-10 text-[11px] font-medium truncate text-zinc-100 pointer-events-none">
                        {clip.name} {clip.speed !== 1 ? `(${clip.speed}x)` : ""}
                      </span>

                      {/* Right trim handle */}
                      <div
                        onMouseDown={(e) => startTrimClip(e, clip, "right")}
                        className="absolute right-0 top-0 bottom-0 w-1.5 bg-white/20 hover:bg-cyan-400 cursor-ew-resize"
                      />
                    </div>
                  );
                })}

                {/* Transition badges on mainVideo */}
                {track.kind === "mainVideo" &&
                  track.transitions.map((tr: Transition) => {
                    const fromClip = track.clips.find((c) => c.id === tr.fromClipId);
                    if (!fromClip) return null;
                    const left = msToPx(fromClip.startMs + fromClip.durationMs) - 11;
                    const isSel = selectedTransitionId === tr.id;
                    return (
                      <button
                        key={tr.id}
                        style={{ left }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTransition(tr.id);
                          onSelectClip(null);
                        }}
                        className={`absolute top-1/2 -translate-y-1/2 w-5.5 h-5.5 rounded-full text-[10px] font-bold flex items-center justify-center z-20 cursor-pointer border ${
                          isSel
                            ? "bg-cyan-400 text-zinc-950 border-white"
                            : "bg-zinc-900 text-cyan-300 border-cyan-500/60"
                        }`}
                        title={`Transition : ${prettifyTransitionName(tr.kind)}`}
                      >
                        T
                      </button>
                    );
                  })}
              </div>
            ))}

            {/* Playhead */}
            <div
              style={{ left: msToPx(playheadMs) }}
              className="absolute top-0 bottom-0 w-px bg-cyan-400 pointer-events-none z-30"
            >
              <div className="w-3 h-3 -ml-1.5 bg-cyan-400 rotate-45 -mt-1 rounded-[2px]" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function useMemoPlaceholder(waveformJson?: string | null): number[] {
  if (!waveformJson) return [];
  try {
    const parsed = JSON.parse(waveformJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
