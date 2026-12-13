import { useState, useCallback, useEffect, useRef } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import type { DocInfo } from "../lib/api";
import { colorOf } from "../lib/colors";
import { docFileUrl } from "../lib/api";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

const normalizeText = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

interface Props {
  docs: DocInfo[];
  docId: string;
  page: number;
  highlightText?: string;
  onChange: (docId: string, page: number) => void;
}

export function PdfViewer({ docs, docId, page, highlightText, onChange }: Props) {
  const [numPages, setNumPages] = useState<number>(0);
  const [scale, setScale] = useState(1.0);
  const [textLayerTick, setTextLayerTick] = useState(0);
  const pageWrapRef = useRef<HTMLDivElement>(null);

  // Resolve strictly by docId, never by positional index
  const doc = docs.find((d) => d.id === docId);

  useEffect(() => {
    setNumPages(0);
  }, [docId]);

  const onDocLoad = useCallback(({ numPages }: { numPages: number }) => {
    setNumPages(numPages);
  }, []);

  const applyHighlight = useCallback(() => {
    const wrap = pageWrapRef.current;
    if (!wrap) return;
    const spans = Array.from(
      wrap.querySelectorAll<HTMLSpanElement>(".react-pdf__Page__textContent span")
    );
    for (const sp of spans) sp.classList.remove("pdf-cite-hl");
    if (!highlightText || spans.length === 0) return;

    const q = normalizeText(highlightText);
    const words = q.split(" ").filter((w) => w.length >= 2);
    if (words.length === 0) return;

    const indexed: { el: HTMLSpanElement; start: number; end: number }[] = [];
    let pageStr = "";
    for (const el of spans) {
      const t = normalizeText(el.textContent ?? "");
      if (!t) continue;
      const start = pageStr ? pageStr.length + 1 : 0;
      pageStr = pageStr ? `${pageStr} ${t}` : t;
      indexed.push({ el, start, end: pageStr.length });
    }
    if (!pageStr) return;

    let matchStart = -1;
    let matchEnd = -1;

    // Try finding a reliable multi-word anchor from the cited passage
    for (const win of [6, 4, 3, 2]) {
      if (words.length < win) continue;
      for (let i = 0; i <= words.length - win; i++) {
        const anchor = words.slice(i, i + win).join(" ");
        const idx = pageStr.indexOf(anchor);
        if (idx !== -1) {
          matchStart = idx;
          matchEnd = idx + anchor.length;
          break;
        }
      }
      if (matchStart !== -1) break;
    }

    if (matchStart === -1) return;

    // Extend end to the latest matching anchor from the same passage within window
    for (const win of [5, 3]) {
      if (words.length < win) continue;
      for (let i = words.length - win; i >= 0; i--) {
        const anchor = words.slice(i, i + win).join(" ");
        const idx = pageStr.indexOf(anchor, matchStart);
        if (idx !== -1 && idx - matchStart <= q.length * 1.4) {
          matchEnd = Math.max(matchEnd, idx + anchor.length);
          break;
        }
      }
    }

    let firstEl: HTMLSpanElement | null = null;
    for (const item of indexed) {
      if (item.end >= matchStart && item.start <= matchEnd) {
        item.el.classList.add("pdf-cite-hl");
        if (!firstEl) firstEl = item.el;
      }
    }
    firstEl?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightText]);

  useEffect(() => {
    applyHighlight();
    const timer = window.setTimeout(applyHighlight, 90);
    return () => window.clearTimeout(timer);
  }, [applyHighlight, docId, page, scale, textLayerTick]);

  if (!doc) return null;

  const safePage = numPages > 0 ? Math.min(Math.max(1, page), numPages) : Math.max(1, page);

  return (
    <div className="flex flex-col h-full bg-obsidian">
      {/* Tabs */}
      {docs.length > 1 && (
        <div className="flex gap-1 px-2 pt-2 border-b border-white/8 overflow-x-auto">
          {docs.map((d, i) => {
            const col = colorOf(i);
            const active = d.id === docId;
            return (
              <button
                key={d.id}
                onClick={() => onChange(d.id, 1)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-t-lg text-xs font-medium shrink-0 transition-colors cursor-pointer
                  ${active ? "bg-graphite text-bone" : "text-mist hover:text-paper"}`}
                style={active ? { borderBottom: `2px solid ${col.bg}` } : {}}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full"
                  style={{ background: col.bg }}
                />
                <span className="max-w-[100px] truncate">{d.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Controls */}
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-white/8 text-xs text-mist">
        <button onClick={() => onChange(docId, Math.max(1, safePage - 1))} disabled={safePage <= 1}>
          <ChevronLeft size={14} />
        </button>
        <span>{safePage} / {numPages || "…"}</span>
        <button onClick={() => onChange(docId, Math.min(numPages || safePage, safePage + 1))} disabled={numPages > 0 && safePage >= numPages}>
          <ChevronRight size={14} />
        </button>
        <div className="flex-1" />
        <button onClick={() => setScale((s) => Math.max(0.5, s - 0.2))}><ZoomOut size={14} /></button>
        <span>{Math.round(scale * 100)}%</span>
        <button onClick={() => setScale((s) => Math.min(2.5, s + 0.2))}><ZoomIn size={14} /></button>
      </div>

      {/* PDF */}
      <div ref={pageWrapRef} className="flex-1 overflow-auto flex justify-center p-4">
        <Document
          key={doc.id}
          file={docFileUrl(doc.id)}
          onLoadSuccess={onDocLoad}
          loading={<div className="shimmer w-[500px] h-[700px]" />}
        >
          <Page
            pageNumber={safePage}
            scale={scale}
            renderTextLayer
            renderAnnotationLayer
            onRenderTextLayerSuccess={() => setTextLayerTick((t) => t + 1)}
          />
        </Document>
      </div>
    </div>
  );
}
