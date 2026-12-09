import { useRef, useState } from "react";
import {
  Film,
  Image as ImageIcon,
  Layers,
  Music,
  Plus,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wand2,
} from "lucide-react";
import { storageUrl } from "../api/client";
import type {
  Clip,
  MediaAsset,
  TransitionKind,
} from "../types/timeline";

type LeftTab = "media" | "text" | "effects" | "transitions";

interface LeftPanelProps {
  media: MediaAsset[];
  uploading: boolean;
  selectedClip: Clip | null;
  adjacentMainPairs: { fromClip: Clip; toClip: Clip }[];
  onUploadFiles: (files: FileList | File[]) => void;
  onDeleteMedia: (mediaId: string) => void;
  onAddMediaToTimeline: (media: MediaAsset, asOverlay?: boolean) => void;
  onAddText: (content: string, preset?: "title" | "subtitle" | "pill") => void;
  onApplyEffectPreset: (preset: "none" | "grayscale" | "sepia" | "vignette" | "blur" | "warm") => void;
  onApplyTransition: (fromId: string, toId: string, kind: TransitionKind) => void;
}

const TRANSITION_OPTIONS: { kind: TransitionKind; label: string }[] = [
  { kind: "fade", label: "Fondu enchaîné" },
  { kind: "fadeblack", label: "Fondu au noir" },
  { kind: "slideleft", label: "Glissement gauche" },
  { kind: "slideright", label: "Glissement droite" },
  { kind: "slideup", label: "Glissement haut" },
  { kind: "wipeleft", label: "Balayage" },
  { kind: "zoomin", label: "Zoom avant" },
];

export function LeftPanel({
  media,
  uploading,
  selectedClip,
  adjacentMainPairs,
  onUploadFiles,
  onDeleteMedia,
  onAddMediaToTimeline,
  onAddText,
  onApplyEffectPreset,
  onApplyTransition,
}: LeftPanelProps) {
  const [tab, setTab] = useState<LeftTab>("media");
  const [filter, setFilter] = useState<"all" | "video" | "image" | "audio">("all");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredMedia = media.filter((m) => filter === "all" || m.mediaType === filter);

  const formatDuration = (ms: number) => {
    const s = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${rem.toString().padStart(2, "0")}`;
  };

  return (
    <aside className="w-80 shrink-0 bg-[#13131c] border-r border-zinc-800/80 flex flex-col min-h-0">
      {/* Vertical/Top Tabs */}
      <div className="grid grid-cols-4 border-b border-zinc-800/80 bg-[#101017]">
        {[
          { id: "media" as const, label: "Médias", Icon: Film },
          { id: "text" as const, label: "Textes", Icon: Type },
          { id: "effects" as const, label: "Effets", Icon: Sparkles },
          { id: "transitions" as const, label: "Trans.", Icon: Wand2 },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`py-2.5 px-1 flex flex-col items-center gap-1 text-[11px] font-medium transition border-b-2 cursor-pointer ${
              tab === id
                ? "border-cyan-400 text-cyan-300 bg-cyan-500/5"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {tab === "media" && (
          <>
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files.length > 0) {
                  onUploadFiles(e.dataTransfer.files);
                }
              }}
              onClick={() => fileInputRef.current?.click()}
              className="border border-dashed border-zinc-700 hover:border-cyan-500/70 rounded-xl p-4 text-center cursor-pointer transition bg-[#0f0f16]"
            >
              <Upload className="w-5 h-5 mx-auto mb-1.5 text-cyan-400" />
              <p className="text-xs font-medium text-zinc-200">
                {uploading ? "Importation en cours..." : "Importer vidéos, images, audios"}
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">Glisser-déposer ou cliquer</p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="video/*,image/*,audio/*"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onUploadFiles(e.target.files);
                    e.target.value = "";
                  }
                }}
              />
            </div>

            {/* Filter pills */}
            <div className="flex gap-1.5">
              {(
                [
                  ["all", "Tout"],
                  ["video", "Vidéos"],
                  ["image", "Images"],
                  ["audio", "Audios"],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  onClick={() => setFilter(k)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                    filter === k
                      ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                      : "bg-zinc-800/70 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {/* Media Grid */}
            {filteredMedia.length === 0 ? (
              <p className="text-xs text-zinc-500 text-center py-8">
                Aucun média dans cette catégorie.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {filteredMedia.map((m) => (
                  <div
                    key={m.id}
                    className="group bg-[#191924] border border-zinc-800 rounded-lg overflow-hidden flex flex-col"
                  >
                    <div className="relative aspect-video bg-zinc-900 flex items-center justify-center overflow-hidden">
                      {m.thumbnailPath ? (
                        <img
                          src={storageUrl(m.thumbnailPath)}
                          alt={m.name}
                          className="w-full h-full object-cover"
                        />
                      ) : m.mediaType === "audio" ? (
                        <Music className="w-7 h-7 text-emerald-400" />
                      ) : (
                        <ImageIcon className="w-7 h-7 text-zinc-600" />
                      )}

                      <span className="absolute bottom-1 right-1 text-[10px] px-1.5 py-0.5 rounded bg-black/75 text-zinc-200">
                        {formatDuration(m.durationMs)}
                      </span>

                      {m.proxyStatus === "processing" && (
                        <span className="absolute top-1 left-1 text-[9px] px-1.5 py-0.5 rounded bg-amber-500/80 text-black font-semibold">
                          Proxy...
                        </span>
                      )}

                      <button
                        onClick={() => onDeleteMedia(m.id)}
                        className="opacity-0 group-hover:opacity-100 absolute top-1 right-1 p-1 rounded bg-black/70 text-zinc-300 hover:text-rose-400 transition cursor-pointer"
                        title="Supprimer du projet"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="p-2 flex flex-col gap-1.5">
                      <p className="text-[11px] font-medium truncate" title={m.name}>
                        {m.name}
                      </p>
                      <div className="flex gap-1">
                        <button
                          onClick={() => onAddMediaToTimeline(m, false)}
                          className="flex-1 py-1 px-1.5 rounded bg-cyan-500/15 hover:bg-cyan-500/30 text-cyan-300 text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                          title="Ajouter à la timeline"
                        >
                          <Plus className="w-3 h-3" />
                          Ajouter
                        </button>
                        {m.mediaType !== "audio" && (
                          <button
                            onClick={() => onAddMediaToTimeline(m, true)}
                            className="py-1 px-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px] cursor-pointer"
                            title="Ajouter en superposition (Overlay)"
                          >
                            <Layers className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === "text" && (
          <div className="space-y-2.5">
            <p className="text-xs text-zinc-400">
              Ajoute un calque texte à la position du curseur :
            </p>
            {[
              {
                label: "Titre Principal",
                sample: "VOTRE TITRE ICI",
                preset: "title" as const,
                style: "text-base font-bold text-white",
              },
              {
                label: "Sous-titre / Légende",
                sample: "Sous-titre explicatif",
                preset: "subtitle" as const,
                style: "text-xs font-medium text-zinc-200 bg-black/70 px-2 py-1 rounded",
              },
              {
                label: "Badge Dynamique",
                sample: "NOUVEAU",
                preset: "pill" as const,
                style: "text-xs font-bold text-zinc-950 bg-cyan-400 px-3 py-1 rounded-full",
              },
            ].map((item) => (
              <button
                key={item.preset}
                onClick={() => onAddText(item.sample, item.preset)}
                className="w-full p-3.5 rounded-xl bg-[#191924] hover:bg-[#20202f] border border-zinc-800 hover:border-cyan-500/50 text-left transition cursor-pointer flex items-center justify-between"
              >
                <div>
                  <p className="text-[11px] text-zinc-400 mb-1.5">{item.label}</p>
                  <span className={item.style}>{item.sample}</span>
                </div>
                <Plus className="w-4 h-4 text-cyan-400 shrink-0" />
              </button>
            ))}
          </div>
        )}

        {tab === "effects" && (
          <div className="space-y-2.5">
            <p className="text-xs text-zinc-400">
              {selectedClip
                ? `Appliquer à « ${selectedClip.name} » :`
                : "Sélectionne d'abord un clip sur la timeline pour lui appliquer un effet."}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: "none" as const, label: "Original" },
                { id: "grayscale" as const, label: "Noir & Blanc" },
                { id: "sepia" as const, label: "Sépia Vintage" },
                { id: "vignette" as const, label: "Vignette" },
                { id: "blur" as const, label: "Flou artistique" },
                { id: "warm" as const, label: "Contraste chaud" },
              ].map((fx) => (
                <button
                  key={fx.id}
                  disabled={!selectedClip}
                  onClick={() => onApplyEffectPreset(fx.id)}
                  className="p-3 rounded-xl bg-[#191924] hover:bg-[#222233] border border-zinc-800 hover:border-cyan-500/50 text-xs font-medium text-zinc-200 disabled:opacity-40 cursor-pointer transition"
                >
                  {fx.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === "transitions" && (
          <div className="space-y-3">
            <p className="text-xs text-zinc-400">
              Les transitions s'appliquent entre deux clips adjacents de la piste principale.
            </p>
            {adjacentMainPairs.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#191924] border border-zinc-800 text-xs text-zinc-500 text-center">
                Place au moins 2 clips sur la piste principale pour ajouter une transition.
              </div>
            ) : (
              adjacentMainPairs.map(({ fromClip, toClip }, idx) => (
                <div
                  key={`${fromClip.id}-${toClip.id}`}
                  className="p-3 rounded-xl bg-[#191924] border border-zinc-800 space-y-2"
                >
                  <p className="text-[11px] font-medium text-zinc-300 truncate">
                    #{idx + 1} : {fromClip.name} → {toClip.name}
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {TRANSITION_OPTIONS.map((t) => (
                      <button
                        key={t.kind}
                        onClick={() => onApplyTransition(fromClip.id, toClip.id, t.kind)}
                        className="px-2 py-1.5 rounded-lg bg-[#111119] hover:bg-cyan-500/20 border border-zinc-800 hover:border-cyan-500/50 text-[11px] text-zinc-200 cursor-pointer transition"
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
