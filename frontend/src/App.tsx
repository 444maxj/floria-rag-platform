import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, PanelLeft, X } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { DocInfo, Source } from "./lib/api";
import { ChatPanel } from "./components/ChatPanel";
import { Sidebar } from "./components/Sidebar";
import { useWorkspace } from "./hooks/useWorkspace";
import { colorOf } from "./lib/colors";
import { initSpot } from "./lib/spot";
import "./index.css";

const Constellation = lazy(() =>
  import("./components/Constellation").then((module) => ({ default: module.Constellation }))
);
const PdfViewer = lazy(() =>
  import("./components/PdfViewer").then((module) => ({ default: module.PdfViewer }))
);

export default function App() {
  const ws = useWorkspace();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [viewer, setViewer] = useState<{ docId: string; page: number; highlightText?: string } | null>(null);
  const [focusedCitation, setFocusedCitation] = useState<{ docId: string; page: number } | null>(null);
  const spotRef = useRef<HTMLDivElement>(null);

  // Close viewer when switching conversation
  useEffect(() => {
    setViewer(null);
    setFocusedCitation(null);
  }, [ws.activeId]);

  // Close viewer if the displayed document was deleted
  useEffect(() => {
    if (viewer && !ws.docs.some((d) => d.id === viewer.docId)) {
      setViewer(null);
    }
    if (focusedCitation && !ws.docs.some((d) => d.id === focusedCitation.docId)) {
      setFocusedCitation(null);
    }
  }, [viewer, focusedCitation, ws.docs]);

  // Spotlight
  useEffect(() => {
    if (spotRef.current) return initSpot(spotRef.current);
  }, []);

  const openPdf = (doc: DocInfo, page = 1, highlightText?: string) => {
    setViewer({ docId: doc.id, page, highlightText });
    setFocusedCitation({ docId: doc.id, page });
  };

  const handleCite = (docId: string, page: number, highlightText?: string) => {
    setFocusedCitation({ docId, page });
    const doc = ws.docs.find((d) => d.id === docId);
    if (doc) {
      openPdf(doc, page, highlightText);
    }
  };

  // Deduplicated sources from latest assistant message for Constellation panel
  const latestSources = useMemo(() => {
    const last = [...ws.messages].reverse().find((m) => m.role === "assistant");
    if (!last?.sources) return [];
    const seen = new Set<string>();
    const list: Source[] = [];
    for (const s of last.sources) {
      const key = `${s.doc_id ?? s.doc_index}:${s.page}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push(s);
      }
    }
    return list;
  }, [ws.messages]);

  const activeCitations = useMemo(() => {
    if (focusedCitation) return [focusedCitation];
    return latestSources
      .filter((s): s is Source & { doc_id: string } => Boolean(s.doc_id))
      .map((s) => ({ docId: s.doc_id, page: s.page }));
  }, [focusedCitation, latestSources]);

  const activeTitle = ws.activeId
    ? ws.chats.find((c) => c.id === ws.activeId)?.title ?? "Nouvelle discussion"
    : "Floria";

  const showPdf = Boolean(viewer && ws.docs.some((d) => d.id === viewer.docId));

  return (
    <div ref={spotRef} className="spot flex h-screen p-4 gap-4 overflow-hidden">
      {/* Left: Sidebar */}
      <AnimatePresence>
        {sidebarOpen && (
          <motion.div
            key="sidebar"
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ type: "spring", stiffness: 350, damping: 35 }}
            className="h-full"
          >
            <Sidebar
              chats={ws.chats}
              activeId={ws.activeId}
              docs={ws.docs}
              uploading={ws.uploading}
              uploadError={ws.uploadError}
              onOpen={ws.open}
              onNew={ws.newChat}
              onDelete={ws.remove}
              onRename={ws.rename}
              onAddFiles={(files) => ws.addFiles(files)}
              onRemoveDoc={ws.removeDocument}
              onSelectDoc={(doc) => openPdf(doc)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Center: Chat or Hero */}
      <div className="flex-1 min-w-0 h-full">
        {ws.activeId ? (
          <ChatPanel
            title={activeTitle}
            docs={ws.docs}
            messages={ws.messages}
            streaming={ws.streaming}
            onToggleSidebar={() => setSidebarOpen((v) => !v)}
            onAddFiles={(files) => ws.addFiles(files)}
            onSend={ws.send}
            onCite={handleCite}
          />
        ) : (
          <HeroScreen
            showSidebarToggle={!sidebarOpen}
            onToggleSidebar={() => setSidebarOpen(true)}
            onNew={ws.newChat}
            onDrop={(files) => ws.addFiles(files).then(ws.open)}
          />
        )}
      </div>

      {/* Right: Constellation des sources OR PdfViewer */}
      <aside
        className={`glass flex flex-col h-full shrink-0 rounded-2xl overflow-hidden transition-all duration-300 ${
          showPdf ? "w-[44%]" : "w-72 xl:w-80"
        }`}
      >
        {showPdf && viewer ? (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10">
              <button
                onClick={() => setViewer(null)}
                className="inline-flex items-center gap-1.5 text-xs text-paper hover:text-bone cursor-pointer"
              >
                <ArrowLeft size={14} /> Constellation
              </button>
              <button
                onClick={() => setViewer(null)}
                className="p-1 rounded hover:bg-white/10 text-mist cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <Suspense fallback={<div className="h-full shimmer" />}>
                <PdfViewer
                  docs={ws.docs}
                  docId={viewer.docId}
                  page={viewer.page}
                  highlightText={viewer.highlightText}
                  onChange={(docId, page) =>
                    setViewer((prev) => ({
                      docId,
                      page,
                      highlightText:
                        prev?.docId === docId && prev.page === page ? prev.highlightText : undefined,
                    }))
                  }
                />
              </Suspense>
            </div>
          </div>
        ) : (
          <div className="flex flex-col h-full p-4">
            <h3 className="text-base font-bold text-bone">Constellation des sources</h3>

            <div className="my-auto py-2">
              <Suspense fallback={<div className="h-72 shimmer rounded-xl" />}>
                <Constellation
                  docs={ws.docs}
                  sources={latestSources}
                  activeCitations={activeCitations}
                  busy={ws.streaming || ws.uploading}
                  onSelectSource={handleCite}
                />
              </Suspense>

              {/* Cited pages list */}
              <div className="mt-4 space-y-1.5 px-1">
                {latestSources.map((s, i) => {
                  const doc = s.doc_id ? ws.docs.find((d) => d.id === s.doc_id) : undefined;
                  const idx = doc ? ws.docs.findIndex((d) => d.id === doc.id) : s.doc_index;
                  const col = colorOf(idx >= 0 ? idx : i);
                  return (
                    <button
                      key={`${s.doc_id ?? s.doc_index}-${s.page}-${i}`}
                      disabled={!doc}
                      onClick={() => doc && openPdf(doc, s.page, s.highlight ?? s.text)}
                      title={doc ? `${doc.name}, page ${s.page}` : "Document non disponible"}
                      className="block w-full text-left text-xs font-medium hover:underline disabled:opacity-45 disabled:no-underline disabled:cursor-not-allowed cursor-pointer"
                      style={{ color: col.bg }}
                    >
                      D{s.doc_index + 1} · page {s.page} citée
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="text-[11px] text-mist mt-auto">
              llama3.2 en local, recherche hybride
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}

function HeroScreen({
  showSidebarToggle,
  onToggleSidebar,
  onNew,
  onDrop,
}: {
  showSidebarToggle: boolean;
  onToggleSidebar: () => void;
  onNew: () => void;
  onDrop: (files: File[]) => void;
}) {
  const [drag, setDrag] = useState(false);

  return (
    <div
      className="glass relative flex flex-col items-center justify-center h-full gap-6 rounded-2xl p-8"
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        const files = Array.from(e.dataTransfer.files).filter((f) =>
          f.name.toLowerCase().endsWith(".pdf")
        );
        if (files.length) onDrop(files);
      }}
    >
      {showSidebarToggle && (
        <button
          onClick={onToggleSidebar}
          className="absolute top-4 left-4 p-1.5 rounded-lg hover:bg-white/8 text-mist hover:text-bone cursor-pointer"
        >
          <PanelLeft size={16} />
        </button>
      )}
      <div className="flex flex-col items-center text-center gap-3">
        <img src="/floria.svg" alt="Floria" className="w-14 h-14 rounded-2xl shadow-xl" />
        <h1 className="text-3xl font-bold text-bone">Floria</h1>
        <p className="text-mist text-sm">
          Analyse documentaire intelligente en local, recherche hybride
        </p>
      </div>
      <AnimatePresence>
        {drag ? (
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="border-2 border-dashed border-lime rounded-2xl px-16 py-10 text-lime text-sm font-medium"
          >
            Déposez vos PDF ici
          </motion.div>
        ) : (
          <motion.button
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            onClick={onNew}
            className="irid-btn px-6 py-3 rounded-xl text-sm font-semibold cursor-pointer"
          >
            Nouvelle discussion
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
