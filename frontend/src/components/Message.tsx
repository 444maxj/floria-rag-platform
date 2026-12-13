import { useState } from "react";
import { Copy, Check } from "lucide-react";
import type { DocInfo, Msg, Source } from "../lib/api";
import { colorOf } from "../lib/colors";

// Parse [D1 p.12], [D1, p.12], [D1 p. 12] style citations
const CITE_RE = /\[D(\d+)[,\s]+p\.?\s*(\d+)\]/g;

interface Props {
  msg: Msg;
  docs: DocInfo[];
  onCite?: (docId: string, page: number) => void;
}

export function Message({ msg, docs, onCite }: Props) {
  const [copied, setCopied] = useState(false);

  // Resolve D1, D2... strictly via doc_id recorded on this message's sources (never by array position)
  const docIdForLabel = (docNum: number): string | undefined =>
    msg.sources?.find((s) => s.doc_index === docNum - 1)?.doc_id;

  const isAvailable = (docId?: string): docId is string =>
    Boolean(docId && docs.some((d) => d.id === docId));

  const colorForDoc = (docId?: string, fallbackIndex = 0) => {
    const idx = docId ? docs.findIndex((d) => d.id === docId) : -1;
    return colorOf(idx >= 0 ? idx : fallbackIndex);
  };

  const renderWithCitations = (text: string) => {
    const parts: React.ReactNode[] = [];
    let last = 0;
    let m: RegExpExecArray | null;
    CITE_RE.lastIndex = 0;
    while ((m = CITE_RE.exec(text)) !== null) {
      if (m.index > last) parts.push(text.slice(last, m.index));
      const docNum = parseInt(m[1], 10);
      const page = parseInt(m[2], 10);
      const docId = docIdForLabel(docNum);
      const available = isAvailable(docId);
      const col = colorForDoc(docId, docNum - 1);
      const title = available
        ? `Ouvrir à la page ${page}`
        : docId
          ? "Document supprimé"
          : "Citation archivée (ancien format sans doc_id)";
      parts.push(
        <button
          key={m.index}
          disabled={!available}
          onClick={() => available && onCite?.(docId, page)}
          title={title}
          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-xs font-mono font-bold mx-0.5 cursor-pointer hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
          style={{ background: col.bg + "33", color: col.bg, border: `1px solid ${col.bg}55` }}
        >
          {m[0]}
        </button>
      );
      last = m.index + m[0].length;
    }
    if (last < text.length) parts.push(text.slice(last));
    return parts;
  };

  const copy = () => {
    navigator.clipboard.writeText(msg.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (msg.role === "user") {
    return (
      <div className="flex justify-end px-4 py-1">
        <div className="max-w-[75%] bg-white/8 rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm text-paper">
          {msg.content}
        </div>
      </div>
    );
  }

  return (
    <div className="group px-4 py-2">
      <div className="max-w-3xl">
        <div className="text-sm text-paper leading-relaxed whitespace-pre-wrap">
          {renderWithCitations(msg.content)}
        </div>

        {msg.sources && msg.sources.length > 0 && (
          <details className="mt-2">
            <summary className="text-xs text-mist cursor-pointer hover:text-paper transition-colors select-none">
              {msg.sources.length} source{msg.sources.length > 1 ? "s" : ""}
            </summary>
            <div className="mt-2 space-y-1.5">
              {msg.sources.map((s: Source, i: number) => {
                const col = colorForDoc(s.doc_id, s.doc_index);
                const available = isAvailable(s.doc_id);
                return (
                  <div
                    key={i}
                    onClick={() => available && s.doc_id && onCite?.(s.doc_id, s.page)}
                    title={!s.doc_id ? "Citation archivée (sans doc_id)" : !available ? "Document supprimé" : undefined}
                    className={`flex gap-2 text-xs text-mist rounded-lg p-2 bg-white/4 ${
                      available ? "cursor-pointer hover:bg-white/8 transition-colors" : "opacity-60"
                    }`}
                    style={{ borderLeft: `3px solid ${col.bg}` }}
                  >
                    <span
                      className="shrink-0 font-bold"
                      style={{ color: col.bg }}
                    >
                      D{s.doc_index + 1} p.{s.page}
                    </span>
                    <span className="line-clamp-2">{s.text}</span>
                  </div>
                );
              })}
            </div>
          </details>
        )}

        <button
          onClick={copy}
          className="mt-1 opacity-0 group-hover:opacity-100 flex items-center gap-1 text-xs text-mist hover:text-paper transition-all"
        >
          {copied ? <Check size={12} className="text-lime" /> : <Copy size={12} />}
          {copied ? "Copié" : "Copier"}
        </button>
      </div>
    </div>
  );
}
