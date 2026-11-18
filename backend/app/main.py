import json, shutil, uuid
from pathlib import Path
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, FileResponse
from pydantic import BaseModel
from src.pipeline import RAG

app = FastAPI(title="rag_patform API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"], allow_headers=["*"],
)

UPLOADS = Path("data/uploads")
UPLOADS.mkdir(parents=True, exist_ok=True)
DOCS: dict[str, RAG] = {}
NAMES: dict[str, str] = {}


class AskIn(BaseModel):
    question: str
    history: list[dict] = []


def sse(event: str, data) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@app.post("/api/documents")
def upload(file: UploadFile = File(...)):
    if file.content_type != "application/pdf":
        raise HTTPException(400, "Seuls les fichiers PDF sont acceptés")
    doc_id = uuid.uuid4().hex
    path = UPLOADS / f"{doc_id}.pdf"
    with path.open("wb") as f:
        shutil.copyfileobj(file.file, f)
    try:
        DOCS[doc_id] = RAG.from_path(str(path))
    except ValueError as e:
        path.unlink(missing_ok=True)
        raise HTTPException(422, str(e))
    NAMES[doc_id] = file.filename
    return {"id": doc_id, "name": file.filename, "pages": DOCS[doc_id].n_pages}


@app.get("/api/documents")
def list_docs():
    return [{"id": i, "name": NAMES[i]} for i in DOCS]


@app.get("/api/documents/{doc_id}/file")
def get_file(doc_id: str):
    path = UPLOADS / f"{doc_id}.pdf"
    if not path.exists():
        raise HTTPException(404)
    return FileResponse(path, media_type="application/pdf")


@app.post("/api/documents/{doc_id}/ask")
def ask(doc_id: str, body: AskIn):
    rag = DOCS.get(doc_id)
    if not rag:
        raise HTTPException(404, "Document introuvable")

    def stream():
        sources, tokens = rag.ask_stream(body.question, body.history)
        yield sse("sources", sources)
        for t in tokens:
            yield sse("token", t)
        yield sse("done", "")

    return StreamingResponse(stream(), media_type="text/event-stream")


@app.get("/api/health")
def health():
    return {"status": "ok"}
