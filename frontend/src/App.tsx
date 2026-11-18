import React, { useState, useEffect } from "react";
import { Upload, FileText, Sun, Moon, ArrowLeft, Loader2, Sparkles } from "lucide-react";
import { uploadDocument, listDocuments, getPdfUrl, type DocumentInfo } from "./lib/api";
import { useChat } from "./hooks/useChat";
import { ChatPanel } from "./components/ChatPanel";
import { PdfViewer } from "./components/PdfViewer";

export function App() {
  const [documents, setDocuments] = useState<DocumentInfo[]>([]);
  const [activeDoc, setActiveDoc] = useState<DocumentInfo | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  const { messages, isStreaming, error: chatError, sendMessage, clearChat } = useChat(
    activeDoc ? activeDoc.id : null
  );

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [darkMode]);

  const loadDocuments = async () => {
    try {
      const docs = await listDocuments();
      setDocuments(docs);
    } catch {
      // Backend may be starting
    }
  };

  useEffect(() => {
    loadDocuments();
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.type !== "application/pdf") {
      setUploadError("Seuls les fichiers PDF sont acceptés.");
      return;
    }

    setIsUploading(true);
    setUploadError(null);

    try {
      const doc = await uploadDocument(file);
      setDocuments((prev) => [doc, ...prev]);
      setActiveDoc(doc);
      setCurrentPage(1);
      clearChat();
    } catch (err: any) {
      setUploadError(err.message || "Erreur lors de l'upload et de l'indexation.");
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      {/* Top Navigation Bar */}
      <header className="h-14 border-b border-zinc-200 dark:border-zinc-800 px-4 flex items-center justify-between bg-white dark:bg-zinc-900 z-20 shrink-0">
        <div className="flex items-center gap-3">
          {activeDoc && (
            <button
              onClick={() => setActiveDoc(null)}
              className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400 cursor-pointer"
              title="Retour aux documents"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-blue-600 text-white">
              <Sparkles className="w-4 h-4" />
            </div>
            <span className="font-bold text-base tracking-tight">RAG Platform</span>
          </div>

          {activeDoc && (
            <div className="flex items-center gap-1.5 ml-4 px-2.5 py-1 rounded-md bg-zinc-100 dark:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300">
              <FileText className="w-3.5 h-3.5 text-blue-500" />
              <span className="max-w-xs truncate">{activeDoc.name}</span>
              {activeDoc.pages && (
                <span className="text-zinc-400">({activeDoc.pages} pages)</span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setDarkMode(!darkMode)}
            className="p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400 transition-colors cursor-pointer"
            title="Basculer le thème"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4 text-zinc-600" />}
          </button>
        </div>
      </header>

      {/* Main Body */}
      <main className="flex-1 overflow-hidden">
        {!activeDoc ? (
          /* Welcome & Upload Screen */
          <div className="h-full flex flex-col items-center justify-center p-6 max-w-xl mx-auto text-center">
            <div className="w-16 h-16 rounded-2xl bg-blue-50 dark:bg-blue-950/50 flex items-center justify-center text-blue-600 mb-4 shadow-sm">
              <FileText className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold mb-2">Analyse Documentaire Intelligente</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-8 max-w-md">
              Téléversez un document PDF pour poser des questions en langage naturel, avec réponses sourcées et synchronisation de pages.
            </p>

            {/* Upload Box */}
            <label className="w-full border-2 border-dashed border-zinc-300 dark:border-zinc-700 hover:border-blue-500 dark:hover:border-blue-500 rounded-2xl p-8 flex flex-col items-center justify-center cursor-pointer transition-colors bg-zinc-50/50 dark:bg-zinc-900/50">
              <input
                type="file"
                accept="application/pdf"
                onChange={handleFileUpload}
                disabled={isUploading}
                className="hidden"
              />
              {isUploading ? (
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                  <span className="text-sm font-medium">Indexation et vectorisation du PDF...</span>
                </div>
              ) : (
                <>
                  <Upload className="w-8 h-8 text-zinc-400 mb-2" />
                  <span className="text-sm font-semibold">Cliquez pour téléverser un PDF</span>
                  <span className="text-xs text-zinc-400 mt-1">Format PDF uniquement (max 50 Mo)</span>
                </>
              )}
            </label>

            {uploadError && (
              <p className="mt-4 text-xs text-red-500 bg-red-50 dark:bg-red-950/40 p-2.5 rounded-lg border border-red-200 dark:border-red-900">
                {uploadError}
              </p>
            )}

            {/* Recent Documents list */}
            {documents.length > 0 && (
              <div className="w-full mt-8 text-left">
                <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">
                  Documents récents
                </h3>
                <div className="space-y-1.5">
                  {documents.map((doc) => (
                    <button
                      key={doc.id}
                      onClick={() => {
                        setActiveDoc(doc);
                        setCurrentPage(1);
                        clearChat();
                      }}
                      className="w-full flex items-center justify-between p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 transition-colors text-xs cursor-pointer"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <FileText className="w-4 h-4 text-blue-500 shrink-0" />
                        <span className="font-medium truncate">{doc.name}</span>
                      </div>
                      <span className="text-blue-600 font-semibold shrink-0">Ouvrir</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Split Layout: Left Chat, Right PDF */
          <div className="flex h-full w-full">
            <div className="w-1/2 h-full">
              <ChatPanel
                messages={messages}
                isStreaming={isStreaming}
                error={chatError}
                onSendMessage={sendMessage}
                onClearChat={clearChat}
                onPageClick={(p) => setCurrentPage(p)}
              />
            </div>
            <div className="w-1/2 h-full">
              <PdfViewer
                url={getPdfUrl(activeDoc.id)}
                currentPage={currentPage}
                onPageChange={(p) => setCurrentPage(p)}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
