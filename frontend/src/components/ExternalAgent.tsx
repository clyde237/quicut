import { useEffect, useRef, useState } from "react";
import { Copy, Link2, Unplug } from "lucide-react";
import { instructions } from "../agent/montage";

export interface LinkHandler {
  context: () => Promise<Record<string, unknown>>;
  apply: (revision: string, actions: unknown) => Promise<string>;
}

export function ExternalAgent({
  handler,
  port,
  onActive,
}: {
  handler: LinkHandler;
  port: number;
  onActive: (active: boolean) => void;
}) {
  const [client, setClient] = useState("Claude Code");
  const [code, setCode] = useState("");
  const [paired, setPaired] = useState(false);
  const [message, setMessage] = useState("");
  const [connecting, setConnecting] = useState(false);
  const socket = useRef<WebSocket | null>(null);
  const latest = useRef(handler);
  latest.current = handler;
  const endpoint = "http://127.0.0.1:" + port + "/api/assistant/mcp";
  const commands: Record<string, string> = {
    "Claude Code": "claude mcp add --transport http quicut " + endpoint,
    "Gemini · Antigravity": "agy mcp add --type http quicut " + endpoint,
    "ChatGPT · Codex": "codex mcp add quicut --url " + endpoint,
  };

  function disconnect() {
    const ws = socket.current;
    socket.current = null;
    ws?.close();
    setMessage("");
    setConnecting(false);
    setCode("");
    setPaired(false);
    onActive(false);
  }
  useEffect(
    () => () => {
      const ws = socket.current;
      socket.current = null;
      ws?.close();
    },
    [],
  );

  function connect() {
    setMessage("");
    setConnecting(true);
    const ws = new WebSocket(
      (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws/assistant",
    );
    socket.current = ws;
    ws.onclose = () => {
      if (socket.current !== ws) return;
      disconnect();
      setMessage("Liaison fermée ou expirée. Vous pouvez générer un autre code.");
    };
    ws.onmessage = async (event) => {
      if (socket.current !== ws) return;
      const { id, code, call } = JSON.parse(event.data);
      if (code) {
        setCode(code);
        setConnecting(false);
        onActive(true);
        return;
      }
      setPaired(true);
      try {
        const result = call.read
          ? { ...(await latest.current.context()), instructions }
          : await latest.current.apply(call.revision, call.actions);
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id, result }));
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Action refusée.";
        setMessage(reason);
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id, error: reason }));
      }
    };
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Copié.");
    } catch {
      setMessage("Sélectionnez le texte pour le copier.");
    }
  }
  const prompt =
    "Appelle quicut_context avec le code " +
    code +
    ", puis utilise quicut_edit pour réaliser ce montage dans QuiCut avec les médias importés : ";
  return (
    <div className="space-y-3 text-xs leading-relaxed text-zinc-300">
      <select
        aria-label="Client MCP"
        disabled={!!code || connecting}
        value={client}
        onChange={(e) => setClient(e.target.value)}
        className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2"
      >
        {Object.keys(commands).map((label) => (
          <option key={label}>{label}</option>
        ))}
      </select>
      {!paired && (
        <>
          <p>
            Connectez votre compte dans {client}. Exécutez cette commande une fois dans son terminal,
            puis ouvrez une nouvelle conversation.
          </p>
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-lg bg-black/40 p-3 text-left text-cyan-200"
            onClick={() => void copy(commands[client])}
          >
            <code className="min-w-0 flex-1 break-all">{commands[client]}</code>
            <Copy size={15} />
          </button>
          <p>
            Le code donne à l’agent accès aux noms des médias, aux textes et au montage de ce projet
            pendant 30 minutes. Les modifications s’appliquent directement.
          </p>
        </>
      )}
      {!code ? (
        <button
          disabled={connecting}
          type="button"
          onClick={connect}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-300 p-2.5 font-semibold text-zinc-950"
        >
          <Link2 size={15} />
          {connecting ? "Connexion…" : "Générer un code de liaison"}
        </button>
      ) : (
        <>
          {paired ? (
            <p role="status" className="text-emerald-300">
              Agent connecté à ce projet. Continuez dans le chat de votre agent.
            </p>
          ) : (
            <>
              <p>
                Copiez ce message dans le chat de {client} et complétez la consigne. Gardez ce code
                privé.
              </p>
              <button
                type="button"
                className="flex w-full items-center gap-2 break-all rounded-lg bg-cyan-400/10 p-3 text-left"
                onClick={() => void copy(prompt)}
              >
                <span className="flex-1">{prompt}</span>
                <Copy size={15} />
              </button>
            </>
          )}
          <button type="button" onClick={disconnect} className="flex items-center gap-2 text-rose-200">
            <Unplug size={15} />
            Déconnecter l’agent
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
