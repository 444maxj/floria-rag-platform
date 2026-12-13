import { AnimatePresence, motion } from "framer-motion";
import { PanelLeft, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DocInfo } from "./lib/api";
import { ChatPanel } from "./components/ChatPanel";
import { Constellation } from "./components/Constellation";
import { PdfViewer } from "./components/PdfViewer";
import { Sidebar } from "./components/Sidebar";
import { useWorkspace } from "./hooks/useWorkspace";
import { initSpot } from "./lib/spot";
import "./index.css";

export default function App() {
  const ws = useWorkspace();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [viewer, setViewer] = useState<{ docId: string; page: number } | null>(null);
  const [activeCitations, setActiveCitations] = useState<{ docId: string; page: number }[]>([]);
  const spotRef = useRef<HTMLDivElement>(null);

  // Close viewer when switching conversation
  useEffect(() => {
    setViewer(null);
    setActiveCitations([]);
  }, [ws.activeId]);

  // Close viewer if the displayed document was deleted
  useEffect(() => {
    if (viewer && !ws.docs.some((d) => d.id === viewer.docId)) {
      setViewer(null);
      setActiveCitations([]);
    }
  }, [viewer, ws.docs]);

  // Spotlight
  useEffect(() => {
    if (spotRef.current) return initSpot(spotRef.current);
  }, []);

  const openPdf = (doc: DocInfo, page = 1) => {
    setViewer({ docId: doc.id, page });
  };

  const handleCite = (docId: string, page: number) => {
    setActiveCitations([{ docId, page }]);
    const doc = ws.docs.find((d) => d.id === docId);
    if (doc) {
      openPdf(doc, page);
    }
  };

  return (
    <div ref={spotRef} className="spot flex h-screen bg-atmos overflow-hidden">
      {/* 3D Background */}
      {ws.docs.length > 0 && (
        <Constellation
          docs={ws.docs}
          activeCitations={activeCitations}
          busy={ws.streaming}
        />
      )}

      {/* Sidebar */}
      <AnimatePresence>
        {sidebarOpen && (
          <motion.div
            key="sidebar"
            initial={{ x: -256 }}
            animate={{ x: 0 }}
            exit={{ x: -256 }}
            transition={{ type: "spring", stiffness: 350, damping: 35 }}
            className="z-10 h-full"
          >
            <Sidebar
              chats={ws.chats}
              activeId={ws.activeId}
              onOpen={ws.open}
              onNew={ws.newChat}
              onDelete={ws.remove}
              onRename={ws.rename}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        {/* Topbar */}
        <div className="flex items-center gap-2 px-3 py-2 border-b border-white/8">
          <button
            onClick={() => setSidebarOpen((v) => !v)}
            className="p-1.5 rounded-lg hover:bg-white/8 text-mist hover:text-paper transition-colors"
          >
            <PanelLeft size={16} />
          </button>
          <span className="text-sm text-mist">
            {ws.activeId
              ? ws.chats.find((c) => c.id === ws.activeId)?.title ?? "Conversation"
              : "RAG Platform"}
          </span>
        </div>

        {/* Chat area + PDF */}
        <div className="flex-1 flex min-h-0">
          {/* Chat */}
          <div className={`flex-1 relative min-w-0 ${viewer ? "max-w-[55%]" : ""}`}>
            {ws.activeId ? (
              <ChatPanel
                docs={ws.docs}
                messages={ws.messages}
                streaming={ws.streaming}
                uploading={ws.uploading}
                onAddFiles={(files) => ws.addFiles(files)}
                onRemoveDoc={ws.removeDocument}
                onSelectDoc={(doc) => openPdf(doc)}
                onSend={ws.send}
                onCite={handleCite}
              />
            ) : (
              <HeroScreen
                onNew={ws.newChat}
                onDrop={(files) => ws.addFiles(files).then(ws.open)}
              />
            )}
          </div>

          {/* PDF drawer */}
          <AnimatePresence>
            {viewer && ws.docs.some((d) => d.id === viewer.docId) && (
              <motion.div
                key="pdf"
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={{ type: "spring", stiffness: 350, damping: 35 }}
                className="w-[45%] border-l border-white/8 relative z-10 bg-obsidian"
              >
                <button
                  onClick={() => setViewer(null)}
                  className="absolute top-2 right-2 z-10 p-1 rounded hover:bg-white/10 text-mist"
                >
                  <X size={14} />
                </button>
                <PdfViewer
                  docs={ws.docs}
                  docId={viewer.docId}
                  page={viewer.page}
                  onChange={(docId, page) => setViewer({ docId, page })}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

function HeroScreen({
  onNew,
  onDrop,
}: {
  onNew: () => void;
  onDrop: (files: File[]) => void;
}) {
  const [drag, setDrag] = useState(false);

  return (
    <div
      className="flex flex-col items-center justify-center h-full gap-6"
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        const files = Array.from(e.dataTransfer.files).filter((f) => f.name.endsWith(".pdf"));
        if (files.length) onDrop(files);
      }}
    >
      <div className="text-center">
        <h1 className="text-3xl font-bold text-bone mb-2">RAG Platform</h1>
        <p className="text-mist text-sm">Analyse documentaire intelligente</p>
      </div>
      <AnimatePresence>
        {drag ? (
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="border-2 border-dashed border-coral rounded-2xl px-16 py-10 text-coral text-sm"
          >
            Déposez vos PDF ici
          </motion.div>
        ) : (
          <motion.button
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            onClick={onNew}
            className="px-6 py-3 rounded-xl bg-coral hover:bg-coral/80 text-white text-sm font-medium transition-colors"
          >
            Nouvelle conversation
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
