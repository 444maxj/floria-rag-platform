import React, { useState, useRef, useEffect } from "react";
import { Message } from "./Message";
import type { ChatMessage } from "../lib/api";
import { Send, Trash2, Sparkles, Loader2, AlertCircle } from "lucide-react";

interface ChatPanelProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  error: string | null;
  onSendMessage: (question: string) => void;
  onClearChat: () => void;
  onPageClick: (page: number) => void;
}

const SUGGESTIONS = [
  "Quel est le sujet principal de ce document ?",
  "Quelles sont les conclusions ou recommandations clés ?",
  "Résume les points importants en 3 puces.",
];

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  isStreaming,
  error,
  onSendMessage,
  onClearChat,
  onPageClick,
}) => {
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isStreaming) return;
    onSendMessage(input);
    setInput("");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  return (
    <div className="flex flex-col h-full bg-zinc-50 dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-blue-600" />
          <h2 className="font-semibold text-zinc-800 dark:text-zinc-200 text-sm">
            Assistant Documentaire
          </h2>
        </div>
        {messages.length > 0 && (
          <button
            onClick={onClearChat}
            disabled={isStreaming}
            className="flex items-center gap-1 text-xs text-zinc-500 hover:text-red-500 transition-colors cursor-pointer"
            title="Effacer la conversation"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Effacer</span>
          </button>
        )}
      </div>

      {/* Messages view */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-zinc-500 dark:text-zinc-400">
            <Sparkles className="w-10 h-10 text-blue-500/40 mb-3" />
            <h3 className="font-semibold text-zinc-700 dark:text-zinc-200 text-base mb-1">
              Posez une question sur votre document
            </h3>
            <p className="text-xs text-zinc-500 max-w-sm mb-6">
              Les réponses sont générées avec citations vérifiables [p. X] directement liées aux pages du PDF.
            </p>

            <div className="w-full max-w-sm space-y-2">
              <span className="text-xs font-medium text-zinc-400 block text-left">
                Suggestions :
              </span>
              {SUGGESTIONS.map((s, idx) => (
                <button
                  key={idx}
                  onClick={() => onSendMessage(s)}
                  className="w-full text-left text-xs p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-800/80 hover:border-blue-500 dark:hover:border-blue-400 text-zinc-700 dark:text-zinc-300 transition-all cursor-pointer"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg, i) => (
            <Message key={i} message={msg} onPageClick={onPageClick} />
          ))
        )}

        {isStreaming && (
          <div className="flex items-center gap-2 text-xs text-blue-600 dark:text-blue-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Génération en cours...</span>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 p-3 text-xs rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Input bar */}
      <form onSubmit={handleSubmit} className="p-3 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="relative flex items-center">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Posez votre question... (Entrée pour envoyer, Maj+Entrée pour saut de ligne)"
            rows={1}
            className="w-full resize-none rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 px-4 py-2.5 pr-12 text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="submit"
            disabled={!input.trim() || isStreaming}
            className="absolute right-2 p-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
};
