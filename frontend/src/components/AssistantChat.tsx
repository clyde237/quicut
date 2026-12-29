import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Check, LoaderCircle, Send, Sparkles, Square, Undo2, X } from "lucide-react";
import { api, type AgentStatus, type AssistantChatMessage, type Provider } from "../api/client";
import { availableMedia, buildMontage, describeProject, instructions } from "../agent/montage";
import { loadGlTransitions } from "../engine/glTransitions";
import type { MediaAsset, TimelineProject } from "../types/timeline";
import { ExternalAgent } from "./ExternalAgent";

type Batch = ReturnType<typeof buildMontage>;
interface Props {
  projectName: string;
  timeline: TimelineProject;
  media: MediaAsset[];
  playheadMs: number;
  onApply: (batch: Batch) => void;
  onUndo: () => void;
}
const providers = {
  chatgpt: "ChatGPT · Forfait",
  claude: "Claude · API",
  gemini: "Gemini · API",
  freemodel: "FreeModel · API",
  external: "Agent externe · MCP",
};
const keys = { claude: "ANTHROPIC_API_KEY", gemini: "GEMINI_API_KEY", freemodel: "FREEMODEL_API_KEY" };
const reason = (e: unknown) => (e instanceof Error ? e.message : "Une erreur est survenue.");
const catalog = async () => (await loadGlTransitions()).map((t) => t.name);

export function AssistantChat(props: Props) {
  const { timeline, media, projectName } = props;
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<AgentStatus>();
  const [provider, setProvider] = useState<Provider | "external">("chatgpt");
  const [messages, setMessages] = useState<AssistantChatMessage[]>([]);
  const [edit, setEdit] = useState(true);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [linked, setLinked] = useState(false);
  const [error, setError] = useState("");
  const [batch, setBatch] = useState<Batch>();
  const [authBusy, setAuthBusy] = useState(false);
  const [authUrl, setAuthUrl] = useState("");
  const controller = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const library = useMemo(() => JSON.stringify(availableMedia(media)), [media]);
  const revision = useMemo(() => crypto.randomUUID(), [timeline, library]);
  const current = useRef({ revision, props });
  useLayoutEffect(() => {
    current.current = { revision, props };
  });
  const connected = useRef(false);
  useLayoutEffect(
    () => () => {
      connected.current = false;
      controller.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (!open) return;
    let active = true;
    let timer: number;
    async function refresh() {
      try {
        const next = await api.agentStatus();
        if (!active) return;
        setStatus(next);
        if (next.pending) timer = window.setTimeout(refresh, 1800);
        else if (authUrl) {
          setAuthUrl("");
          if (!next.account)
            setError("Connexion incomplète. Vérifiez le forfait et autorisez son utilisation.");
        }
      } catch (e) {
        if (active) setError(reason(e));
      }
    }
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, authUrl, authBusy]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [open, messages, sending, batch]);

  async function authorize(newAccount = false) {
    setError("");
    setAuthBusy(true);
    const popup = window.open("about:blank", "_blank");
    if (popup) popup.opener = null;
    try {
      const { url } = await api.login(newAccount);
      setAuthUrl(url);
      if (popup) popup.location.replace(url);
    } catch (e) {
      popup?.close();
      setError(reason(e));
    } finally {
      setAuthBusy(false);
    }
  }
  async function logout() {
    setAuthBusy(true);
    setError("");
    try {
      const { revoked } = await api.logout();
      setAuthUrl("");
      setMessages([]);
      setStatus(undefined);
      if (!revoked)
        setError("Déconnecté localement. Révocation non confirmée, vérifiez les paramètres ChatGPT.");
    } catch (e) {
      setError(reason(e));
    } finally {
      setAuthBusy(false);
    }
  }
  function context(names: string[]) {
    const { props: p, revision } = current.current;
    return { revision, ...describeProject(p.projectName, p.timeline, p.media, p.playheadMs, names) };
  }
  function apply(expected: string, actions: unknown, names: string[]) {
    const { props: p, revision } = current.current;
    if (revision !== expected)
      throw new Error("Le projet a changé. Relisez le contexte et relancez la demande.");
    const result = buildMontage(p.timeline, p.media, actions, names);
    flushSync(() => {
      p.onApply(result);
      setBatch(result);
      setError("");
    });
    return result.edits.length + " action(s) appliquée(s) dans QuiCut.";
  }
  const link = {
    context: async () => context(await catalog()),
    apply: async (expected: string, actions: unknown) => {
      const names = await catalog();
      if (!connected.current) throw new Error("Agent déconnecté.");
      return apply(expected, actions, names);
    },
  };
  async function send() {
    const text = draft.trim();
    if (!text || controller.current || provider === "external") return;
    const history: AssistantChatMessage[] = [...messages, { role: "user", content: text }];
    const abort = new AbortController();
    controller.current = abort;
    setSending(true);
    setDraft("");
    setError("");
    setMessages(history);
    try {
      const names = await catalog();
      const snapshot = context(names);
      const result = await api.assistantChat(
        {
          messages: history.slice(-15),
          context: snapshot,
          provider,
          instructions,
          edit,
        },
        abort.signal,
      );
      if (abort.signal.aborted) return;
      const receipt =
        edit && result.actions.length ? apply(snapshot.revision, result.actions, names) : "";
      setMessages([
        ...history,
        { role: "assistant", content: [result.reply, receipt].filter(Boolean).join("\n") },
      ]);
    } catch (e) {
      setDraft(text);
      setMessages(history.slice(0, -1));
      if (!abort.signal.aborted) setError(reason(e));
    } finally {
      controller.current = null;
      setSending(false);
    }
  }

  const external = provider === "external";
  const ready =
    !authBusy && status && !external && (provider === "chatgpt" ? !!status.account : status[provider]);
  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Ouvrir l’assistant QuiCut"
          className="fixed bottom-5 right-5 z-40 flex h-12 items-center gap-2 rounded-full bg-cyan-300 px-5 text-sm font-semibold text-zinc-950 shadow-lg hover:bg-cyan-200"
        >
          <Sparkles size={17} />
          {linked ? "Agent lié" : sending ? "Montage en cours…" : "Assistant IA"}
        </button>
      )}
      <section
        aria-label="Assistant IA QuiCut"
        hidden={!open}
        className={
          (open ? "flex " : "hidden ") +
          "fixed bottom-5 right-5 z-40 h-[min(670px,calc(100dvh-2.5rem))] w-[min(414px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-zinc-700 bg-[#121219] text-zinc-100 shadow-2xl"
        }
      >
        <header className="space-y-3 border-b border-zinc-800 bg-[#191923] p-4">
          <div className="flex items-center gap-2">
            <Sparkles size={18} className="text-cyan-300" />
            <h2 className="flex-1 text-sm font-semibold">Assistant QuiCut</h2>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Fermer l’assistant"
              className="text-zinc-400 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>
          <select
            value={provider}
            disabled={linked || sending || authBusy}
            aria-label="Fournisseur IA"
            onChange={(e) => {
              setProvider(e.target.value as typeof provider);
              setMessages([]);
              setError("");
              setDraft("");
            }}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs"
          >
            {Object.entries(providers).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          {provider === "chatgpt" && status?.account && (
            <div className="flex items-center gap-2 text-xs">
              <span className="flex-1 truncate text-zinc-300">
                {status.account} · {status.model}
              </span>
              <button
                disabled={sending || authBusy}
                onClick={() => void logout()}
                className="text-cyan-300"
              >
                Déconnecter
              </button>
            </div>
          )}
        </header>
        <div
          className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-[13px] leading-relaxed"
          ref={log}
        >
          {external ? (
            <ExternalAgent
              port={status?.port ?? 8080}
              handler={link}
              onActive={(value) => {
                connected.current = value;
                setLinked(value);
              }}
            />
          ) : (
            <>
              {provider === "chatgpt" && status && !status.account && (
                <div className="space-y-3">
                  <h3 className="text-base font-semibold">Monter avec ChatGPT</h3>
                  <p className="text-zinc-300">
                    Autorisez QuiCut à utiliser votre forfait éligible ou vos crédits ChatGPT pour ce
                    montage.
                  </p>
                  {authUrl || status.pending ? (
                    <div className="flex justify-between">
                      {authUrl && (
                        <a href={authUrl} target="_blank" rel="noreferrer" className="text-cyan-300">
                          Terminer la connexion
                        </a>
                      )}
                      <button disabled={authBusy} onClick={() => void logout()}>
                        Annuler la connexion
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        disabled={authBusy}
                        onClick={() => void authorize()}
                        className="w-full rounded-xl bg-white p-2.5 font-semibold text-zinc-950"
                      >
                        Continuer avec ChatGPT
                      </button>
                      <button
                        disabled={authBusy}
                        onClick={() => void authorize(true)}
                        className="w-full text-xs text-zinc-400"
                      >
                        Utiliser un autre compte
                      </button>
                    </>
                  )}
                </div>
              )}
              {provider !== "chatgpt" && status && !ready && (
                <p>
                  Renseignez <code>{keys[provider]}</code> dans le fichier .env du serveur puis
                  redémarrez QuiCut. Pour utiliser votre abonnement, choisissez « Agent externe · MCP »
                  et connectez le client officiel.
                </p>
              )}
              {ready && (
                <>
                  <p className="text-xs text-zinc-400">
                    Les consignes, les noms des médias et les réglages du montage sont envoyés au
                    fournisseur choisi. Les fichiers restent sur ce poste.
                  </p>
                  {!messages.length && (
                    <div className="space-y-2">
                      <h3 className="font-medium">
                        Quel montage souhaitez-vous pour « {projectName} » ?
                      </h3>
                      {[
                        "Assemble mes médias avec un fondu entre les plans et un titre animé.",
                        "Ajoute un sous-titre « Bienvenue » pendant les trois premières secondes.",
                      ].map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          className="w-full rounded-xl border border-zinc-700 px-3 py-2 text-left text-xs text-zinc-300 hover:border-cyan-500"
                          onClick={() => setDraft(prompt)}
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  )}
                  <div role="log" aria-live="polite" className="space-y-3">
                    {messages.map((msg, i) => (
                      <p
                        key={i}
                        className={
                          "w-fit max-w-[92%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 " +
                          (msg.role === "user" ? "ml-auto bg-cyan-300 text-zinc-950" : "bg-zinc-800")
                        }
                      >
                        {msg.content}
                      </p>
                    ))}
                    {sending && (
                      <p className="flex items-center gap-2 text-zinc-300">
                        <LoaderCircle size={15} className="animate-spin" />
                        {edit ? "Préparation du montage…" : "Analyse du projet…"}
                      </p>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
        {batch && batch.timeline === timeline && (
          <div className="mx-3 mb-3 rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-3 text-xs">
            <div className="flex items-center gap-2 text-emerald-300">
              <Check size={15} />
              <span className="flex-1">{batch.edits.length} action(s) appliquée(s)</span>
              <button
                type="button"
                onClick={props.onUndo}
                className="flex items-center gap-1 text-zinc-100"
              >
                <Undo2 size={14} />
                Annuler le montage
              </button>
            </div>
            <p className="mt-1 truncate text-zinc-400">{batch.edits.join(" · ")}</p>
          </div>
        )}
        {error && (
          <p role="alert" className="mx-3 mb-3 rounded-lg bg-rose-500/10 p-3 text-xs text-rose-200">
            {error}
          </p>
        )}
        {ready && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            className="space-y-2 border-t border-zinc-800 bg-[#191923] p-3"
          >
            <div className="flex items-center gap-3 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="accent-cyan-300"
                  checked={edit}
                  disabled={sending}
                  onChange={(e) => setEdit(e.target.checked)}
                />
                {edit ? "Appliquer le montage automatiquement" : "Conseils uniquement"}
              </label>
            </div>
            <div className="flex items-end gap-2 rounded-xl border border-zinc-700 bg-[#101017] p-2 focus-within:border-cyan-400">
              <textarea
                aria-label="Message à l’assistant"
                rows={2}
                maxLength={4000}
                disabled={sending}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send();
                  }
                }}
                placeholder={edit ? "Décrivez le montage souhaité…" : "Posez une question…"}
                className="max-h-28 min-h-10 min-w-0 flex-1 resize-y bg-transparent p-1 text-sm outline-none"
              />
              {sending ? (
                <button
                  key="stop"
                  type="button"
                  aria-label="Arrêter"
                  className="rounded-lg bg-zinc-700 p-2.5"
                  onClick={() => controller.current?.abort()}
                >
                  <Square size={16} />
                </button>
              ) : (
                <button
                  key="send"
                  type="submit"
                  aria-label="Envoyer le message"
                  disabled={!draft.trim()}
                  className="rounded-lg bg-cyan-300 p-2.5 text-zinc-950 disabled:bg-zinc-700 disabled:text-zinc-400"
                >
                  <Send size={16} />
                </button>
              )}
            </div>
            {provider === "chatgpt" && (
              <p className="flex justify-between text-[11px] text-zinc-400">
                Forfait ChatGPT utilisé
                <a
                  className="text-cyan-300"
                  href="https://chatgpt.com/settings/usage"
                  target="_blank"
                  rel="noreferrer"
                >
                  Gérer l’utilisation
                </a>
              </p>
            )}
          </form>
        )}
      </section>
    </>
  );
}
