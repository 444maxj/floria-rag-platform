import { useState } from "react";
import { Copy, Check } from "lucide-react";
import type { Msg, Source } from "../lib/api";
import { colorOf } from "../lib/colors";

// Parse [D1 p.12] style citations
const CITE_RE = /\[D(\d+)\s+p\.(\d+)\]/g;

function parseCitations(text: string, onCite: (di: number, page: number) => void) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  CITE_RE.lastIndex = 0;
  while ((m = CITE_RE.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const di = parseInt(m[1]) - 1;
    const page = parseInt(m[2]);
    const col = colorOf(di);
    parts.push(
      <button
        key={m.index}
        onClick={() => onCite(di, page)}
        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-xs font-mono font-bold mx-0.5 cursor-pointer hover:opacity-80 transition-opacity"
        style={{ background: col.bg + "33", color: col.bg, border: `1px solid ${col.bg}55` }}
      >
        {m[0]}
      </button>
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

interface Props {
  msg: Msg;
  onCite?: (docIndex: number, page: number) => void;
}

export function Message({ msg, onCite }: Props) {
  const [copied, setCopied] = useState(false);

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
          {parseCitations(msg.content, (di, page) => onCite?.(di, page))}
        </div>

        {msg.sources && msg.sources.length > 0 && (
          <details className="mt-2">
            <summary className="text-xs text-mist cursor-pointer hover:text-paper transition-colors select-none">
              {msg.sources.length} source{msg.sources.length > 1 ? "s" : ""}
            </summary>
            <div className="mt-2 space-y-1.5">
              {msg.sources.map((s: Source, i: number) => {
                const col = colorOf(s.doc_index);
                return (
                  <div
                    key={i}
                    className="flex gap-2 text-xs text-mist rounded-lg p-2 bg-white/4"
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
