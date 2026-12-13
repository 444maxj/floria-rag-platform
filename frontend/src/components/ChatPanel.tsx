import { AnimatePresence, motion } from "framer-motion";
import { Send } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DocInfo, Msg } from "../lib/api";
import { DocTray } from "./DocTray";
import { Message } from "./Message";

const SUGGESTIONS = [
  "Quel est le sujet principal de ce document ?",
  "Résume les points clés en 5 bullets.",
  "Quelles sont les conclusions ?",
  "Y a-t-il des données chiffrées importantes ?",
];

interface Props {
  docs: DocInfo[];
  messages: Msg[];
  streaming: boolean;
  uploading: boolean;
  onAddFiles: (files: File[]) => void;
  onRemoveDoc: (id: string) => void;
  onSelectDoc: (doc: DocInfo, index: number) => void;
  onSend: (q: string) => void;
  onCite?: (docId: string, page: number) => void;
}

export function ChatPanel({
  docs, messages, streaming, uploading,
  onAddFiles, onRemoveDoc, onSelectDoc, onSend, onCite,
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

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const files = Array.from(e.dataTransfer.files).filter((f) => f.name.endsWith(".pdf"));
    if (files.length) onAddFiles(files);
  }, [onAddFiles]);

  return (
    <div
      className="flex flex-col h-full"
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={onDrop}
    >
      {/* Doc tray */}
      {docs.length > 0 && (
        <DocTray
          docs={docs}
          uploading={uploading}
          onAddFiles={onAddFiles}
          onRemove={onRemoveDoc}
          onSelect={onSelectDoc}
        />
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto py-4 space-y-1">
        {messages.length === 0 && docs.length > 0 && (
          <div className="px-4 py-6">
            <p className="text-xs text-mist mb-3">Suggestions :</p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => onSend(s)}
                  className="text-xs px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 text-paper border border-white/10 transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.length === 0 && docs.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-center">
            <p className="text-mist text-sm">Glissez un PDF ici pour commencer</p>
          </div>
        )}

        {messages.map((m, i) => (
          <Message key={i} msg={m} docs={docs} onCite={onCite} />
        ))}

        {streaming && messages[messages.length - 1]?.role === "assistant" &&
          messages[messages.length - 1].content === "" && (
          <div className="px-4 py-2">
            <div className="shimmer h-4 w-48 mb-1" />
            <div className="shimmer h-4 w-32" />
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
            className="absolute inset-0 bg-coral/10 border-2 border-dashed border-coral rounded-xl flex items-center justify-center z-20"
          >
            <p className="text-coral text-lg font-semibold">Déposer le PDF ici</p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Input */}
      <div className="p-3 border-t border-white/8">
        {docs.length === 0 && (
          <label className="flex items-center justify-center gap-2 py-2 mb-2 rounded-lg border border-dashed border-white/15 text-sm text-mist cursor-pointer hover:border-white/30 hover:text-paper transition-colors">
            <input
              type="file"
              accept=".pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) onAddFiles(Array.from(e.target.files));
              }}
            />
            + Ajouter un PDF pour commencer
          </label>
        )}
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && submit()}
            disabled={docs.length === 0 || streaming}
            placeholder={docs.length === 0 ? "Chargez d'abord un PDF…" : "Posez votre question…"}
            className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-paper placeholder-mist focus:outline-none focus:border-white/25 disabled:opacity-40 transition-colors"
          />
          <button
            onClick={submit}
            disabled={!input.trim() || streaming || docs.length === 0}
            className="p-2.5 rounded-xl bg-coral hover:bg-coral/80 disabled:opacity-30 transition-colors"
          >
            <Send size={16} className="text-white" />
          </button>
        </div>
      </div>
    </div>
  );
}
