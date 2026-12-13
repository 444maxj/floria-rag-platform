import os
# Force large caches to E: on Windows unless overridden by environment
if os.name == "nt":
    os.environ.setdefault("HF_HOME", r"E:\huggingface_cache")
    os.environ.setdefault("TEMP", r"E:\temp")
    os.environ.setdefault("TMP", r"E:\temp")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import shutil
import tempfile
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from src import db
from src.pipeline import ChatRAG, DOCS_DIR, _get_emb, _get_rerank, extract_highlight, index_document

UPLOAD_DIR = Path(os.getenv("RAG_UPLOAD_DIR", "data/uploads"))
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MAX_UPLOAD_BYTES = int(os.getenv("RAG_MAX_UPLOAD_BYTES", str(50 * 1024 * 1024)))

@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init()
    if os.getenv("RAG_PRELOAD_MODELS", "1") == "1":
        _get_emb()
        _get_rerank()
    yield


app = FastAPI(title="RAG Platform v2", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# in-memory cache: chat_id → ChatRAG
RAGS: dict[str, ChatRAG] = {}


def _invalidate(chat_id: str):
    RAGS.pop(chat_id, None)


def _get_rag(chat_id: str) -> ChatRAG:
    if chat_id not in RAGS:
        docs = db.list_docs(chat_id)
        if not docs:
            raise HTTPException(404, "No documents in this conversation.")
        RAGS[chat_id] = ChatRAG(docs)
    return RAGS[chat_id]


# ── Health ────────────────────────────────────────────────────────────────────

@app.get("/api/health")
def health():
    return {"status": "ok"}


# ── Chats ─────────────────────────────────────────────────────────────────────

@app.post("/api/chats", status_code=201)
def create_chat():
    return db.create_chat()


@app.get("/api/chats")
def list_chats():
    return db.list_chats()


@app.get("/api/chats/{chat_id}")
def get_chat(chat_id: str):
    chat = db.get_chat(chat_id)
    if not chat:
        raise HTTPException(404, "Chat not found")
    return chat


class RenameBody(BaseModel):
    title: str


@app.patch("/api/chats/{chat_id}")
def rename_chat(chat_id: str, body: RenameBody):
    db.rename_chat(chat_id, body.title)
    return {"ok": True}


@app.delete("/api/chats/{chat_id}", status_code=204)
def delete_chat(chat_id: str):
    # purge all doc files
    for doc in db.list_docs(chat_id):
        doc_dir = DOCS_DIR / doc["id"]
        if doc_dir.exists():
            shutil.rmtree(doc_dir)
        pdf = UPLOAD_DIR / f"{doc['id']}.pdf"
        if pdf.exists():
            pdf.unlink()
    _invalidate(chat_id)
    db.delete_chat(chat_id)


# ── Documents ─────────────────────────────────────────────────────────────────

@app.post("/api/chats/{chat_id}/documents", status_code=201)
async def upload_docs(chat_id: str, files: list[UploadFile] = File(...)):
    chat = db.get_chat(chat_id)
    if not chat:
        raise HTTPException(404, "Chat not found")

    result = []
    for f in files:
        doc_id = uuid.uuid4().hex
        pdf_path = UPLOAD_DIR / f"{doc_id}.pdf"
        try:
            size = 0
            header = bytearray()
            with open(pdf_path, "wb") as out:
                while chunk := await f.read(1024 * 1024):
                    size += len(chunk)
                    if size > MAX_UPLOAD_BYTES:
                        raise HTTPException(413, f"PDF exceeds the {MAX_UPLOAD_BYTES}-byte upload limit.")
                    if len(header) < 1024:
                        header.extend(chunk[: 1024 - len(header)])
                    out.write(chunk)
            if b"%PDF-" not in header:
                raise HTTPException(415, "Uploaded file is not a PDF.")
            n_pages = index_document(str(pdf_path), doc_id)
        except HTTPException:
            pdf_path.unlink(missing_ok=True)
            shutil.rmtree(DOCS_DIR / doc_id, ignore_errors=True)
            raise
        except Exception as e:
            pdf_path.unlink(missing_ok=True)
            shutil.rmtree(DOCS_DIR / doc_id, ignore_errors=True)
            raise HTTPException(422, f"Indexing failed: {e}")
        result.append(db.add_doc(chat_id, doc_id, f.filename or doc_id, n_pages))

    _invalidate(chat_id)
    return result


@app.delete("/api/chats/{chat_id}/documents/{doc_id}", status_code=204)
def remove_doc(chat_id: str, doc_id: str):
    if not any(doc["id"] == doc_id for doc in db.list_docs(chat_id)):
        raise HTTPException(404, "Document not found in this conversation.")
    doc_dir = DOCS_DIR / doc_id
    if doc_dir.exists():
        shutil.rmtree(doc_dir)
    pdf = UPLOAD_DIR / f"{doc_id}.pdf"
    if pdf.exists():
        pdf.unlink()
    _invalidate(chat_id)
    db.delete_doc(doc_id)


@app.get("/api/documents/{doc_id}/file")
def get_doc_file(doc_id: str):
    path = UPLOAD_DIR / f"{doc_id}.pdf"
    if not path.exists():
        raise HTTPException(404, "File not found")
    return FileResponse(str(path), media_type="application/pdf")


# ── Ask (SSE) ─────────────────────────────────────────────────────────────────

class AskBody(BaseModel):
    question: str
    history: list[dict] = []


@app.post("/api/chats/{chat_id}/ask")
def ask(chat_id: str, body: AskBody):
    rag = _get_rag(chat_id)
    passages, gen = rag.ask_stream(body.question, body.history)

    # Save user message
    db.add_message(chat_id, "user", body.question)

    # Auto-rename on first user message if still default title
    chat = db.get_chat(chat_id)
    if chat and chat["title"] == "Nouvelle conversation":
        db.auto_rename(chat_id, body.question)

    full_answer: list[str] = []

    def event_stream():
        for token in gen:
            full_answer.append(token)
            yield f"data: {token}\n\n"
        answer_text = "".join(full_answer)

        # Build sources centered on the exact sentence(s) answering the question
        sources = []
        for p in passages:
            excerpt, highlight = extract_highlight(p["text"], body.question, answer_text)
            sources.append(
                {
                    "doc_id": p["doc_id"],
                    "doc_index": p.get("doc_index", 0),
                    "doc_name": p.get("doc_name", ""),
                    "page": p["page"],
                    "text": excerpt,
                    "highlight": highlight,
                    "score": round(float(p.get("score", 0.0)), 3),
                }
            )

        # save assistant message after stream finishes
        db.add_message(chat_id, "assistant", answer_text, sources)
        yield f"event: sources\ndata: {__import__('json').dumps(sources, ensure_ascii=False)}\n\n"
        yield "event: done\ndata: \n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


# ── Transcription vocale (optionnel : faster-whisper) ─────────────────────────

_WHISPER = None


def _get_whisper():
    global _WHISPER
    if _WHISPER is None:
        try:
            from faster_whisper import WhisperModel
        except ImportError as exc:
            raise HTTPException(
                501,
                "Transcription locale indisponible : installez faster-whisper.",
            ) from exc
        model_name = os.getenv("WHISPER_MODEL", "base")
        cache_dir = os.getenv("WHISPER_CACHE", os.path.join(os.getenv("HF_HOME", ""), "whisper") or None)
        _WHISPER = WhisperModel(model_name, device="cpu", compute_type="int8", download_root=cache_dir)
    return _WHISPER


@app.post("/api/transcribe")
async def transcribe(file: UploadFile = File(...)):
    data = await file.read()
    if not data:
        raise HTTPException(400, "Enregistrement audio vide.")
    model = _get_whisper()
    suffix = Path(file.filename or "audio.webm").suffix or ".webm"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(data)
        tmp_path = tmp.name
    try:
        segments, _ = model.transcribe(
            tmp_path,
            beam_size=2,
            vad_filter=True,
            initial_prompt="Question posée sur un document PDF en français ou en anglais.",
        )
        text = " ".join(s.text.strip() for s in segments if s.text.strip()).strip()
        return {"text": text}
    except Exception as exc:
        raise HTTPException(422, f"Impossible de transcrire l'audio : {exc}") from exc
    finally:
        Path(tmp_path).unlink(missing_ok=True)
