import { useState, useCallback, useEffect } from "react";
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

interface Props {
  docs: DocInfo[];
  docId: string;
  page: number;
  onChange: (docId: string, page: number) => void;
}

export function PdfViewer({ docs, docId, page, onChange }: Props) {
  const [numPages, setNumPages] = useState<number>(0);
  const [scale, setScale] = useState(1.0);

  // Resolve strictly by docId, never by positional index
  const doc = docs.find((d) => d.id === docId);

  useEffect(() => {
    setNumPages(0);
  }, [docId]);

  const onDocLoad = useCallback(({ numPages }: { numPages: number }) => {
    setNumPages(numPages);
  }, []);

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
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-t-lg text-xs font-medium shrink-0 transition-colors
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
      <div className="flex-1 overflow-auto flex justify-center p-4">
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
          />
        </Document>
      </div>
    </div>
  );
}
