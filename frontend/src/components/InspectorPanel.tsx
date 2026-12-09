import { Sliders, Trash2 } from "lucide-react";
import type {
  Clip,
  FramingMode,
  Transition,
  TransitionKind,
} from "../types/timeline";

interface InspectorPanelProps {
  selectedClip: Clip | null;
  selectedTransition: Transition | null;
  onUpdateClip: (clipId: string, updater: (c: Clip) => Clip) => void;
  onChangeSpeed: (clipId: string, speed: number) => void;
  onDetachAudio: (clipId: string) => void;
  onUpdateTransition: (transitionId: string, kind: TransitionKind, durationMs: number) => void;
  onDeleteTransition: (transitionId: string) => void;
}

export function InspectorPanel({
  selectedClip,
  selectedTransition,
  onUpdateClip,
  onChangeSpeed,
  onDetachAudio,
  onUpdateTransition,
  onDeleteTransition,
}: InspectorPanelProps) {
  if (selectedTransition) {
    return (
      <aside className="w-80 shrink-0 bg-[#13131c] border-l border-zinc-800/80 p-4 overflow-y-auto space-y-4">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
          <h3 className="text-sm font-semibold">Transition</h3>
          <button
            onClick={() => onDeleteTransition(selectedTransition.id)}
            className="p-1.5 rounded-lg hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
            title="Supprimer la transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        <div>
          <label className="block text-xs text-zinc-400 mb-1.5">Style</label>
          <select
            value={selectedTransition.kind}
            onChange={(e) =>
              onUpdateTransition(
                selectedTransition.id,
                e.target.value as TransitionKind,
                selectedTransition.durationMs
              )
            }
            className="w-full bg-[#0d0d12] border border-zinc-700 rounded-lg px-3 py-2 text-xs"
          >
            <option value="fade">Fondu enchaîné</option>
            <option value="fadeblack">Fondu au noir</option>
            <option value="slideleft">Glissement gauche</option>
            <option value="slideright">Glissement droite</option>
            <option value="slideup">Glissement haut</option>
            <option value="wipeleft">Balayage</option>
            <option value="zoomin">Zoom avant</option>
          </select>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-zinc-400">Durée</span>
            <span>{(selectedTransition.durationMs / 1000).toFixed(1)}s</span>
          </div>
          <input
            type="range"
            min={200}
            max={2000}
            step={100}
            value={selectedTransition.durationMs}
            onChange={(e) =>
              onUpdateTransition(
                selectedTransition.id,
                selectedTransition.kind,
                Number(e.target.value)
              )
            }
            className="w-full accent-cyan-400"
          />
        </div>
      </aside>
    );
  }

  if (!selectedClip) {
    return (
      <aside className="w-80 shrink-0 bg-[#13131c] border-l border-zinc-800/80 p-6 flex flex-col items-center justify-center text-center text-zinc-500">
        <Sliders className="w-8 h-8 mb-2 opacity-40" />
        <p className="text-xs">
          Sélectionne un clip ou un texte sur la timeline pour modifier ses options.
        </p>
      </aside>
    );
  }

  const patch = (updater: (c: Clip) => Clip) => onUpdateClip(selectedClip.id, updater);

  return (
    <aside className="w-80 shrink-0 bg-[#13131c] border-l border-zinc-800/80 p-4 overflow-y-auto space-y-5">
      <div className="border-b border-zinc-800 pb-3">
        <p className="text-[11px] uppercase tracking-wider text-cyan-400 font-semibold">
          {selectedClip.kind}
        </p>
        <h3 className="text-sm font-semibold truncate">{selectedClip.name}</h3>
      </div>

      {/* Framing (Multi-format behavior) */}
      {(selectedClip.kind === "video" || selectedClip.kind === "image") && (
        <div className="space-y-2.5">
          <h4 className="text-xs font-semibold text-zinc-300">Cadrage multi-format</h4>
          <select
            value={selectedClip.framing.mode}
            onChange={(e) =>
              patch((c) => ({
                ...c,
                framing: { ...c.framing, mode: e.target.value as FramingMode },
              }))
            }
            className="w-full bg-[#0d0d12] border border-zinc-700 rounded-lg px-2.5 py-2 text-xs"
          >
            <option value="cover">Remplir (Crop automatique)</option>
            <option value="contain_blur">Adapter (Fond flouté)</option>
            <option value="contain_black">Adapter (Bandes noires)</option>
          </select>

          {selectedClip.framing.mode === "cover" && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Focale X</span>
                  <span>{Math.round(selectedClip.framing.focalX * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={selectedClip.framing.focalX}
                  onChange={(e) =>
                    patch((c) => ({
                      ...c,
                      framing: { ...c.framing, focalX: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-cyan-400"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Focale Y</span>
                  <span>{Math.round(selectedClip.framing.focalY * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={selectedClip.framing.focalY}
                  onChange={(e) =>
                    patch((c) => ({
                      ...c,
                      framing: { ...c.framing, focalY: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Transform */}
      {selectedClip.kind !== "audio" && (
        <div className="space-y-2.5 border-t border-zinc-800/80 pt-4">
          <h4 className="text-xs font-semibold text-zinc-300">Position & Transformation</h4>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="flex justify-between text-[11px] text-zinc-400">
                <span>Pos X</span>
                <span>{Math.round(selectedClip.transform.x * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={selectedClip.transform.x}
                onChange={(e) =>
                  patch((c) => ({
                    ...c,
                    transform: { ...c.transform, x: Number(e.target.value) },
                  }))
                }
                className="w-full accent-cyan-400"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-zinc-400">
                <span>Pos Y</span>
                <span>{Math.round(selectedClip.transform.y * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={selectedClip.transform.y}
                onChange={(e) =>
                  patch((c) => ({
                    ...c,
                    transform: { ...c.transform, y: Number(e.target.value) },
                  }))
                }
                className="w-full accent-cyan-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="flex justify-between text-[11px] text-zinc-400">
                <span>Échelle</span>
                <span>{selectedClip.transform.scale.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={2.5}
                step={0.05}
                value={selectedClip.transform.scale}
                onChange={(e) =>
                  patch((c) => ({
                    ...c,
                    transform: { ...c.transform, scale: Number(e.target.value) },
                  }))
                }
                className="w-full accent-cyan-400"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-zinc-400">
                <span>Opacité</span>
                <span>{Math.round(selectedClip.transform.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={selectedClip.transform.opacity}
                onChange={(e) =>
                  patch((c) => ({
                    ...c,
                    transform: { ...c.transform, opacity: Number(e.target.value) },
                  }))
                }
                className="w-full accent-cyan-400"
              />
            </div>
          </div>
        </div>
      )}

      {/* Speed */}
      {(selectedClip.kind === "video" || selectedClip.kind === "audio") && (
        <div className="space-y-2 border-t border-zinc-800/80 pt-4">
          <div className="flex justify-between text-xs">
            <h4 className="font-semibold text-zinc-300">Vitesse</h4>
            <span className="text-cyan-400 font-mono">{selectedClip.speed.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            min={0.25}
            max={4}
            step={0.25}
            value={selectedClip.speed}
            onChange={(e) => onChangeSpeed(selectedClip.id, Number(e.target.value))}
            className="w-full accent-cyan-400"
          />
          <div className="flex gap-1.5">
            {[0.5, 1, 1.5, 2, 3].map((spd) => (
              <button
                key={spd}
                onClick={() => onChangeSpeed(selectedClip.id, spd)}
                className={`flex-1 py-1 rounded text-[11px] cursor-pointer ${
                  Math.abs(selectedClip.speed - spd) < 0.01
                    ? "bg-cyan-500 text-zinc-950 font-semibold"
                    : "bg-zinc-800 text-zinc-300"
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Audio */}
      {(selectedClip.kind === "video" || selectedClip.kind === "audio") && (
        <div className="space-y-2.5 border-t border-zinc-800/80 pt-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-zinc-300">Audio</h4>
            {selectedClip.kind === "video" && (
              <button
                onClick={() => onDetachAudio(selectedClip.id)}
                className="text-[11px] px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-cyan-300 cursor-pointer"
              >
                Détacher l'audio
              </button>
            )}
          </div>
          <div>
            <div className="flex justify-between text-[11px] text-zinc-400">
              <span>Volume</span>
              <span>{Math.round(selectedClip.audio.volume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={selectedClip.audio.volume}
              onChange={(e) =>
                patch((c) => ({
                  ...c,
                  audio: { ...c.audio, volume: Number(e.target.value) },
                }))
              }
              className="w-full accent-cyan-400"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={selectedClip.audio.muted}
              onChange={(e) =>
                patch((c) => ({
                  ...c,
                  audio: { ...c.audio, muted: e.target.checked },
                }))
              }
              className="accent-cyan-400"
            />
            Couper le son du clip (Mute)
          </label>
        </div>
      )}

      {/* Color & Visual Adjustments */}
      {(selectedClip.kind === "video" || selectedClip.kind === "image") && (
        <div className="space-y-2.5 border-t border-zinc-800/80 pt-4">
          <h4 className="text-xs font-semibold text-zinc-300">Couleur & Effets</h4>
          {[
            { key: "brightness" as const, label: "Luminosité", min: -0.5, max: 0.5, step: 0.05 },
            { key: "contrast" as const, label: "Contraste", min: 0.5, max: 1.8, step: 0.05 },
            { key: "saturation" as const, label: "Saturation", min: 0, max: 2, step: 0.05 },
            { key: "blur" as const, label: "Flou", min: 0, max: 15, step: 0.5 },
          ].map((ctrl) => (
            <div key={ctrl.key}>
              <div className="flex justify-between text-[11px] text-zinc-400">
                <span>{ctrl.label}</span>
                <span>{selectedClip.effects[ctrl.key].toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={ctrl.min}
                max={ctrl.max}
                step={ctrl.step}
                value={selectedClip.effects[ctrl.key]}
                onChange={(e) =>
                  patch((c) => ({
                    ...c,
                    effects: { ...c.effects, [ctrl.key]: Number(e.target.value) },
                  }))
                }
                className="w-full accent-cyan-400"
              />
            </div>
          ))}

          {selectedClip.kind === "image" && (
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Animation Ken Burns</label>
              <select
                value={selectedClip.effects.kenBurns}
                onChange={(e) =>
                  patch((c) => ({
                    ...c,
                    effects: {
                      ...c.effects,
                      kenBurns: e.target.value as "none" | "zoom_in" | "zoom_out",
                    },
                  }))
                }
                className="w-full bg-[#0d0d12] border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs"
              >
                <option value="none">Aucune</option>
                <option value="zoom_in">Zoom avant lent</option>
                <option value="zoom_out">Zoom arrière lent</option>
              </select>
            </div>
          )}
        </div>
      )}

      {/* Text Options */}
      {selectedClip.kind === "text" && selectedClip.text && (
        <div className="space-y-2.5 border-t border-zinc-800/80 pt-4">
          <h4 className="text-xs font-semibold text-zinc-300">Contenu & Style du texte</h4>
          <textarea
            rows={2}
            value={selectedClip.text.content}
            onChange={(e) =>
              patch((c) => ({
                ...c,
                name: e.target.value.slice(0, 24) || "Texte",
                text: c.text ? { ...c.text, content: e.target.value } : undefined,
              }))
            }
            className="w-full bg-[#0d0d12] border border-zinc-700 rounded-lg px-2.5 py-2 text-xs"
          />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Couleur texte</label>
              <input
                type="color"
                value={selectedClip.text.color}
                onChange={(e) =>
                  patch((c) => ({
                    ...c,
                    text: c.text ? { ...c.text, color: e.target.value } : undefined,
                  }))
                }
                className="w-full h-8 rounded bg-transparent cursor-pointer"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Fond (Pill)</label>
              <input
                type="color"
                value={selectedClip.text.backgroundColor || "#000000"}
                onChange={(e) =>
                  patch((c) => ({
                    ...c,
                    text: c.text ? { ...c.text, backgroundColor: e.target.value } : undefined,
                  }))
                }
                className="w-full h-8 rounded bg-transparent cursor-pointer"
              />
            </div>
          </div>
          <div>
            <div className="flex justify-between text-[11px] text-zinc-400">
              <span>Taille (% hauteur)</span>
              <span>{Math.round(selectedClip.text.fontSizePct * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.025}
              max={0.14}
              step={0.005}
              value={selectedClip.text.fontSizePct}
              onChange={(e) =>
                patch((c) => ({
                  ...c,
                  text: c.text ? { ...c.text, fontSizePct: Number(e.target.value) } : undefined,
                }))
              }
              className="w-full accent-cyan-400"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Anim. entrée</label>
              <select
                value={selectedClip.text.animationIn}
                onChange={(e) =>
                  patch((c) => ({
                    ...c,
                    text: c.text
                      ? {
                          ...c.text,
                          animationIn: e.target.value as "none" | "fade" | "slide_up" | "pop",
                        }
                      : undefined,
                  }))
                }
                className="w-full bg-[#0d0d12] border border-zinc-700 rounded-lg px-2 py-1.5 text-xs"
              >
                <option value="none">Aucune</option>
                <option value="fade">Fondu</option>
                <option value="slide_up">Glisser haut</option>
                <option value="pop">Pop</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">Anim. sortie</label>
              <select
                value={selectedClip.text.animationOut}
                onChange={(e) =>
                  patch((c) => ({
                    ...c,
                    text: c.text
                      ? { ...c.text, animationOut: e.target.value as "none" | "fade" }
                      : undefined,
                  }))
                }
                className="w-full bg-[#0d0d12] border border-zinc-700 rounded-lg px-2 py-1.5 text-xs"
              >
                <option value="none">Aucune</option>
                <option value="fade">Fondu</option>
              </select>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
