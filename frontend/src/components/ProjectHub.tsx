import { useEffect, useState } from "react";
import { Copy, Film, FolderOpen, Plus, Trash2 } from "lucide-react";
import { api } from "../api/client";
import type { AspectRatio, ProjectRecord } from "../types/timeline";

interface ProjectHubProps {
  onOpenProject: (project: ProjectRecord) => void;
}

const RATIOS: { value: AspectRatio; label: string; desc: string }[] = [
  { value: "16:9", label: "16:9 Paysage", desc: "YouTube, TV" },
  { value: "9:16", label: "9:16 Vertical", desc: "TikTok, Reels, Shorts" },
  { value: "1:1", label: "1:1 Carré", desc: "Instagram, LinkedIn" },
  { value: "4:5", label: "4:5 Portrait", desc: "Feed Instagram" },
];

export function ProjectHub({ onOpenProject }: ProjectHubProps) {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newRatio, setNewRatio] = useState<AspectRatio>("16:9");
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      setLoading(true);
      const list = await api.listProjects();
      setProjects(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Impossible de charger les projets");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim() || `Montage ${new Date().toLocaleDateString("fr-FR")}`;
    try {
      setCreating(true);
      const created = await api.createProject(trimmed, newRatio, 30);
      onOpenProject(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur de création");
    } finally {
      setCreating(false);
    }
  };

  const handleDuplicate = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await api.duplicateProject(id);
    await load();
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Supprimer ce projet définitivement ?")) return;
    await api.deleteProject(id);
    await load();
  };

  return (
    <div className="min-h-screen bg-[#0d0d12] text-zinc-100 flex flex-col">
      <header className="border-b border-zinc-800/80 bg-[#12121a] px-8 py-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/20">
            <Film className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">QuiCut</h1>
            <p className="text-xs text-zinc-400">Studio de montage vidéo multi-format</p>
          </div>
        </div>
        <span className="text-xs px-3 py-1 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700">
          laravel-rust + FFmpeg
        </span>
      </header>

      <main className="max-w-6xl w-full mx-auto px-8 py-10 flex-1 space-y-10">
        {/* Create new project card */}
        <section className="bg-[#15151f] border border-zinc-800 rounded-2xl p-6 shadow-xl">
          <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Plus className="w-5 h-5 text-cyan-400" />
            Nouveau projet
          </h2>
          <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-5">
              <label className="block text-xs text-zinc-400 mb-1.5">Nom du projet</label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ex: Reel Produit, Vlog..."
                className="w-full bg-[#0d0d12] border border-zinc-700 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div className="md:col-span-5">
              <label className="block text-xs text-zinc-400 mb-1.5">
                Format par défaut (modifiable à l'export)
              </label>
              <div className="grid grid-cols-4 gap-2">
                {RATIOS.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    onClick={() => setNewRatio(r.value)}
                    className={`px-2 py-2 rounded-lg text-xs font-medium border transition ${
                      newRatio === r.value
                        ? "bg-cyan-500/15 border-cyan-500 text-cyan-300"
                        : "bg-[#0d0d12] border-zinc-700 text-zinc-400 hover:border-zinc-500"
                    }`}
                    title={r.desc}
                  >
                    {r.value}
                  </button>
                ))}
              </div>
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={creating}
                className="w-full bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-semibold rounded-lg px-4 py-2.5 text-sm transition cursor-pointer disabled:opacity-50"
              >
                {creating ? "Création..." : "Créer"}
              </button>
            </div>
          </form>
          {error && <p className="mt-3 text-sm text-rose-400">{error}</p>}
        </section>

        {/* Recent projects */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold">Projets récents</h2>
            <span className="text-xs text-zinc-500">{projects.length} projet(s)</span>
          </div>

          {loading ? (
            <div className="text-sm text-zinc-400 py-12 text-center">Chargement des projets...</div>
          ) : projects.length === 0 ? (
            <div className="border border-dashed border-zinc-800 rounded-2xl py-16 text-center text-zinc-500">
              Aucun projet pour le moment. Crée ton premier montage ci-dessus !
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {projects.map((p) => (
                <div
                  key={p.id}
                  onClick={() => onOpenProject(p)}
                  className="group bg-[#15151f] hover:bg-[#1a1a27] border border-zinc-800 hover:border-cyan-500/50 rounded-xl p-4 cursor-pointer transition flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-lg bg-zinc-800/80 flex items-center justify-center shrink-0 text-cyan-400 group-hover:bg-cyan-500/15">
                        <FolderOpen className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-semibold text-sm truncate">{p.name}</h3>
                        <p className="text-xs text-zinc-400">
                          {p.default_ratio} • {p.fps} fps
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-zinc-800/70 text-xs text-zinc-500">
                    <span>Modifié {new Date(p.updated_at).toLocaleDateString("fr-FR")}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => handleDuplicate(p.id, e)}
                        className="p-1.5 rounded-md hover:bg-zinc-700/60 text-zinc-400 hover:text-zinc-100"
                        title="Dupliquer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDelete(p.id, e)}
                        className="p-1.5 rounded-md hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400"
                        title="Supprimer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
