export interface DocumentInfo {
  id: string;
  name: string;
  pages?: number;
}

export interface Source {
  page: number;
  text: string;
  score: number;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
}

export async function uploadDocument(file: File): Promise<DocumentInfo> {
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch("/api/documents", {
    method: "POST",
    body: formData,
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(errorText || "Échec de l'upload du document");
  }

  return res.json();
}

export async function listDocuments(): Promise<DocumentInfo[]> {
  const res = await fetch("/api/documents");
  if (!res.ok) {
    throw new Error("Impossible de récupérer la liste des documents");
  }
  return res.json();
}

export function getPdfUrl(docId: string): string {
  return `/api/documents/${docId}/file`;
}

export function streamAsk({
  docId,
  question,
  history,
  onSources,
  onToken,
  onDone,
  onError,
}: {
  docId: string;
  question: string;
  history: ChatMessage[];
  onSources: (sources: Source[]) => void;
  onToken: (token: string) => void;
  onDone: () => void;
  onError: (error: Error) => void;
}): () => void {
  const controller = new AbortController();

  fetch(`/api/documents/${docId}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      question,
      history: history.map((h) => ({ role: h.role, content: h.content })),
    }),
    signal: controller.signal,
  })
    .then(async (response) => {
      if (!response.ok || !response.body) {
        throw new Error(`Erreur serveur (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";

        for (const eventBlock of events) {
          const lines = eventBlock.split("\n");
          let eventType = "";
          let dataStr = "";

          for (const line of lines) {
            if (line.startsWith("event: ")) {
              eventType = line.slice(7).trim();
            } else if (line.startsWith("data: ")) {
              dataStr = line.slice(6);
            }
          }

          if (eventType === "sources") {
            try {
              const parsed = JSON.parse(dataStr);
              onSources(parsed);
            } catch (e) {
              console.error("Erreur de parsing des sources:", e);
            }
          } else if (eventType === "token") {
            try {
              const token = JSON.parse(dataStr);
              onToken(token);
            } catch {
              onToken(dataStr);
            }
          } else if (eventType === "done") {
            onDone();
            return;
          }
        }
      }
      onDone();
    })
    .catch((err) => {
      if (err.name !== "AbortError") {
        onError(err);
      }
    });

  return () => controller.abort();
}
