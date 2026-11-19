import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatFull, ChatSummary, DocInfo, Msg, Source } from "../lib/api";
import {
  askStream, createChat, deleteChat, getChat, listChats,
  removeDoc, renameChat, uploadDocs,
} from "../lib/api";

const LS_KEY = "rag_patform.activeChat";

export function useWorkspace() {
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [docs, setDocs] = useState<DocInfo[]>([]);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [uploading, setUploading] = useState(false);
  const initialized = useRef(false);

  // ── Load chats on mount ────────────────────────────────────────────────────
  useEffect(() => {
    listChats().then((all) => {
      setChats(all);
      const saved = localStorage.getItem(LS_KEY);
      const target = saved && all.find((c) => c.id === saved) ? saved : all[0]?.id ?? null;
      if (target) open(target);
    });
    initialized.current = true;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = useCallback(async (id: string) => {
    setActiveId(id);
    localStorage.setItem(LS_KEY, id);
    const full: ChatFull = await getChat(id);
    setDocs(full.documents);
    setMessages(full.messages);
    // refresh summary list to sync titles
    listChats().then(setChats);
  }, []);

  const newChat = useCallback(async () => {
    const c = await createChat();
    setChats((prev) => [c, ...prev]);
    setActiveId(c.id);
    setDocs([]);
    setMessages([]);
    localStorage.setItem(LS_KEY, c.id);
    return c.id;
  }, []);

  const remove = useCallback(async (id: string) => {
    await deleteChat(id);
    setChats((prev) => prev.filter((c) => c.id !== id));
    if (activeId === id) {
      setActiveId(null);
      setDocs([]);
      setMessages([]);
      localStorage.removeItem(LS_KEY);
    }
  }, [activeId]);

  const rename = useCallback(async (id: string, title: string) => {
    await renameChat(id, title);
    setChats((prev) => prev.map((c) => c.id === id ? { ...c, title } : c));
  }, []);

  const addFiles = useCallback(async (files: File[], chatId?: string) => {
    const cid = chatId ?? activeId ?? await newChat();
    setUploading(true);
    try {
      const newDocs = await uploadDocs(cid, files);
      setDocs((prev) => [...prev, ...newDocs]);
      setChats((prev) =>
        prev.map((c) => c.id === cid ? { ...c, doc_count: c.doc_count + newDocs.length } : c)
      );
    } finally {
      setUploading(false);
    }
    return cid;
  }, [activeId, newChat]);

  const removeDocument = useCallback(async (docId: string) => {
    if (!activeId) return;
    await removeDoc(activeId, docId);
    setDocs((prev) => prev.filter((d) => d.id !== docId));
  }, [activeId]);

  const send = useCallback(async (question: string) => {
    if (!activeId || streaming) return;

    const userMsg: Msg = { role: "user", content: question };
    const assistantMsg: Msg = { role: "assistant", content: "" };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setStreaming(true);

    askStream(activeId, question, messages, {
      onToken: (t) => {
        setMessages((prev) => {
          const copy = [...prev];
          const last = { ...copy[copy.length - 1] };
          last.content = last.content + t;
          copy[copy.length - 1] = last;
          return copy;
        });
      },
      onSources: (s: Source[]) => {
        setMessages((prev) => {
          const copy = [...prev];
          const last = { ...copy[copy.length - 1] };
          last.sources = s;
          copy[copy.length - 1] = last;
          return copy;
        });
      },
      onDone: () => {
        setStreaming(false);
        // refresh chat list (auto-rename may have fired)
        listChats().then(setChats);
      },
      onError: (e) => {
        setStreaming(false);
        setMessages((prev) => {
          const copy = [...prev];
          const last = { ...copy[copy.length - 1] };
          last.content = `Erreur : ${e}`;
          copy[copy.length - 1] = last;
          return copy;
        });
      },
    });
  }, [activeId, messages, streaming]);

  return {
    chats, activeId, docs, messages, streaming, uploading,
    open, newChat, remove, rename, addFiles, removeDocument, send,
  };
}
