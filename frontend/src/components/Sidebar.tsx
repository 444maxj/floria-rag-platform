import { AnimatePresence, motion } from "framer-motion";
import { MessageSquare, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import type { ChatSummary } from "../lib/api";

interface Props {
  chats: ChatSummary[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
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
      className={`group relative flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer select-none
        ${active ? "bg-white/10" : "hover:bg-white/5"} transition-colors`}
      onClick={onOpen}
      onDoubleClick={() => {
        setEditing(true);
        setTimeout(() => ref.current?.select(), 50);
      }}
    >
      {active && (
        <motion.div
          layoutId="active-bar"
          className="absolute left-0 top-1 bottom-1 w-0.5 rounded bg-coral"
          transition={{ type: "spring", stiffness: 400, damping: 35 }}
        />
      )}
      <MessageSquare size={14} className="shrink-0 text-mist" />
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
        <span className="flex-1 text-sm text-paper truncate">{chat.title}</span>
      )}
      <button
        className="opacity-0 group-hover:opacity-100 p-1 rounded hover:text-coral transition-opacity"
        onClick={(e) => { e.stopPropagation(); onDelete(); }}
      >
        <Trash2 size={12} />
      </button>
    </motion.div>
  );
}

export function Sidebar({ chats, activeId, onOpen, onNew, onDelete, onRename }: Props) {
  const groups = groupChats(chats);

  const renderGroup = (label: string, items: ChatSummary[]) =>
    items.length > 0 && (
      <div key={label}>
        <p className="text-xs text-mist font-medium px-3 py-1 mt-3">{label}</p>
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
    <aside className="flex flex-col h-full w-64 shrink-0 border-r border-white/8 bg-obsidian">
      <div className="p-3 border-b border-white/8">
        <button
          onClick={onNew}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-sm text-paper transition-colors"
        >
          <Plus size={14} />
          Nouvelle conversation
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-1">
        {renderGroup("Aujourd'hui", groups.today)}
        {renderGroup("7 derniers jours", groups.week)}
        {renderGroup("Plus ancien", groups.older)}
      </div>
    </aside>
  );
}
