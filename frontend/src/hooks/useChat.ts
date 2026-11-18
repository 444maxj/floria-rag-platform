import { useState, useCallback, useRef } from "react";
import { streamAsk, type ChatMessage, type Source } from "../lib/api";

export function useChat(docId: string | null) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<(() => void) | null>(null);

  const sendMessage = useCallback(
    async (question: string) => {
      if (!docId || !question.trim() || isStreaming) return;

      setError(null);
      const userMessage: ChatMessage = { role: "user", content: question.trim() };
      const currentHistory = [...messages, userMessage];

      // Add user message and empty assistant message to be streamed
      setMessages((prev) => [
        ...prev,
        userMessage,
        { role: "assistant", content: "", sources: [] },
      ]);
      setIsStreaming(true);

      abortRef.current = streamAsk({
        docId,
        question: question.trim(),
        history: currentHistory,
        onSources: (sources: Source[]) => {
          setMessages((prev) => {
            const next = [...prev];
            const last = next[next.length - 1];
            if (last && last.role === "assistant") {
              last.sources = sources;
            }
            return next;
          });
        },
        onToken: (token: string) => {
          setMessages((prev) => {
            const next = [...prev];
            const last = next[next.length - 1];
            if (last && last.role === "assistant") {
              last.content += token;
            }
            return next;
          });
        },
        onDone: () => {
          setIsStreaming(false);
          abortRef.current = null;
        },
        onError: (err: Error) => {
          setError(err.message || "Erreur lors de la génération");
          setIsStreaming(false);
          abortRef.current = null;
        },
      });
    },
    [docId, messages, isStreaming]
  );

  const clearChat = useCallback(() => {
    if (abortRef.current) {
      abortRef.current();
    }
    setMessages([]);
    setError(null);
    setIsStreaming(false);
  }, []);

  return {
    messages,
    isStreaming,
    error,
    sendMessage,
    clearChat,
  };
}
