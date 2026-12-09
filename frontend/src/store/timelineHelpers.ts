import {
  Clip,
  DEFAULT_AUDIO,
  DEFAULT_EFFECTS,
  DEFAULT_FRAMING,
  DEFAULT_TRANSFORM,
  MediaAsset,
  TimelineProject,
  TrackKind,
  Transition,
  TransitionKind,
} from "../types/timeline";

export function uid(prefix = "id"): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function computeDurationMs(timeline: TimelineProject): number {
  let maxEnd = 0;
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      maxEnd = Math.max(maxEnd, clip.startMs + clip.durationMs);
    }
  }
  return Math.max(maxEnd, 5000);
}

export function createClipFromMedia(
  media: MediaAsset,
  startMs: number
): Clip {
  const durationMs = Math.max(media.durationMs || 5000, 500);
  return {
    id: uid("clip"),
    kind: media.mediaType,
    name: media.name,
    mediaId: media.id,
    startMs,
    durationMs,
    sourceStartMs: 0,
    sourceEndMs: durationMs,
    speed: 1,
    transform: { ...DEFAULT_TRANSFORM },
    framing: { ...DEFAULT_FRAMING },
    effects: { ...DEFAULT_EFFECTS },
    audio: { ...DEFAULT_AUDIO },
  };
}

export function createTextClip(
  content: string,
  startMs: number,
  durationMs = 4000
): Clip {
  return {
    id: uid("txt"),
    kind: "text",
    name: content.slice(0, 24) || "Texte",
    startMs,
    durationMs,
    sourceStartMs: 0,
    sourceEndMs: durationMs,
    speed: 1,
    transform: { ...DEFAULT_TRANSFORM, y: 0.82 },
    framing: { ...DEFAULT_FRAMING },
    effects: { ...DEFAULT_EFFECTS },
    audio: { ...DEFAULT_AUDIO },
    text: {
      content,
      fontFamily: "Inter",
      fontSizePct: 0.055,
      fontWeight: "bold",
      color: "#FFFFFF",
      backgroundColor: "#000000",
      strokeColor: null,
      strokeWidth: 0,
      shadow: true,
      align: "center",
      animationIn: "fade",
      animationOut: "fade",
    },
  };
}

export function addClipToTrack(
  timeline: TimelineProject,
  trackKind: TrackKind,
  clip: Clip
): TimelineProject {
  const tracks = timeline.tracks.map((track) => {
    if (track.kind !== trackKind) return track;
    // Only add to the first matching track
    return track;
  });

  const idx = tracks.findIndex((t) => t.kind === trackKind);
  if (idx === -1) return timeline;

  const target = tracks[idx];
  let adjustedClip = { ...clip };
  if (trackKind === "mainVideo") {
    const endOfMain = target.clips.reduce(
      (max, c) => Math.max(max, c.startMs + c.durationMs),
      0
    );
    adjustedClip.startMs = endOfMain;
  }

  tracks[idx] = {
    ...target,
    clips: [...target.clips, adjustedClip].sort((a, b) => a.startMs - b.startMs),
  };
  return { ...timeline, tracks };
}

export function splitClipAtTime(
  timeline: TimelineProject,
  clipId: string,
  playheadMs: number
): TimelineProject {
  const tracks = timeline.tracks.map((track) => {
    const idx = track.clips.findIndex((c) => c.id === clipId);
    if (idx === -1) return track;

    const clip = track.clips[idx];
    const relMs = playheadMs - clip.startMs;
    if (relMs <= 150 || relMs >= clip.durationMs - 150) {
      return track;
    }

    const srcDelta = Math.round(relMs * clip.speed);
    const splitSourceMs = clip.sourceStartMs + srcDelta;

    const left: Clip = {
      ...clip,
      durationMs: relMs,
      sourceEndMs: splitSourceMs,
    };

    const right: Clip = {
      ...clip,
      id: uid("clip"),
      startMs: playheadMs,
      durationMs: clip.durationMs - relMs,
      sourceStartMs: splitSourceMs,
    };

    const nextClips = [...track.clips];
    nextClips.splice(idx, 1, left, right);

    return { ...track, clips: nextClips };
  });

  return { ...timeline, tracks };
}

export function deleteClip(
  timeline: TimelineProject,
  clipId: string,
  ripple = true
): TimelineProject {
  const tracks = timeline.tracks.map((track) => {
    const target = track.clips.find((c) => c.id === clipId);
    if (!target) return track;

    let remaining = track.clips.filter((c) => c.id !== clipId);
    if (ripple && track.kind === "mainVideo") {
      remaining = remaining.map((c) =>
        c.startMs > target.startMs
          ? { ...c, startMs: Math.max(0, c.startMs - target.durationMs) }
          : c
      );
    }

    const transitions = track.transitions.filter(
      (t) => t.fromClipId !== clipId && t.toClipId !== clipId
    );

    return { ...track, clips: remaining, transitions };
  });

  return { ...timeline, tracks };
}

export function duplicateClip(
  timeline: TimelineProject,
  clipId: string
): TimelineProject {
  const tracks = timeline.tracks.map((track) => {
    const target = track.clips.find((c) => c.id === clipId);
    if (!target) return track;

    const copy: Clip = {
      ...JSON.parse(JSON.stringify(target)),
      id: uid("clip"),
      name: `${target.name} (copie)`,
      startMs: target.startMs + target.durationMs,
    };

    const nextClips = [...track.clips];
    if (track.kind === "mainVideo") {
      // Shift subsequent clips right to make room
      for (let i = 0; i < nextClips.length; i++) {
        if (nextClips[i].startMs >= copy.startMs) {
          nextClips[i] = {
            ...nextClips[i],
            startMs: nextClips[i].startMs + copy.durationMs,
          };
        }
      }
    }
    nextClips.push(copy);
    nextClips.sort((a, b) => a.startMs - b.startMs);

    return { ...track, clips: nextClips };
  });

  return { ...timeline, tracks };
}

export function detachAudioFromClip(
  timeline: TimelineProject,
  clipId: string
): TimelineProject {
  let sourceClip: Clip | null = null;

  const updatedTracks = timeline.tracks.map((track) => {
    const found = track.clips.find((c) => c.id === clipId);
    if (!found || found.kind !== "video") return track;
    sourceClip = found;
    return {
      ...track,
      clips: track.clips.map((c) =>
        c.id === clipId ? { ...c, audio: { ...c.audio, muted: true } } : c
      ),
    };
  });

  if (!sourceClip) return timeline;
  const sc: Clip = sourceClip;

  const audioClip: Clip = {
    id: uid("aud"),
    kind: "audio",
    name: `${sc.name} (Audio)`,
    mediaId: sc.mediaId,
    startMs: sc.startMs,
    durationMs: sc.durationMs,
    sourceStartMs: sc.sourceStartMs,
    sourceEndMs: sc.sourceEndMs,
    speed: sc.speed,
    transform: { ...DEFAULT_TRANSFORM },
    framing: { ...DEFAULT_FRAMING },
    effects: { ...DEFAULT_EFFECTS },
    audio: { ...sc.audio, muted: false },
  };

  const audioTrackIdx = updatedTracks.findIndex((t) => t.kind === "audio");
  if (audioTrackIdx === -1) return timeline;

  updatedTracks[audioTrackIdx] = {
    ...updatedTracks[audioTrackIdx],
    clips: [...updatedTracks[audioTrackIdx].clips, audioClip].sort(
      (a, b) => a.startMs - b.startMs
    ),
  };

  return { ...timeline, tracks: updatedTracks };
}

export function updateClip(
  timeline: TimelineProject,
  clipId: string,
  updater: (clip: Clip) => Clip
): TimelineProject {
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((c) => (c.id === clipId ? updater(c) : c)),
    })),
  };
}

export function changeClipSpeed(
  timeline: TimelineProject,
  clipId: string,
  newSpeed: number
): TimelineProject {
  const clamped = Math.min(4, Math.max(0.25, newSpeed));
  return updateClip(timeline, clipId, (clip) => {
    const sourceSpan = Math.max(200, clip.sourceEndMs - clip.sourceStartMs);
    const newDuration = Math.max(200, Math.round(sourceSpan / clamped));
    return {
      ...clip,
      speed: clamped,
      durationMs: newDuration,
    };
  });
}

export function setTransitionBetween(
  timeline: TimelineProject,
  fromClipId: string,
  toClipId: string,
  kind: TransitionKind,
  durationMs = 600
): TimelineProject {
  const tracks = timeline.tracks.map((track) => {
    if (track.kind !== "mainVideo") return track;
    const existing = track.transitions.find(
      (t) => t.fromClipId === fromClipId && t.toClipId === toClipId
    );
    let transitions: Transition[];
    if (existing) {
      transitions = track.transitions.map((t) =>
        t.id === existing.id ? { ...t, kind, durationMs } : t
      );
    } else {
      transitions = [
        ...track.transitions,
        { id: uid("tr"), fromClipId, toClipId, kind, durationMs },
      ];
    }
    return { ...track, transitions };
  });

  return { ...timeline, tracks };
}

export function removeTransition(
  timeline: TimelineProject,
  transitionId: string
): TimelineProject {
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => ({
      ...track,
      transitions: track.transitions.filter((t) => t.id !== transitionId),
    })),
  };
}

export function addTrack(
  timeline: TimelineProject,
  kind: TrackKind
): TimelineProject {
  const count = timeline.tracks.filter((t) => t.kind === kind).length + 1;
  const labels: Record<TrackKind, string> = {
    mainVideo: "Piste principale",
    overlay: `Superposition ${count}`,
    text: `Textes ${count}`,
    effect: `Effets ${count}`,
    audio: `Audio ${count}`,
  };
  return {
    ...timeline,
    tracks: [
      ...timeline.tracks,
      {
        id: uid("trk"),
        kind,
        name: labels[kind],
        muted: false,
        locked: false,
        clips: [],
        transitions: [],
      },
    ],
  };
}
