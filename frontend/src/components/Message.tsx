import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import type { ChatMessage } from "../lib/api";
import { ChevronDown, ChevronRight, Copy, Check, FileText } from "lucide-react";

interface MessageProps {
  message: ChatMessage;
  onPageClick?: (page: number) => void;
}

export const Message: React.FC<MessageProps> = ({ message, onPageClick }) => {
  const isUser = message.role === "user";
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Convert citation tags [p. X] into interactive buttons in text
  const renderFormattedText = (content: string) => {
    const parts = content.split(/(\[p\.\s*\d+\])/g);
    return parts.map((part, index) => {
      const match = part.match(/\[p\.\s*(\d+)\]/);
      if (match) {
        const pageNum = parseInt(match[1], 10);
        return (
          <button
            key={index}
            onClick={() => onPageClick && onPageClick(pageNum)}
            className="inline-flex items-center px-1.5 py-0.5 mx-0.5 text-xs font-semibold rounded bg-blue-100 text-blue-700 hover:bg-blue-200 dark:bg-blue-900/60 dark:text-blue-300 transition-colors cursor-pointer"
            title={`Aller à la page ${pageNum}`}
          >
            p. {pageNum}
          </button>
        );
      }
      return <ReactMarkdown key={index} components={{ p: ({ children }) => <span>{children}</span> }}>{part}</ReactMarkdown>;
    });
  };

  return (
    <div className={`flex w-full mb-4 ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`relative max-w-[85%] rounded-2xl px-4 py-3 shadow-sm ${
          isUser
            ? "bg-blue-600 text-white rounded-br-none"
            : "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700 rounded-bl-none"
        }`}
      >
        <div className="prose prose-sm dark:prose-invert max-w-none break-words leading-relaxed">
          {renderFormattedText(message.content)}
        </div>

        {!isUser && message.content && (
          <div className="mt-2 pt-2 border-t border-zinc-100 dark:border-zinc-700/60 flex items-center justify-between text-xs text-zinc-400">
            <button
              onClick={handleCopy}
              className="flex items-center gap-1 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? "Copié !" : "Copier"}</span>
            </button>
          </div>
        )}

        {/* Collapsible sources list */}
        {!isUser && message.sources && message.sources.length > 0 && (
          <div className="mt-3 pt-2 border-t border-zinc-100 dark:border-zinc-700">
            <button
              onClick={() => setSourcesOpen(!sourcesOpen)}
              className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
            >
              {sourcesOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              <span>Sources citées ({message.sources.length})</span>
            </button>

            {sourcesOpen && (
              <div className="mt-2 space-y-2">
                {message.sources.map((src, i) => (
                  <div
                    key={i}
                    onClick={() => onPageClick && onPageClick(src.page)}
                    className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-700/60 text-xs hover:border-blue-300 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between font-semibold text-zinc-600 dark:text-zinc-300 mb-1">
                      <span className="flex items-center gap-1">
                        <FileText className="w-3.5 h-3.5 text-blue-500" />
                        Page {src.page}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                        Score : {src.score}
                      </span>
                    </div>
                    <p className="text-zinc-600 dark:text-zinc-400 line-clamp-3 italic">
                      « {src.text} »
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
