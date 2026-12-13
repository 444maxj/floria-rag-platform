const BASE = "/api";

export interface DocInfo { id: string; name: string; pages: number }
export interface Source { doc_id?: string; doc_index: number; doc_name: string; page: number; text: string; highlight?: string; score?: number }
export interface Msg { role: "user" | "assistant"; content: string; sources?: Source[] | null }
export interface ChatSummary { id: string; title: string; updated_at: number; doc_count: number }
export interface ChatFull extends ChatSummary { documents: DocInfo[]; messages: Msg[] }

export const listChats = (): Promise<ChatSummary[]> =>
  fetch(`${BASE}/chats`).then((r) => r.json());

export const createChat = (): Promise<ChatSummary> =>
  fetch(`${BASE}/chats`, { method: "POST" }).then((r) => r.json());

export const getChat = (id: string): Promise<ChatFull> =>
  fetch(`${BASE}/chats/${id}`).then((r) => r.json());

export const renameChat = (id: string, title: string) =>
  fetch(`${BASE}/chats/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });

export const deleteChat = (id: string) =>
  fetch(`${BASE}/chats/${id}`, { method: "DELETE" });

export const uploadDocs = (chatId: string, files: File[]): Promise<DocInfo[]> => {
  const fd = new FormData();
  files.forEach((f) => fd.append("files", f));
  return fetch(`${BASE}/chats/${chatId}/documents`, { method: "POST", body: fd }).then(async (r) => {
    if (!r.ok) {
      const body = await r.json().catch(() => ({}));
      throw new Error(body.detail || `Upload failed (HTTP ${r.status})`);
    }
    return r.json();
  });
};

export const removeDoc = (chatId: string, docId: string) =>
  fetch(`${BASE}/chats/${chatId}/documents/${docId}`, { method: "DELETE" });

export const docFileUrl = (docId: string) => `${BASE}/documents/${docId}/file`;

export function askStream(
  chatId: string,
  question: string,
  history: Msg[],
  callbacks: {
    onToken: (t: string) => void;
    onSources: (s: Source[]) => void;
    onDone: () => void;
    onError: (e: string) => void;
  }
) {
  fetch(`${BASE}/chats/${chatId}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, history }),
  }).then(async (res) => {
    if (!res.ok) {
      callbacks.onError(`HTTP ${res.status}`);
      return;
    }
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let eventName = "message";
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      callbacks.onDone();
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop()!;

      for (const line of lines) {
        if (line.startsWith("event: ")) {
          eventName = line.slice(7).trim();
        } else if (line.startsWith("data: ")) {
          const payload = line.slice(6);
          if (eventName === "message" || eventName === "") {
            callbacks.onToken(payload);
          } else if (eventName === "sources") {
            try { callbacks.onSources(JSON.parse(payload)); } catch {}
          } else if (eventName === "done") {
            finish();
          }
          eventName = "message";
        }
      }
    }
    finish();
  }).catch((e) => callbacks.onError(String(e)));
}
