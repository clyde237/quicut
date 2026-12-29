import type {
  AspectRatio,
  ExportJob,
  MediaAsset,
  ProjectRecord,
  TimelineProject,
  WsEvent,
} from "../types/timeline";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = res.status === 403 && url.startsWith("/api/assistant/")
      ? "Accès à l’assistant refusé par le serveur local (403). Redémarrez l’interface et ouvrez l’adresse locale affichée par Vite."
      : `Erreur HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore parse error
    }
    throw new ApiError(msg, res.status);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return res.json();
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type Provider = "chatgpt" | "claude" | "gemini" | "freemodel";
export interface AgentStatus {
  account: string | null;
  model: string | null;
  pending: boolean;
  claude: boolean;
  gemini: boolean;
  freemodel: boolean;
  port: number;
}

export interface AssistantChatMessage {
  role: "user" | "assistant";
  content: string;
}

export const api = {
  listProjects: () => request<ProjectRecord[]>("/api/projects"),

  createProject: (name: string, defaultRatio: AspectRatio = "16:9", fps = 30) =>
    request<ProjectRecord>("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, default_ratio: defaultRatio, fps }),
    }),

  getProject: (id: string) => request<ProjectRecord>(`/api/projects/${id}`),

  updateProject: (
    id: string,
    payload: { name?: string; default_ratio?: AspectRatio; fps?: number; timeline?: TimelineProject }
  ) =>
    request<ProjectRecord>(`/api/projects/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  duplicateProject: (id: string) =>
    request<ProjectRecord>(`/api/projects/${id}/duplicate`, { method: "POST" }),

  deleteProject: (id: string) =>
    request<void>(`/api/projects/${id}`, { method: "DELETE" }),

  listMedia: (projectId: string) =>
    request<MediaAsset[]>(`/api/projects/${projectId}/media`),

  uploadMedia: async (projectId: string, files: FileList | File[]): Promise<MediaAsset[]> => {
    const form = new FormData();
    Array.from(files).forEach((f) => form.append("files", f));
    return request<MediaAsset[]>(`/api/projects/${projectId}/media`, {
      method: "POST",
      body: form,
    });
  },

  deleteMedia: (mediaId: string) =>
    request<void>(`/api/media/${mediaId}`, { method: "DELETE" }),

  listExports: (projectId: string) =>
    request<ExportJob[]>(`/api/projects/${projectId}/exports`),

  createExports: (
    projectId: string,
    aspectRatios: AspectRatio[],
    resolution: "720p" | "1080p",
    fps: number
  ) =>
    request<ExportJob[]>(`/api/projects/${projectId}/exports`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ aspectRatios, resolution, fps }),
    }),

  agentStatus: () => request<AgentStatus>("/api/assistant/status"),
  login: (newAccount: boolean) => request<{url: string}>("/api/assistant/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ new_account: newAccount }),
  }),
  logout: () => request<{revoked: boolean}>("/api/assistant/logout", { method: "POST" }),
  assistantChat: (input: {
    messages: AssistantChatMessage[];
    context: Record<string, unknown>;
    provider: Provider;
    instructions: string;
    edit: boolean;
  }, signal: AbortSignal) =>
    request<{ reply: string; actions: unknown[] }>("/api/assistant/chat", {
      method: "POST", signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
};

export function storageUrl(relPath: string | null | undefined): string {
  if (!relPath) return "";
  return `/storage/${relPath.replace(/^\/+/, "")}`;
}

export function connectWs(onEvent: (event: WsEvent) => void): WebSocket {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
  ws.onmessage = (e) => {
    try {
      const parsed = JSON.parse(e.data) as WsEvent;
      onEvent(parsed);
    } catch {
      // ignore invalid message
    }
  };
  return ws;
}
