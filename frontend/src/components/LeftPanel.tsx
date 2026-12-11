import { useEffect, useMemo, useRef, useState } from "react";
import {
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Music,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wand2,
} from "lucide-react";
import { storageUrl } from "../api/client";
import {
  loadGlTransitions,
  prettifyTransitionName,
  type GlTransitionMeta,
} from "../engine/glTransitions";
import {
  defaultIsfParams,
  loadIsfLibrary,
  loadIsfSource,
  loadIsfVertexSource,
  type IsfShaderMeta,
} from "../isf/isfLibrary";
import type {
  Clip,
  IsfEffectSettings,
  MediaAsset,
  Transition,
  TransitionKind,
} from "../types/timeline";

type LeftTab = "media" | "text" | "effects" | "transitions";

interface LeftPanelProps {
  width?: number;
  media: MediaAsset[];
  uploading: boolean;
  selectedClip: Clip | null;
  adjacentMainPairs: { fromClip: Clip; toClip: Clip; transition?: Transition }[];
  onUploadFiles: (files: FileList | File[]) => void;
  onDeleteMedia: (mediaId: string) => void;
  onAddMediaToTimeline: (media: MediaAsset, asOverlay?: boolean) => void;
  onAddText: (content: string, preset?: "title" | "subtitle" | "pill") => void;
  onApplyEffectPreset: (preset: "none" | "grayscale" | "sepia" | "vignette" | "blur" | "warm") => void;
  onApplyTransition: (fromId: string, toId: string, kind: TransitionKind) => void;
  onRemoveTransition: (transitionId: string) => void;
  onApplyIsfEffect: (clipId: string, effect: IsfEffectSettings) => void;
  onRemoveIsfEffect: (clipId: string) => void;
}

const TRANSITIONS_PAGE_SIZE = 60;
const ISF_PAGE_SIZE = 48;

export function LeftPanel({
  width,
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
  onRemoveTransition,
  onApplyIsfEffect,
  onRemoveIsfEffect,
}: LeftPanelProps) {
  const [tab, setTab] = useState<LeftTab>("media");
  const [filter, setFilter] = useState<"all" | "video" | "image" | "audio">("all");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [glTransitions, setGlTransitions] = useState<GlTransitionMeta[] | null>(null);
  const [transitionQuery, setTransitionQuery] = useState("");
  const [transitionVisible, setTransitionVisible] = useState(TRANSITIONS_PAGE_SIZE);
  const [transitionError, setTransitionError] = useState(false);

  const [isfShaders, setIsfShaders] = useState<IsfShaderMeta[] | null>(null);
  const [isfQuery, setIsfQuery] = useState("");
  const [isfCategory, setIsfCategory] = useState("all");
  const [isfVisible, setIsfVisible] = useState(ISF_PAGE_SIZE);
  const [isfError, setIsfError] = useState(false);
  const [isfLoadingId, setIsfLoadingId] = useState<string | null>(null);

  // Charge la bibliothèque ISF seulement à l'ouverture de l'onglet Effets.
  useEffect(() => {
    if (tab !== "effects" || isfShaders !== null) return;
    let cancelled = false;
    loadIsfLibrary()
      .then((list) => {
        if (!cancelled) setIsfShaders(list);
      })
      .catch(() => {
        if (!cancelled) setIsfError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, isfShaders]);

  const isfCategories = useMemo(() => {
    if (!isfShaders) return [];
    const set = new Set<string>();
    for (const shader of isfShaders) {
      for (const category of shader.categories) set.add(category);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "fr"));
  }, [isfShaders]);

  const filteredIsf = useMemo(() => {
    if (!isfShaders) return [];
    const query = isfQuery.trim().toLowerCase();
    return isfShaders.filter((shader) => {
      if (isfCategory !== "all" && !shader.categories.includes(isfCategory)) {
        return false;
      }
      if (!query) return true;
      return (
        shader.name.toLowerCase().includes(query) ||
        shader.description.toLowerCase().includes(query) ||
        shader.categories.some((c) => c.toLowerCase().includes(query))
      );
    });
  }, [isfShaders, isfQuery, isfCategory]);

  const visibleIsf = filteredIsf.slice(0, isfVisible);

  const applyIsf = async (shader: IsfShaderMeta) => {
    if (!selectedClip) return;
    setIsfLoadingId(shader.name);
    try {
      const [source, vertexSource] = await Promise.all([
        loadIsfSource(shader),
        loadIsfVertexSource(shader),
      ]);
      onApplyIsfEffect(selectedClip.id, {
        name: shader.name,
        source,
        vertexSource,
        params: defaultIsfParams(shader),
      });
    } catch (err) {
      console.warn("[ISF] chargement impossible", err);
    } finally {
      setIsfLoadingId(null);
    }
  };

  // Charge la collection gl-transitions seulement à l'ouverture de l'onglet Transitions.
  useEffect(() => {
    if (tab !== "transitions" || glTransitions !== null) return;
    let cancelled = false;
    loadGlTransitions()
      .then((list) => {
        if (!cancelled) setGlTransitions(list);
      })
      .catch(() => {
        if (!cancelled) setTransitionError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, glTransitions]);

  const filteredTransitions = useMemo(() => {
    if (!glTransitions) return [];
    const query = transitionQuery.trim().toLowerCase();
    if (!query) return glTransitions;
    return glTransitions.filter(
      (t) =>
        t.name.toLowerCase().includes(query) ||
        (t.description ?? "").toLowerCase().includes(query) ||
        t.tags.some((tag) => tag.includes(query))
    );
  }, [glTransitions, transitionQuery]);

  const visibleTransitions = filteredTransitions.slice(0, transitionVisible);

  const [targetPairKey, setTargetPairKey] = useState<string | null>(null);
  const targetPair =
    adjacentMainPairs.find(
      (p) => `${p.fromClip.id}-${p.toClip.id}` === targetPairKey
    ) ??
    adjacentMainPairs[0] ??
    null;

  const filteredMedia = media.filter((m) => filter === "all" || m.mediaType === filter);

  const formatDuration = (ms: number) => {
    const s = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${rem.toString().padStart(2, "0")}`;
  };

  return (
    <aside
      className="w-80 shrink-0 bg-[#13131c] border-r border-zinc-800/80 flex flex-col min-h-0"
      style={width !== undefined ? { width } : undefined}
    >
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
          <div className="space-y-3">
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

            <div className="border-t border-zinc-800/80 pt-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold text-zinc-300">
                  Effets ISF <span className="text-zinc-500">(GLSL)</span>
                </p>
                {selectedClip?.effects.isf && (
                  <button
                    onClick={() => onRemoveIsfEffect(selectedClip.id)}
                    className="text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer"
                  >
                    Retirer « {selectedClip.effects.isf.name} »
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500" />
                <input
                  value={isfQuery}
                  onChange={(e) => {
                    setIsfQuery(e.target.value);
                    setIsfVisible(ISF_PAGE_SIZE);
                  }}
                  placeholder="Rechercher un effet (nom, catégorie...)"
                  className="w-full bg-[#0d0d12] border border-zinc-700 focus:border-cyan-500/60 rounded-lg pl-8 pr-3 py-2 text-[11px] text-zinc-200 outline-none"
                />
              </div>

              <select
                value={isfCategory}
                onChange={(e) => {
                  setIsfCategory(e.target.value);
                  setIsfVisible(ISF_PAGE_SIZE);
                }}
                className="w-full bg-[#0d0d12] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-200"
              >
                <option value="all">Toutes les catégories</option>
                {isfCategories.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>

              {isfError && (
                <p className="text-[11px] text-rose-400">
                  Impossible de charger la bibliothèque ISF.
                </p>
              )}

              {!isfShaders && !isfError && (
                <div className="flex items-center justify-center gap-2 p-3 text-[11px] text-zinc-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Chargement des effets ISF...
                </div>
              )}

              {isfShaders && (
                <>
                  <p className="text-[10px] text-zinc-500">
                    {filteredIsf.length} effet(s) · clique pour appliquer
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {visibleIsf.map((shader) => {
                      const isApplied =
                        selectedClip?.effects.isf?.name === shader.name;
                      return (
                        <button
                          key={shader.name}
                          disabled={!selectedClip || isfLoadingId !== null}
                          onClick={() => applyIsf(shader)}
                          title={
                            shader.description ||
                            `${shader.name} — ${shader.credit || "ISF"}`
                          }
                          className={`px-2 py-1.5 rounded-lg border text-[11px] text-left cursor-pointer transition disabled:opacity-40 ${
                            isApplied
                              ? "bg-cyan-500/20 border-cyan-400 text-cyan-200"
                              : "bg-[#111119] border-zinc-800 hover:border-cyan-500/50 hover:bg-cyan-500/10 text-zinc-200"
                          }`}
                        >
                          <span className="block truncate">
                            {isfLoadingId === shader.name ? "Chargement..." : shader.name}
                          </span>
                          {!shader.exportable && (
                            <span className="block text-[9px] text-amber-400/80 truncate">
                              aperçu uniquement
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {filteredIsf.length > visibleIsf.length && (
                    <button
                      onClick={() => setIsfVisible((v) => v + ISF_PAGE_SIZE)}
                      className="w-full py-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
                    >
                      Afficher plus ({filteredIsf.length - visibleIsf.length})
                    </button>
                  )}
                  <p className="text-[10px] leading-relaxed text-zinc-600">
                    Shaders ISF de Vidvox (MIT), rendus en WebGL2. Les effets
                    compatibles sont appliqués à l'export via libplacebo (GPU) ;
                    les effets multi-passes ou à vertex shader restent en aperçu.
                  </p>
                </>
              )}
            </div>
          </div>
        )}

        {tab === "transitions" && (
          <div className="space-y-3">
            <p className="text-xs text-zinc-400">
              Transitions GPU issues de{" "}
              <span className="text-zinc-200">gl-transitions</span> (GLSL). Choisis
              la coupe à modifier, puis une transition.
            </p>

            {adjacentMainPairs.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#191924] border border-zinc-800 text-xs text-zinc-500 text-center">
                Place au moins 2 clips sur la piste principale pour ajouter une transition.
              </div>
            ) : (
              <>
                {/* Couples de clips adjacents */}
                <div className="space-y-1.5">
                  {adjacentMainPairs.map(({ fromClip, toClip, transition }, idx) => {
                    const key = `${fromClip.id}-${toClip.id}`;
                    const isTarget = targetPair?.fromClip.id === fromClip.id &&
                      targetPair?.toClip.id === toClip.id;
                    return (
                      <div
                        key={key}
                        onClick={() => setTargetPairKey(key)}
                        className={`p-2 rounded-lg border cursor-pointer transition ${
                          isTarget
                            ? "bg-cyan-500/10 border-cyan-500/60"
                            : "bg-[#111119] border-zinc-800 hover:border-zinc-600"
                        }`}
                      >
                        <p className="text-[11px] font-medium text-zinc-300 truncate">
                          #{idx + 1} : {fromClip.name} → {toClip.name}
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <span className="text-[10px] text-zinc-500 truncate">
                            {transition
                              ? `Transition : ${prettifyTransitionName(transition.kind)}`
                              : "Aucune transition"}
                          </span>
                          {transition && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveTransition(transition.id);
                              }}
                              className="shrink-0 text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer"
                              title="Retirer la transition"
                            >
                              Retirer
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Recherche dans la collection */}
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500" />
                  <input
                    value={transitionQuery}
                    onChange={(e) => {
                      setTransitionQuery(e.target.value);
                      setTransitionVisible(TRANSITIONS_PAGE_SIZE);
                    }}
                    placeholder="Rechercher une transition (nom, tag...)"
                    className="w-full bg-[#0d0d12] border border-zinc-700 focus:border-cyan-500/60 rounded-lg pl-8 pr-3 py-2 text-[11px] text-zinc-200 outline-none"
                  />
                </div>

                {transitionError && (
                  <p className="text-[11px] text-rose-400">
                    Impossible de charger la collection gl-transitions.
                  </p>
                )}

                {!glTransitions && !transitionError && (
                  <div className="flex items-center justify-center gap-2 p-4 text-[11px] text-zinc-500">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Chargement des transitions...
                  </div>
                )}

                {glTransitions && (
                  <>
                    <p className="text-[10px] text-zinc-500">
                      {filteredTransitions.length} transition(s)
                      {transitionQuery ? " trouvée(s)" : ""}
                      {" · clique pour appliquer"}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {visibleTransitions.map((t) => {
                        const isApplied =
                          targetPair?.transition?.kind === t.name ||
                          targetPair?.transition?.kind?.toLowerCase() ===
                            t.name.toLowerCase();
                        return (
                          <button
                            key={t.name}
                            onClick={() =>
                              targetPair &&
                              onApplyTransition(
                                targetPair.fromClip.id,
                                targetPair.toClip.id,
                                t.name
                              )
                            }
                            title={t.description ?? t.name}
                            className={`px-2 py-1.5 rounded-lg border text-[11px] text-left truncate cursor-pointer transition ${
                              isApplied
                                ? "bg-cyan-500/20 border-cyan-400 text-cyan-200"
                                : "bg-[#111119] border-zinc-800 hover:border-cyan-500/50 hover:bg-cyan-500/10 text-zinc-200"
                            }`}
                          >
                            {prettifyTransitionName(t.name)}
                          </button>
                        );
                      })}
                    </div>
                    {filteredTransitions.length > visibleTransitions.length && (
                      <button
                        onClick={() =>
                          setTransitionVisible((v) => v + TRANSITIONS_PAGE_SIZE)
                        }
                        className="w-full py-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-[11px] text-zinc-300 cursor-pointer"
                      >
                        Afficher plus (
                        {filteredTransitions.length - visibleTransitions.length})
                      </button>
                    )}
                  </>
                )}

                <p className="text-[10px] leading-relaxed text-zinc-600">
                  Aperçu exact via shaders GLSL. À l'export, FFmpeg applique
                  l'équivalent <span className="text-zinc-500">xfade</span> le plus
                  proche (fondu par défaut).
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
