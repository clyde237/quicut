import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Download, Film, Loader2 } from "lucide-react";
import { api, connectWs } from "../api/client";
import {
  addClipToTrack,
  addTrack,
  changeClipSpeed,
  computeDurationMs,
  createClipFromMedia,
  createTextClip,
  deleteClip,
  detachAudioFromClip,
  duplicateClip,
  removeTransition,
  setTransitionBetween,
  splitClipAtTime,
  updateClip,
} from "../store/timelineHelpers";
import type {
  AspectRatio,
  Clip,
  ExportJob,
  MediaAsset,
  ProjectRecord,
  TimelineProject,
  TrackKind,
  Transition,
} from "../types/timeline";
import { AssistantChat } from "./AssistantChat";
import { ExportModal } from "./ExportModal";
import { InspectorPanel } from "./InspectorPanel";
import { LeftPanel } from "./LeftPanel";
import { PreviewPlayer } from "./PreviewPlayer";
import { ResizeHandle } from "./ResizeHandle";
import { Timeline } from "./Timeline";

interface EditorLayoutProps {
  project: ProjectRecord;
  onBack: () => void;
}

const DEFAULT_LEFT_WIDTH = 320;
const DEFAULT_RIGHT_WIDTH = 320;
const DEFAULT_TIMELINE_HEIGHT = 288;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const defaultLeftWidth = () =>
  clamp(Math.round(window.innerWidth * 0.24), 240, DEFAULT_LEFT_WIDTH);
const defaultRightWidth = () =>
  clamp(Math.round(window.innerWidth * 0.24), 240, DEFAULT_RIGHT_WIDTH);
const defaultTimelineHeight = () =>
  clamp(Math.round(window.innerHeight * 0.34), 180, DEFAULT_TIMELINE_HEIGHT);

export function EditorLayout({ project, onBack }: EditorLayoutProps) {
  const initialTimeline = useMemo<TimelineProject>(() => {
    try {
      return JSON.parse(project.timeline_json) as TimelineProject;
    } catch {
      return {
        version: 1,
        defaultRatio: project.default_ratio || "16:9",
        fps: project.fps || 30,
        backgroundColor: "#000000",
        tracks: [],
      };
    }
  }, [project]);

  const [{ timeline, history, redoStack }, setEditor] = useState({
    timeline: initialTimeline, history: [] as TimelineProject[], redoStack: [] as TimelineProject[],
  });
  const [previewRatio, setPreviewRatio] = useState<AspectRatio>(
    project.default_ratio || "16:9"
  );
  const [media, setMedia] = useState<MediaAsset[]>([]);
  const [exports, setExports] = useState<ExportJob[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");
  const [playheadMs, setPlayheadMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedTransitionId, setSelectedTransitionId] = useState<string | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);

  // Tailles redimensionnables du studio (glisser les séparateurs, double-clic pour réinitialiser)
  const [leftWidth, setLeftWidth] = useState(defaultLeftWidth);
  const [rightWidth, setRightWidth] = useState(defaultRightWidth);
  const [timelineHeight, setTimelineHeight] = useState(defaultTimelineHeight);

  const durationMs = useMemo(() => computeDurationMs(timeline), [timeline]);
  const isFirstRender = useRef(true);

  // Load media & exports on mount
  useEffect(() => {
    api.listMedia(project.id).then(setMedia).catch(() => {});
    api.listExports(project.id).then(setExports).catch(() => {});

    const ws = connectWs((event) => {
      if (event.type === "media_proxy_ready" && event.projectId === project.id) {
        setMedia((prev) =>
          prev.map((m) =>
            m.id === event.mediaId
              ? {
                  ...m,
                  proxyStatus: event.proxyStatus,
                  proxyPath: event.proxyPath ?? m.proxyPath,
                  thumbnailPath: event.thumbnailPath ?? m.thumbnailPath,
                  waveformJson: event.waveformJson ?? m.waveformJson,
                }
              : m
          )
        );
      } else if (event.type === "export_progress" && event.projectId === project.id) {
        setExports((prev) => {
          const exists = prev.some((j) => j.id === event.jobId);
          if (!exists) return prev;
          return prev.map((j) =>
            j.id === event.jobId
              ? {
                  ...j,
                  status: event.status,
                  progress: event.progress,
                  outputPath: event.outputPath ?? j.outputPath,
                  errorMessage: event.errorMessage ?? j.errorMessage,
                }
              : j
          );
        });
      }
    });

    return () => ws.close();
  }, [project.id]);

  // Debounced autosave
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setSaveState("saving");
    const timer = setTimeout(() => {
      api
        .updateProject(project.id, { timeline })
        .then(() => setSaveState("saved"))
        .catch(() => setSaveState("saved"));
    }, 700);
    return () => clearTimeout(timer);
  }, [timeline, project.id]);

  // Playback animation loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = now - lastTs;
      lastTs = now;
      setPlayheadMs((prev) => {
        const next = prev + dt;
        if (next >= durationMs) {
          setIsPlaying(false);
          return 0;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, durationMs]);

  // A batch is a single history entry, even when React replays a state update.
  const commitTimeline = useCallback(
    (update: (prev: TimelineProject) => TimelineProject, recordHistory = true) => {
      setEditor((prev) => {
        const next = update(prev.timeline);
        if (next === prev.timeline) return prev;
        return {
          timeline: next,
          history: recordHistory ? [...prev.history.slice(-39), prev.timeline] : prev.history,
          redoStack: [],
        };
      });
    }, []
  );

  const handleUndo = useCallback(() => {
    setEditor((prev) => prev.history.length ? {
      timeline: prev.history[prev.history.length - 1],
      history: prev.history.slice(0, -1),
      redoStack: [...prev.redoStack, prev.timeline],
    } : prev);
  }, []);

  const handleRedo = useCallback(() => {
    setEditor((prev) => prev.redoStack.length ? {
      timeline: prev.redoStack[prev.redoStack.length - 1],
      history: [...prev.history, prev.timeline],
      redoStack: prev.redoStack.slice(0, -1),
    } : prev);
  }, []);

  const selectedClip = useMemo<Clip | null>(() => {
    if (!selectedClipId) return null;
    for (const t of timeline.tracks) {
      const c = t.clips.find((cl) => cl.id === selectedClipId);
      if (c) return c;
    }
    return null;
  }, [timeline, selectedClipId]);

  const selectedTransition = useMemo<Transition | null>(() => {
    if (!selectedTransitionId) return null;
    for (const t of timeline.tracks) {
      const tr = t.transitions.find((x) => x.id === selectedTransitionId);
      if (tr) return tr;
    }
    return null;
  }, [timeline, selectedTransitionId]);

  const adjacentMainPairs = useMemo(() => {
    const main = timeline.tracks.find((t) => t.kind === "mainVideo");
    if (!main || main.clips.length < 2) return [];
    const sorted = [...main.clips].sort((a, b) => a.startMs - b.startMs);
    const pairs: { fromClip: Clip; toClip: Clip; transition?: Transition }[] = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const fromClip = sorted[i];
      const toClip = sorted[i + 1];
      const transition = main.transitions.find(
        (tr) => tr.fromClipId === fromClip.id && tr.toClipId === toClip.id
      );
      pairs.push({ fromClip, toClip, transition });
    }
    return pairs;
  }, [timeline]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.code === "Space") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if (e.key.toLowerCase() === "s" && selectedClipId) {
        e.preventDefault();
        commitTimeline((t) => splitClipAtTime(t, selectedClipId, playheadMs));
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedClipId) {
        e.preventDefault();
        commitTimeline((t) => deleteClip(t, selectedClipId, true));
        setSelectedClipId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedClipId, playheadMs, handleUndo, handleRedo, commitTimeline]);

  const handleUploadFiles = async (files: FileList | File[]) => {
    try {
      setUploading(true);
      const added = await api.uploadMedia(project.id, files);
      setMedia((prev) => [...added, ...prev]);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Erreur d'import");
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteMedia = async (mediaId: string) => {
    await api.deleteMedia(mediaId);
    setMedia((prev) => prev.filter((m) => m.id !== mediaId));
  };

  const handleAddMediaToTimeline = (asset: MediaAsset, asOverlay = false) => {
    const targetTrack: TrackKind =
      asset.mediaType === "audio"
        ? "audio"
        : asOverlay
        ? "overlay"
        : "mainVideo";
    const clip = createClipFromMedia(asset, targetTrack === "mainVideo" ? 0 : playheadMs);
    commitTimeline((t) => addClipToTrack(t, targetTrack, clip));
    setSelectedClipId(clip.id);
  };

  const handleAddText = (content: string, preset?: "title" | "subtitle" | "pill") => {
    const clip = createTextClip(content, playheadMs);
    if (preset === "title" && clip.text) {
      clip.text.fontSizePct = 0.08;
      clip.text.backgroundColor = null;
      clip.transform.y = 0.5;
    } else if (preset === "pill" && clip.text) {
      clip.text.color = "#09090b";
      clip.text.backgroundColor = "#22d3ee";
      clip.transform.y = 0.2;
    }
    commitTimeline((t) => addClipToTrack(t, "text", clip));
    setSelectedClipId(clip.id);
  };

  const handleApplyEffectPreset = (
    preset: "none" | "grayscale" | "sepia" | "vignette" | "blur" | "warm"
  ) => {
    if (!selectedClipId) return;
    commitTimeline((t) =>
      updateClip(t, selectedClipId, (c) => {
        if (preset === "none") {
          return {
            ...c,
            effects: {
              ...c.effects,
              brightness: 0,
              contrast: 1,
              saturation: 1,
              blur: 0,
              filterPreset: "none",
            },
          };
        }
        if (preset === "blur") {
          return { ...c, effects: { ...c.effects, blur: 6 } };
        }
        if (preset === "warm") {
          return {
            ...c,
            effects: { ...c.effects, contrast: 1.15, saturation: 1.25, brightness: 0.05 },
          };
        }
        return { ...c, effects: { ...c.effects, filterPreset: preset } };
      })
    );
  };

  const handleMoveClip = (clipId: string, newStartMs: number) => {
    commitTimeline(
      (t) => updateClip(t, clipId, (c) => ({ ...c, startMs: newStartMs })),
      false
    );
  };

  const handleTrimClip = (clipId: string, edge: "left" | "right", newMs: number) => {
    commitTimeline(
      (t) =>
        updateClip(t, clipId, (c) => {
          if (edge === "left") {
            const endMs = c.startMs + c.durationMs;
            const clampedStart = Math.min(newMs, endMs - 200);
            const delta = clampedStart - c.startMs;
            return {
              ...c,
              startMs: clampedStart,
              durationMs: Math.max(200, endMs - clampedStart),
              sourceStartMs: Math.max(0, c.sourceStartMs + Math.round(delta * c.speed)),
            };
          } else {
            const newDur = Math.max(200, newMs - c.startMs);
            return {
              ...c,
              durationMs: newDur,
              sourceEndMs: c.sourceStartMs + Math.round(newDur * c.speed),
            };
          }
        }),
      false
    );
  };

  return (
    <div className="h-screen w-screen bg-[#0d0d12] text-zinc-100 flex flex-col overflow-hidden">
      {/* Top Studio Header */}
      <header className="h-12 shrink-0 bg-[#12121a] border-b border-zinc-800/80 px-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
            title="Retour aux projets"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-cyan-400" />
            <span className="font-semibold text-sm">{project.name}</span>
          </div>
          <span className="text-[11px] text-zinc-500 flex items-center gap-1 ml-2">
            {saveState === "saving" ? (
              <>
                <Loader2 className="w-3 h-3 animate-spin" /> Sauvegarde...
              </>
            ) : (
              <>
                <Check className="w-3 h-3 text-emerald-400" /> Enregistré
              </>
            )}
          </span>
        </div>

        <button
          onClick={async () => {
            await api.updateProject(project.id, { timeline });
            setShowExportModal(true);
          }}
          className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-lg shadow-cyan-500/20"
        >
          <Download className="w-3.5 h-3.5" />
          Exporter (Multi-format)
        </button>
      </header>

      {/* Main 3 Upper Zones */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <LeftPanel
          width={leftWidth}
          media={media}
          uploading={uploading}
          selectedClip={selectedClip}
          adjacentMainPairs={adjacentMainPairs}
          onUploadFiles={handleUploadFiles}
          onDeleteMedia={handleDeleteMedia}
          onAddMediaToTimeline={handleAddMediaToTimeline}
          onAddText={handleAddText}
          onApplyEffectPreset={handleApplyEffectPreset}
          onApplyTransition={(fromId, toId, kind) =>
            commitTimeline((t) => setTransitionBetween(t, fromId, toId, kind, 600))
          }
          onRemoveTransition={(transitionId) => {
            commitTimeline((t) => removeTransition(t, transitionId));
            setSelectedTransitionId(null);
          }}
          onApplyIsfEffect={(clipId, effect) =>
            commitTimeline((t) =>
              updateClip(t, clipId, (c) => ({
                ...c,
                effects: { ...c.effects, isf: effect },
              }))
            )
          }
          onRemoveIsfEffect={(clipId) =>
            commitTimeline((t) =>
              updateClip(t, clipId, (c) => ({
                ...c,
                effects: { ...c.effects, isf: null },
              }))
            )
          }
        />

        <ResizeHandle
          axis="x"
          title="Glisser pour redimensionner le panneau médias (double-clic : réinitialiser)"
          onDelta={(delta) =>
            setLeftWidth((w) =>
              clamp(w + delta, 220, Math.min(520, Math.round(window.innerWidth * 0.4)))
            )
          }
          onReset={() => setLeftWidth(defaultLeftWidth())}
        />

        <PreviewPlayer
          timeline={timeline}
          media={media}
          previewRatio={previewRatio}
          onChangePreviewRatio={setPreviewRatio}
          playheadMs={playheadMs}
          durationMs={durationMs}
          isPlaying={isPlaying}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onSeek={(ms) => setPlayheadMs(Math.max(0, Math.min(durationMs, ms)))}
        />

        <ResizeHandle
          axis="x"
          title="Glisser pour redimensionner l'inspecteur (double-clic : réinitialiser)"
          onDelta={(delta) =>
            setRightWidth((w) =>
              clamp(w - delta, 240, Math.min(520, Math.round(window.innerWidth * 0.4)))
            )
          }
          onReset={() => setRightWidth(defaultRightWidth())}
        />

        <InspectorPanel
          width={rightWidth}
          selectedClip={selectedClip}
          selectedTransition={selectedTransition}
          onUpdateClip={(id, updater) => commitTimeline((t) => updateClip(t, id, updater))}
          onChangeSpeed={(id, spd) => commitTimeline((t) => changeClipSpeed(t, id, spd))}
          onDetachAudio={(id) => commitTimeline((t) => detachAudioFromClip(t, id))}
          onUpdateTransition={(trId, kind, dur) =>
            commitTimeline((t) => ({
              ...t,
              tracks: t.tracks.map((trk) => ({
                ...trk,
                transitions: trk.transitions.map((tr) =>
                  tr.id === trId ? { ...tr, kind, durationMs: dur } : tr
                ),
              })),
            }))
          }
          onDeleteTransition={(trId) => {
            commitTimeline((t) => removeTransition(t, trId));
            setSelectedTransitionId(null);
          }}
        />
      </div>

      {/* Séparateur redimensionnable entre la prévisualisation et la timeline */}
      <ResizeHandle
        axis="y"
        title="Glisser pour redimensionner la timeline (double-clic : réinitialiser)"
        onDelta={(delta) =>
          setTimelineHeight((h) =>
            clamp(h - delta, 150, Math.max(240, window.innerHeight - 220))
          )
        }
        onReset={() => setTimelineHeight(defaultTimelineHeight())}
      />

      {/* Bottom Zone: Timeline */}
      <Timeline
        height={timelineHeight}
        timeline={timeline}
        media={media}
        playheadMs={playheadMs}
        durationMs={durationMs}
        selectedClipId={selectedClipId}
        selectedTransitionId={selectedTransitionId}
        canUndo={history.length > 0}
        canRedo={redoStack.length > 0}
        onSeek={(ms) => setPlayheadMs(ms)}
        onSelectClip={setSelectedClipId}
        onSelectTransition={setSelectedTransitionId}
        onSplit={() => {
          if (selectedClipId) {
            commitTimeline((t) => splitClipAtTime(t, selectedClipId, playheadMs));
          }
        }}
        onDelete={() => {
          if (selectedClipId) {
            commitTimeline((t) => deleteClip(t, selectedClipId, true));
            setSelectedClipId(null);
          }
        }}
        onDuplicate={() => {
          if (selectedClipId) {
            commitTimeline((t) => duplicateClip(t, selectedClipId));
          }
        }}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onAddTrack={(kind) => commitTimeline((t) => addTrack(t, kind))}
        onToggleTrackMute={(trackId) =>
          commitTimeline((t) => ({
            ...t,
            tracks: t.tracks.map((trk) =>
              trk.id === trackId ? { ...trk, muted: !trk.muted } : trk
            ),
          }))
        }
        onMoveClip={handleMoveClip}
        onTrimClip={handleTrimClip}
      />

      <AssistantChat
        key={project.id}
        projectName={project.name}
        timeline={timeline}
        media={media}
        playheadMs={playheadMs}
        onApply={({ timeline: next, first, selected }) => {
          commitTimeline(() => next);
          setIsPlaying(false);
          setSelectedTransitionId(null);
          setSelectedClipId(selected);
          setPlayheadMs(first);
        }}
        onUndo={handleUndo}
      />

      {showExportModal && (
        <ExportModal
          projectId={project.id}
          projectName={project.name}
          jobs={exports}
          onClose={() => setShowExportModal(false)}
          onJobsCreated={(newJobs) => setExports((prev) => [...newJobs, ...prev])}
        />
      )}
    </div>
  );
}
