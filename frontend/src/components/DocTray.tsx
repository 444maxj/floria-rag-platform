import { AnimatePresence, motion } from "framer-motion";
import { Plus, X } from "lucide-react";
import { useRef } from "react";
import type { DocInfo } from "../lib/api";
import { colorOf } from "../lib/colors";

interface Props {
  docs: DocInfo[];
  uploading: boolean;
  onAddFiles: (files: File[]) => void;
  onRemove: (id: string) => void;
  onSelect: (doc: DocInfo, index: number) => void;
}

export function DocTray({ docs, uploading, onAddFiles, onRemove, onSelect }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex items-center gap-2 px-4 py-2 border-b border-white/8 overflow-x-auto">
      <input
        ref={fileRef}
        type="file"
        accept=".pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            onAddFiles(Array.from(e.target.files));
            e.target.value = "";
          }
        }}
      />

      <AnimatePresence>
        {docs.map((doc, i) => {
          const col = colorOf(i);
          return (
            <motion.button
              key={doc.id}
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              className="group flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium shrink-0"
              style={{ background: col.bg + "22", color: col.bg, border: `1px solid ${col.bg}44` }}
              onClick={() => onSelect(doc, i)}
            >
              <span
                className="w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold"
                style={{ background: col.bg, color: col.text }}
              >
                {i + 1}
              </span>
              <span className="max-w-[120px] truncate">{doc.name}</span>
              <X
                size={10}
                className="opacity-0 group-hover:opacity-100 transition-opacity ml-0.5"
                onClick={(e) => { e.stopPropagation(); onRemove(doc.id); }}
              />
            </motion.button>
          );
        })}
      </AnimatePresence>

      {uploading && (
        <div className="shimmer w-24 h-6 rounded-full" />
      )}

      <button
        onClick={() => fileRef.current?.click()}
        className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full text-xs text-mist hover:text-paper border border-white/10 hover:border-white/20 transition-colors"
      >
        <Plus size={12} />
        PDF
      </button>
    </div>
  );
}
