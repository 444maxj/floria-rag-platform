import os
# Force large caches to E: on Windows unless overridden by environment
if os.name == "nt":
    os.environ.setdefault("HF_HOME", r"E:\huggingface_cache")
    os.environ.setdefault("TEMP", r"E:\temp")
    os.environ.setdefault("TMP", r"E:\temp")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import shutil
import uuid
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from src import db
from src.pipeline import ChatRAG, index_document, DOCS_DIR

UPLOAD_DIR = Path(os.getenv("RAG_UPLOAD_DIR", "data/uploads"))
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="RAG Platform v2")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# in-memory cache: chat_id → ChatRAG
RAGS: dict[str, ChatRAG] = {}


@app.on_event("startup")
def startup():
    db.init()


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
        with open(pdf_path, "wb") as out:
            out.write(await f.read())
        try:
            n_pages = index_document(str(pdf_path), doc_id)
        except Exception as e:
            pdf_path.unlink(missing_ok=True)
            raise HTTPException(422, f"Indexing failed: {e}")
        result.append(db.add_doc(chat_id, doc_id, f.filename or doc_id, n_pages))

    _invalidate(chat_id)
    return result


@app.delete("/api/chats/{chat_id}/documents/{doc_id}", status_code=204)
def remove_doc(chat_id: str, doc_id: str):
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

    # Build sources for saving (always persist doc_id so resolution never depends on array position)
    sources = [
        {
            "doc_id": p["doc_id"],
            "doc_index": p.get("doc_index", 0),
            "doc_name": p.get("doc_name", ""),
            "page": p["page"],
            "text": p["text"][:300],
            "score": round(float(p.get("score", 0.0)), 3),
        }
        for p in passages
    ]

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
        # save assistant message after stream finishes
        db.add_message(chat_id, "assistant", "".join(full_answer), sources)
        yield f"event: sources\ndata: {__import__('json').dumps(sources, ensure_ascii=False)}\n\n"
        yield "event: done\ndata: \n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")
