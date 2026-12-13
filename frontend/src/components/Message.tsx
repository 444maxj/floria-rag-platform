import { useState } from "react";
import ReactMarkdown from "react-markdown";
import { Copy, Check, ExternalLink } from "lucide-react";
import type { DocInfo, Msg, Source } from "../lib/api";
import { colorOf } from "../lib/colors";

// Match [D1 p.12], [D1, p.12], [D1 p. 12]
const CITE_RE = /\[D(\d+)[,\s]+p\.?\s*(\d+)\]/g;

const STOP = new Set([
  "les", "des", "une", "pour", "avec", "dans", "par", "sur", "est", "sont",
  "quel", "quelle", "quels", "quelles", "comment", "pourquoi", "quand", "qui",
  "que", "quoi", "dont", "cette", "cet", "ces", "son", "ses", "leur", "leurs",
  "the", "and", "for", "with", "what", "which", "when", "where", "how",
]);

const foldTokens = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .match(/[a-z0-9]+/g) ?? [];

function pickHighlightParts(
  text: string,
  explicitHighlight?: string,
  question?: string,
  answer?: string
): { before: string; match: string; after: string } {
  const clean = text.trim();
  if (!clean) return { before: "", match: "", after: "" };

  // 1. Prefer backend-computed highlight sentence if present inside excerpt
  if (explicitHighlight) {
    const hl = explicitHighlight.trim();
    const directIdx = clean.indexOf(hl);
    if (directIdx !== -1) {
      return {
        before: clean.slice(0, directIdx),
        match: clean.slice(directIdx, directIdx + hl.length),
        after: clean.slice(directIdx + hl.length),
      };
    }
    const lowerIdx = clean.toLowerCase().indexOf(hl.toLowerCase());
    if (lowerIdx !== -1) {
      return {
        before: clean.slice(0, lowerIdx),
        match: clean.slice(lowerIdx, lowerIdx + hl.length),
        after: clean.slice(lowerIdx + hl.length),
      };
    }
  }

  // 2. Fallback for archived messages without explicitHighlight: score sentences against Q + A
  const terms = new Set(
    [...foldTokens(question ?? ""), ...foldTokens((answer ?? "").replace(CITE_RE, " "))].filter(
      (t) => (t.length >= 3 || /^\d+$/.test(t)) && !STOP.has(t)
    )
  );

  const segments: { start: number; end: number; text: string; score: number }[] = [];
  const segRe = /[^\n.!?]+(?:[.!?]+|$)/g;
  let m: RegExpExecArray | null;
  while ((m = segRe.exec(clean)) !== null) {
    const seg = m[0].trim();
    if (seg.length < 8) continue;
    const offset = m.index + m[0].indexOf(seg);
    const segToks = foldTokens(seg);
    let score = 0;
    for (const t of segToks) {
      if (terms.has(t)) score += /^\d+$/.test(t) ? 2 : 1;
    }
    segments.push({ start: offset, end: offset + seg.length, text: seg, score });
  }

  if (segments.length > 0) {
    let best = segments[0];
    for (const s of segments) {
      if (s.score > best.score) best = s;
    }
    if (best.score > 0 || explicitHighlight) {
      return {
        before: clean.slice(0, best.start),
        match: clean.slice(best.start, best.end),
        after: clean.slice(best.end),
      };
    }
  }

  const cut = Math.min(clean.length, 110);
  return { before: "", match: clean.slice(0, cut), after: clean.slice(cut) };
}

interface Props {
  msg: Msg;
  docs: DocInfo[];
  question?: string;
  isLatestAssistant?: boolean;
  onCite?: (docId: string, page: number, highlightText?: string) => void;
}

export function Message({
  msg,
  docs,
  question,
  isLatestAssistant = false,
  onCite,
}: Props) {
  const [copied, setCopied] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(
    isLatestAssistant ? 0 : null
  );

  // Resolve D1, D2... strictly via doc_id recorded on this message's sources (never by array position)
  const sourceForLabel = (docNum: number): Source | undefined =>
    msg.sources?.find((s) => s.doc_index === docNum - 1);

  const isAvailable = (docId?: string): docId is string =>
    Boolean(docId && docs.some((d) => d.id === docId));

  const colorForDoc = (docId?: string, fallbackIndex = 0) => {
    const idx = docId ? docs.findIndex((d) => d.id === docId) : -1;
    return colorOf(idx >= 0 ? idx : fallbackIndex);
  };

  // Deduplicated pills from sources
  const uniqueSources: Source[] = [];
  if (msg.sources) {
    const seen = new Set<string>();
    for (const s of msg.sources) {
      const k = `${s.doc_id ?? s.doc_index}:${s.page}`;
      if (!seen.has(k)) {
        seen.add(k);
        uniqueSources.push(s);
      }
    }
  }

  const activeSource =
    selectedIdx !== null && uniqueSources[selectedIdx]
      ? uniqueSources[selectedIdx]
      : isLatestAssistant && uniqueSources.length > 0
        ? uniqueSources[0]
        : null;

  const activeParts = activeSource
    ? pickHighlightParts(activeSource.text, activeSource.highlight, question, msg.content)
    : null;

  const targetHighlight = (src?: Source) =>
    src?.highlight || (src ? pickHighlightParts(src.text, undefined, question, msg.content).match : undefined);

  // Convert [D1 p.3] citations to markdown links #cite-1-3 so ReactMarkdown renders formatting + interactive badges
  const markdownWithCiteLinks = msg.content.replace(
    CITE_RE,
    (_, d, p) => `[D${d} p.${p}](#cite-${d}-${p})`
  );

  const copy = () => {
    navigator.clipboard.writeText(msg.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (msg.role === "user") {
    return (
      <div className="flex justify-end py-1">
        <div className="irid-mark max-w-[82%] rounded-2xl px-4 py-2.5 text-sm font-medium shadow-md">
          {msg.content}
        </div>
      </div>
    );
  }

  return (
    <div className="group py-2 space-y-3">
      <div className="text-sm text-bone leading-relaxed space-y-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 [&_strong]:text-white [&_strong]:font-semibold">
        <ReactMarkdown
          components={{
            a: ({ href, children }) => {
              const match = /^#cite-(\d+)-(\d+)$/.exec(href ?? "");
              if (!match) {
                return (
                  <a href={href} target="_blank" rel="noreferrer" className="text-lime underline">
                    {children}
                  </a>
                );
              }
              const docNum = parseInt(match[1], 10);
              const page = parseInt(match[2], 10);
              const src =
                msg.sources?.find((s) => s.doc_index === docNum - 1 && s.page === page) ??
                sourceForLabel(docNum);
              const docId = src?.doc_id;
              const available = isAvailable(docId);
              const col = colorForDoc(docId, docNum - 1);
              const title = available
                ? `Ouvrir à la page ${page}`
                : docId
                  ? "Document supprimé"
                  : "Citation archivée (ancien format sans doc_id)";
              return (
                <button
                  type="button"
                  disabled={!available}
                  onClick={() => available && onCite?.(docId, page, targetHighlight(src))}
                  title={title}
                  className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-mono font-semibold mx-0.5 cursor-pointer hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
                  style={{ background: col.bg + "26", color: col.bg, border: `1px solid ${col.bg}55` }}
                >
                  {children}
                </button>
              );
            },
          }}
        >
          {markdownWithCiteLinks}
        </ReactMarkdown>
      </div>

      {/* Pill buttons: D1 p.3, D2 p.7 ... */}
      {uniqueSources.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {uniqueSources.map((s, i) => {
            const available = isAvailable(s.doc_id);
            const active = activeSource === s;
            const col = colorForDoc(s.doc_id, s.doc_index);
            const title = available
              ? `${s.doc_name}, page ${s.page}`
              : s.doc_id
                ? "Document supprimé"
                : "Citation archivée (sans doc_id)";
            return (
              <button
                key={`${s.doc_id ?? s.doc_index}-${s.page}-${i}`}
                disabled={!available && !s.text}
                title={title}
                onClick={() => {
                  setSelectedIdx(i);
                  if (available && s.doc_id) onCite?.(s.doc_id, s.page, targetHighlight(s));
                }}
                className={`px-3 py-1 rounded-lg text-xs font-medium border transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  active
                    ? "bg-white/15 text-bone border-white/40"
                    : "bg-graphite/80 text-paper border-white/12 hover:border-white/30"
                }`}
                style={active ? { borderColor: col.bg } : undefined}
              >
                D{s.doc_index + 1} p.{s.page}
              </button>
            );
          })}
        </div>
      )}

      {/* White highlighted excerpt preview card */}
      {activeSource && activeParts && (
        <div
          key={`${activeSource.doc_id ?? activeSource.doc_index}-${activeSource.page}`}
          className="rounded-xl bg-[#f6f5ff] text-[#14122a] p-4 shadow-xl space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold">
              {activeSource.doc_name}, page {activeSource.page}
            </span>
            {isAvailable(activeSource.doc_id) ? (
              <button
                onClick={() =>
                  onCite?.(activeSource.doc_id!, activeSource.page, targetHighlight(activeSource))
                }
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5b4bb0] hover:underline cursor-pointer"
              >
                Ouvrir PDF <ExternalLink size={11} />
              </button>
            ) : (
              <span className="text-[11px] text-[#6b6e75]">
                {activeSource.doc_id ? "Document supprimé" : "Citation archivée"}
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-[#252242]">
            {activeParts.before}
            {activeParts.match && (
              <span className="irid-highlight font-medium">{activeParts.match}</span>
            )}
            {activeParts.after}
          </p>
        </div>
      )}

      {msg.content && (
        <button
          onClick={copy}
          className="opacity-0 group-hover:opacity-100 flex items-center gap-1 text-xs text-mist hover:text-paper transition-all cursor-pointer"
        >
          {copied ? <Check size={12} className="text-lime" /> : <Copy size={12} />}
          {copied ? "Copié" : "Copier"}
        </button>
      )}
    </div>
  );
}
