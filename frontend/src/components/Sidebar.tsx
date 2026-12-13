import { AnimatePresence, motion } from "framer-motion";
import { Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import type { ChatSummary, DocInfo } from "../lib/api";
import { colorOf } from "../lib/colors";

interface Props {
  chats: ChatSummary[];
  activeId: string | null;
  docs: DocInfo[];
  uploading: boolean;
  uploadError?: string;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onAddFiles: (files: File[]) => void;
  onRemoveDoc: (id: string) => void;
  onSelectDoc: (doc: DocInfo) => void;
}

function groupChats(chats: ChatSummary[]) {
  const now = Date.now() / 1000;
  const today: ChatSummary[] = [];
  const week: ChatSummary[] = [];
  const older: ChatSummary[] = [];
  for (const c of chats) {
    const diff = now - c.updated_at;
    if (diff < 86400) today.push(c);
    else if (diff < 7 * 86400) week.push(c);
    else older.push(c);
  }
  return { today, week, older };
}

function ChatItem({
  chat, active, onOpen, onDelete, onRename,
}: {
  chat: ChatSummary;
  active: boolean;
  onOpen: () => void;
  onDelete: () => void;
  onRename: (t: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(chat.title);
  const ref = useRef<HTMLInputElement>(null);

  const commit = () => {
    setEditing(false);
    if (draft.trim() && draft !== chat.title) onRename(draft.trim());
    else setDraft(chat.title);
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -12 }}
      className={`group relative flex items-center gap-2 px-2.5 py-2 rounded-lg cursor-pointer select-none
        ${active ? "bg-white/10 text-bone font-medium" : "text-paper/85 hover:bg-white/5"} transition-colors`}
      onClick={onOpen}
      onDoubleClick={() => {
        setEditing(true);
        setTimeout(() => ref.current?.select(), 50);
      }}
    >
      {active && (
        <motion.div
          layoutId="active-bar"
          className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded bg-lime"
          transition={{ type: "spring", stiffness: 400, damping: 35 }}
        />
      )}
      {editing ? (
        <input
          ref={ref}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          className="flex-1 bg-transparent text-sm text-bone outline-none"
          onClick={(e) => e.stopPropagation()}
          autoFocus
        />
      ) : (
        <span className="flex-1 text-sm truncate">{chat.title}</span>
      )}
      <button
        className="opacity-0 group-hover:opacity-100 p-1 rounded hover:text-coral transition-opacity"
        onClick={(e) => { e.stopPropagation(); onDelete(); }}
        title="Supprimer la discussion"
      >
        <Trash2 size={12} />
      </button>
    </motion.div>
  );
}

export function Sidebar({
  chats, activeId, docs, uploading, uploadError,
  onOpen, onNew, onDelete, onRename, onAddFiles, onRemoveDoc, onSelectDoc,
}: Props) {
  const groups = groupChats(chats);
  const fileRef = useRef<HTMLInputElement>(null);

  const renderGroup = (label: string, items: ChatSummary[]) =>
    items.length > 0 && (
      <div key={label} className="mb-2">
        <p className="text-xs text-mist font-medium px-2 py-1 mt-2">{label}</p>
        <AnimatePresence>
          {items.map((c) => (
            <ChatItem
              key={c.id}
              chat={c}
              active={c.id === activeId}
              onOpen={() => onOpen(c.id)}
              onDelete={() => onDelete(c.id)}
              onRename={(t) => onRename(c.id, t)}
            />
          ))}
        </AnimatePresence>
      </div>
    );

  return (
    <aside className="glass flex flex-col h-full w-64 shrink-0 rounded-2xl p-4 gap-3">
      <div>
        <h1 className="text-base font-bold text-bone mb-3">Floria</h1>
        <button
          onClick={onNew}
          className="irid-btn w-full py-2.5 px-4 rounded-xl text-sm font-semibold text-center cursor-pointer"
        >
          Nouvelle discussion
        </button>
      </div>

      {/* Historique des discussions */}
      <div className="flex-1 overflow-y-auto -mx-1 px-1 min-h-0">
        {chats.length === 0 && (
          <p className="text-xs text-mist px-2 py-4">Aucune discussion</p>
        )}
        {renderGroup("Aujourd'hui", groups.today)}
        {renderGroup("7 derniers jours", groups.week)}
        {renderGroup("Plus ancien", groups.older)}
      </div>

      {/* Documents de la discussion active */}
      <div className="border-t border-white/10 pt-3 flex flex-col gap-2">
        <p className="text-xs text-mist font-medium">Documents</p>

        <div className="space-y-1.5 max-h-36 overflow-y-auto">
          <AnimatePresence>
            {docs.map((doc, i) => {
              const col = colorOf(i);
              return (
                <motion.div
                  key={doc.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  onClick={() => onSelectDoc(doc)}
                  className="group flex items-center gap-1.5 text-xs cursor-pointer rounded-lg px-2 py-1 hover:bg-white/5 transition-colors"
                >
                  <span className="font-semibold truncate flex-1" style={{ color: col.bg }}>
                    D{i + 1} · {doc.name}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveDoc(doc.id);
                    }}
                    title="Supprimer ce document"
                    className="opacity-0 group-hover:opacity-100 text-mist hover:text-coral transition-opacity"
                  >
                    <X size={12} />
                  </button>
                </motion.div>
              );
            })}
          </AnimatePresence>
          {uploading && <div className="shimmer h-6 w-full rounded-lg" />}
          {uploadError && <p role="alert" className="text-xs text-coral">{uploadError}</p>}
        </div>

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
        <button
          onClick={() => fileRef.current?.click()}
          className="w-full py-2 px-3 rounded-xl bg-obsidian/80 border border-white/15 hover:border-white/30 text-xs font-medium text-paper transition-colors cursor-pointer"
        >
          Ajouter un PDF
        </button>
      </div>
    </aside>
  );
}
