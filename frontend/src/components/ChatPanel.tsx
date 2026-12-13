import { AnimatePresence, motion } from "framer-motion";
import { PanelLeft } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DocInfo, Msg } from "../lib/api";
import { Message } from "./Message";
import VoiceButton from "./VoiceButton";

const SUGGESTIONS = [
  "Quel est le sujet principal de ce document ?",
  "Résume les points clés en 5 points.",
  "Quelles sont les conclusions ?",
  "Compare les approches des documents chargés.",
];

interface Props {
  title: string;
  docs: DocInfo[];
  messages: Msg[];
  streaming: boolean;
  onToggleSidebar: () => void;
  onAddFiles: (files: File[]) => void;
  onSend: (q: string) => void;
  onCite?: (docId: string, page: number, highlightText?: string) => void;
}

export function ChatPanel({
  title,
  docs,
  messages,
  streaming,
  onToggleSidebar,
  onAddFiles,
  onSend,
  onCite,
}: Props) {
  const [input, setInput] = useState("");
  const [drag, setDrag] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const submit = () => {
    const q = input.trim();
    if (!q || streaming || docs.length === 0) return;
    setInput("");
    onSend(q);
  };

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDrag(false);
      const files = Array.from(e.dataTransfer.files).filter((f) =>
        f.name.toLowerCase().endsWith(".pdf")
      );
      if (files.length) onAddFiles(files);
    },
    [onAddFiles]
  );

  // Index of the latest assistant message for default highlight preview
  let lastAssistantIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant") {
      lastAssistantIdx = i;
      break;
    }
  }

  return (
    <div
      className="glass relative flex flex-col h-full rounded-2xl overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={onDrop}
    >
      {/* Header */}
      <div className="flex items-center gap-2.5 px-5 pt-4 pb-3 border-b border-white/8">
        <button
          onClick={onToggleSidebar}
          className="p-1.5 rounded-lg hover:bg-white/8 text-mist hover:text-bone transition-colors cursor-pointer"
          title="Afficher / masquer la barre latérale"
        >
          <PanelLeft size={16} />
        </button>
        <h2 className="text-lg font-bold text-bone truncate">{title}</h2>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2">
        {messages.length === 0 && docs.length > 0 && (
          <div className="py-6">
            <p className="text-xs text-mist mb-3">Suggestions :</p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => onSend(s)}
                  className="text-xs px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 text-paper border border-white/10 transition-colors cursor-pointer"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.length === 0 && docs.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full gap-2 text-center">
            <p className="text-mist text-sm">
              Glissez un PDF ici ou cliquez sur « Ajouter un PDF » à gauche
            </p>
          </div>
        )}

        {messages.map((m, i) => (
          <Message
            key={i}
            msg={m}
            docs={docs}
            question={i > 0 && messages[i - 1].role === "user" ? messages[i - 1].content : undefined}
            isLatestAssistant={i === lastAssistantIdx}
            onCite={onCite}
          />
        ))}

        {streaming &&
          messages[messages.length - 1]?.role === "assistant" &&
          messages[messages.length - 1].content === "" && (
            <div className="py-2 space-y-2">
              <div className="shimmer h-4 w-56" />
              <div className="shimmer h-4 w-36" />
            </div>
          )}

        <div ref={bottomRef} />
      </div>

      {/* Drag overlay */}
      <AnimatePresence>
        {drag && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-obsidian/85 border-2 border-dashed border-lime rounded-2xl flex items-center justify-center z-20"
          >
            <p className="text-lime text-base font-semibold">Déposer le PDF ici</p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Input */}
      <div className="p-4 border-t border-white/8">
        <div className="flex items-center gap-2">
          {docs.length > 0 && !streaming && (
            <VoiceButton
              onText={(text) =>
                setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text))
              }
            />
          )}
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && submit()}
            disabled={docs.length === 0 || streaming}
            spellCheck
            lang="fr"
            placeholder={
              docs.length === 0 ? "Ajoutez d'abord un PDF…" : "Posez votre question"
            }
            className="flex-1 bg-obsidian/80 border border-white/12 rounded-xl px-4 py-2.5 text-sm text-bone placeholder-mist focus:outline-none focus:border-lime/50 disabled:opacity-40 transition-colors"
          />
          <button
            onClick={submit}
            disabled={!input.trim() || streaming || docs.length === 0}
            className="irid-btn px-5 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-35 cursor-pointer"
          >
            Envoyer
          </button>
        </div>
      </div>
    </div>
  );
}
