import { useState, useCallback } from "react";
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
  initialDocIndex?: number;
  initialPage?: number;
}

export function PdfViewer({ docs, initialDocIndex = 0, initialPage = 1 }: Props) {
  const [activeDoc, setActiveDoc] = useState(initialDocIndex);
  const [page, setPage] = useState(initialPage);
  const [numPages, setNumPages] = useState<number>(0);
  const [scale, setScale] = useState(1.0);

  const doc = docs[activeDoc];

  const onDocLoad = useCallback(({ numPages }: { numPages: number }) => {
    setNumPages(numPages);
    setPage(1);
  }, []);

  if (!doc) return null;

  return (
    <div className="flex flex-col h-full bg-obsidian">
      {/* Tabs */}
      {docs.length > 1 && (
        <div className="flex gap-1 px-2 pt-2 border-b border-white/8 overflow-x-auto">
          {docs.map((d, i) => {
            const col = colorOf(i);
            return (
              <button
                key={d.id}
                onClick={() => { setActiveDoc(i); setPage(1); }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-t-lg text-xs font-medium shrink-0 transition-colors
                  ${i === activeDoc ? "bg-graphite text-bone" : "text-mist hover:text-paper"}`}
                style={i === activeDoc ? { borderBottom: `2px solid ${col.bg}` } : {}}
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
        <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
          <ChevronLeft size={14} />
        </button>
        <span>{page} / {numPages || "…"}</span>
        <button onClick={() => setPage((p) => Math.min(numPages, p + 1))} disabled={page >= numPages}>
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
          file={docFileUrl(doc.id)}
          onLoadSuccess={onDocLoad}
          loading={<div className="shimmer w-[500px] h-[700px]" />}
        >
          <Page
            pageNumber={page}
            scale={scale}
            renderTextLayer
            renderAnnotationLayer
          />
        </Document>
      </div>
    </div>
  );
}
