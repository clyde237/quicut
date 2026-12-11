import { useState } from "react";
import { CheckCircle2, Download, Loader2, X, XCircle } from "lucide-react";
import { api, storageUrl } from "../api/client";
import type { AspectRatio, ExportJob } from "../types/timeline";

interface ExportModalProps {
  projectId: string;
  projectName: string;
  jobs: ExportJob[];
  onClose: () => void;
  onJobsCreated: (newJobs: ExportJob[]) => void;
}

const ALL_RATIOS: { ratio: AspectRatio; label: string; desc: string }[] = [
  { ratio: "16:9", label: "16:9 Paysage", desc: "YouTube, Desktop" },
  { ratio: "9:16", label: "9:16 Vertical", desc: "TikTok, Reels, Shorts" },
  { ratio: "1:1", label: "1:1 Carré", desc: "Instagram, LinkedIn" },
  { ratio: "4:5", label: "4:5 Portrait", desc: "Feed Instagram" },
];

export function ExportModal({
  projectId,
  projectName,
  jobs,
  onClose,
  onJobsCreated,
}: ExportModalProps) {
  const [selectedRatios, setSelectedRatios] = useState<AspectRatio[]>(["9:16", "16:9"]);
  const [resolution, setResolution] = useState<"720p" | "1080p">("1080p");
  const [fps, setFps] = useState<30 | 60>(30);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleRatio = (ratio: AspectRatio) => {
    setSelectedRatios((prev) =>
      prev.includes(ratio) ? prev.filter((r) => r !== ratio) : [...prev, ratio]
    );
  };

  const handleStartExport = async () => {
    if (selectedRatios.length === 0) {
      setError("Sélectionne au moins un format d'export.");
      return;
    }
    try {
      setError(null);
      setSubmitting(true);
      const created = await api.createExports(projectId, selectedRatios, resolution, fps);
      onJobsCreated(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur lors du lancement de l'export");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#151520] border border-zinc-800 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold">Exporter « {projectName} »</h2>
            <p className="text-xs text-zinc-400">
              Export batch multi-format en MP4 (H.264 / AAC) via FFmpeg
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {/* Format selection */}
          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-2">
              Formats à exporter (sélection multiple possible)
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {ALL_RATIOS.map((item) => {
                const active = selectedRatios.includes(item.ratio);
                return (
                  <button
                    key={item.ratio}
                    type="button"
                    onClick={() => toggleRatio(item.ratio)}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      active
                        ? "bg-cyan-500/15 border-cyan-400 text-cyan-200"
                        : "bg-[#0e0e16] border-zinc-800 text-zinc-400 hover:border-zinc-600"
                    }`}
                  >
                    <div className="text-sm font-bold">{item.ratio}</div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">{item.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quality & FPS */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Résolution
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(["720p", "1080p"] as const).map((res) => (
                  <button
                    key={res}
                    type="button"
                    onClick={() => setResolution(res)}
                    className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                      resolution === res
                        ? "bg-cyan-500 text-zinc-950 border-cyan-400"
                        : "bg-[#0e0e16] border-zinc-800 text-zinc-300"
                    }`}
                  >
                    {res}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Images par seconde (FPS)
              </label>
              <div className="grid grid-cols-2 gap-2">
                {([30, 60] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFps(f)}
                    className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                      fps === f
                        ? "bg-cyan-500 text-zinc-950 border-cyan-400"
                        : "bg-[#0e0e16] border-zinc-800 text-zinc-300"
                    }`}
                  >
                    {f} fps
                  </button>
                ))}
              </div>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-zinc-500">
            Les transitions sont prévisualisées avec les shaders GLSL de
            <span className="text-zinc-300"> gl-transitions</span>. À l'export,
            FFmpeg utilise la transition <span className="text-zinc-300">xfade</span>{" "}
            équivalente la plus proche (fondu par défaut si aucune correspondance).
          </p>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <button
            onClick={handleStartExport}
            disabled={submitting || selectedRatios.length === 0}
            className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-bold text-sm transition cursor-pointer disabled:opacity-50"
          >
            {submitting
              ? "Lancement des exports..."
              : `Lancer l'export (${selectedRatios.length} format${selectedRatios.length > 1 ? "s" : ""})`}
          </button>

          {/* Export Queue / Progress */}
          {jobs.length > 0 && (
            <div className="space-y-2.5 border-t border-zinc-800 pt-4">
              <h3 className="text-xs font-semibold text-zinc-300">
                Suivi des exports en temps réel
              </h3>
              <div className="space-y-2">
                {jobs.map((job) => (
                  <div
                    key={job.id}
                    className="p-3 rounded-xl bg-[#0e0e16] border border-zinc-800 flex items-center justify-between gap-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs font-medium">
                        <span className="px-2 py-0.5 rounded bg-zinc-800 text-cyan-300 font-bold">
                          {job.aspectRatio}
                        </span>
                        <span className="text-zinc-400">
                          {job.resolution} • {job.fps} fps
                        </span>
                        <span className="text-zinc-500 ml-auto">{job.progress}%</span>
                      </div>

                      <div className="w-full h-1.5 bg-zinc-800 rounded-full mt-2 overflow-hidden">
                        <div
                          style={{ width: `${job.progress}%` }}
                          className={`h-full transition-all ${
                            job.status === "failed"
                              ? "bg-rose-500"
                              : job.status === "completed"
                              ? "bg-emerald-400"
                              : "bg-cyan-400"
                          }`}
                        />
                      </div>

                      {job.errorMessage && (
                        <p className="text-[11px] text-rose-400 mt-1 truncate">
                          {job.errorMessage}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0">
                      {job.status === "completed" && job.outputPath ? (
                        <a
                          href={storageUrl(job.outputPath)}
                          download
                          className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center gap-1.5"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Télécharger
                        </a>
                      ) : job.status === "failed" ? (
                        <XCircle className="w-5 h-5 text-rose-400" />
                      ) : job.status === "running" || job.status === "queued" ? (
                        <Loader2 className="w-5 h-5 text-cyan-400 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
