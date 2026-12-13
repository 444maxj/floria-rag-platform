import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";

type Status = "idle" | "starting" | "recording" | "sending";

export default function VoiceButton({ onText }: { onText: (text: string) => void }) {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const alive = useRef(true);

  // Coupe le micro si le composant disparaît.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      recorder.current?.stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const send = async (audio: Blob) => {
    if (audio.size === 0) {
      setError("Audio vide.");
      setStatus("idle");
      return;
    }
    setStatus("sending");
    try {
      const body = new FormData();
      body.append("file", audio, "question.webm");
      const res = await fetch("/api/transcribe", { method: "POST", body });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "La transcription a échoué.");
      }
      const { text } = await res.json();
      if (alive.current) {
        if (text?.trim()) onText(text.trim());
        else setError("Aucune parole détectée.");
      }
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : "La transcription a échoué. Vérifiez le backend, puis réessayez."
      );
    }
    if (alive.current) setStatus("idle");
  };

  const start = async () => {
    setError("");
    setStatus("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) return stream.getTracks().forEach((t) => t.stop());
      const chunks: Blob[] = [];
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : undefined;
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (alive.current) send(new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
      };
      rec.start();
      recorder.current = rec;
      setStatus("recording");
    } catch {
      setError("Micro inaccessible. Autorisez-le dans le navigateur.");
      setStatus("idle");
    }
  };

  const recording = status === "recording";

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => (recording ? recorder.current?.stop() : start())}
        disabled={status === "starting" || status === "sending"}
        aria-label={recording ? "Arrêter l'enregistrement" : "Dicter une question"}
        title={recording ? "Arrêter l'enregistrement" : "Dicter une question"}
        className={`rounded-xl p-3 disabled:opacity-60 cursor-pointer ${
          recording ? "irid-btn motion-safe:animate-pulse" : "bg-graphite hover:bg-graphite/80"
        }`}
      >
        {status === "sending" ? (
          <Loader2 size={18} className="animate-spin" />
        ) : recording ? (
          <Square size={18} />
        ) : (
          <Mic size={18} />
        )}
      </button>
      {(error || recording || status === "sending") && (
        <span role="status" className="text-xs text-coral max-w-[160px] truncate">
          {error || (recording ? "Enregistrement…" : "Transcription…")}
        </span>
      )}
    </div>
  );
}
