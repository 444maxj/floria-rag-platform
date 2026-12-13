import re
import zlib
from pathlib import Path

import numpy as np
import pymupdf as fitz
from fastapi.testclient import TestClient

from app import main as app_main
from eval import run_eval
from src import db, pipeline
from src.chunk import make_chunks
from src.extract import extract_pdf


class _FakeEmbedder:
    """Deterministic lightweight bag-of-words embedder for fast unit tests."""

    DIM = 256

    def encode(self, texts, normalize_embeddings=True, show_progress_bar=False):
        vecs = np.zeros((len(texts), self.DIM), dtype="float32")
        for row, t in enumerate(texts):
            for tok in re.findall(r"\w+", t.lower()):
                if tok in {"passage", "query"}:
                    continue
                idx = zlib.crc32(tok.encode("utf-8")) % self.DIM
                vecs[row, idx] += 1.0
            if normalize_embeddings:
                norm = np.linalg.norm(vecs[row])
                if norm > 0:
                    vecs[row] /= norm
        return vecs


class _FakeReranker:
    """Deterministic keyword-overlap reranker for fast unit tests."""

    def predict(self, pairs):
        scores = []
        for q, doc in pairs:
            q_words = set(q.lower().split())
            d_words = set(doc.lower().split())
            scores.append(float(len(q_words & d_words)))
        return np.array(scores, dtype="float32")


def _make_pdf(path: Path, pages_text: list[str]) -> Path:
    doc = fitz.open()
    for text in pages_text:
        page = doc.new_page()
        page.insert_text((72, 72), text)
    doc.save(str(path))
    doc.close()
    return path


def _patch_models(monkeypatch):
    emb = _FakeEmbedder()
    rerank = _FakeReranker()
    monkeypatch.setattr(pipeline, "_get_emb", lambda: emb)
    monkeypatch.setattr(pipeline, "_get_rerank", lambda: rerank)
    monkeypatch.setattr(app_main, "_get_emb", lambda: emb)
    monkeypatch.setattr(app_main, "_get_rerank", lambda: rerank)


def test_extract_and_chunk():
    mock_pages = [
        {"page": 1, "text": "Ceci est un document de test pour valider le pipeline RAG.", "source": "test.pdf"},
        {"page": 2, "text": "Le chunking découpe le texte en plusieurs segments avec recouvrement.", "source": "test.pdf"},
    ]
    chunks = make_chunks(mock_pages, chunk_size=50, overlap=10)
    assert len(chunks) >= 2
    assert all("page" in c and c["text"] for c in chunks)


def test_extract_pdf_removes_repeated_headers(tmp_path):
    pdf = _make_pdf(
        tmp_path / "rapport.pdf",
        [f"ENTETE REPETEE 2026\nContenu unique page {i}" for i in range(1, 6)],
    )
    pages = extract_pdf(str(pdf))
    assert len(pages) == 5
    assert all("ENTETE REPETEE 2026" not in p["text"] for p in pages)
    assert pages[2]["page"] == 3


def test_retrieve_modes_and_multi_doc(tmp_path, monkeypatch):
    _patch_models(monkeypatch)
    docs_dir = tmp_path / "docs"
    p1 = _make_pdf(
        tmp_path / "alpha.pdf",
        ["Architecture microservices et Kubernetes.", "Conteneurs Docker et orchestration."],
    )
    p2 = _make_pdf(
        tmp_path / "beta.pdf",
        ["Protocole agricole et irrigation goutte.", "Analyse des sols et engrais azotes."],
    )

    n1 = pipeline.index_document(str(p1), "doc-a", docs_dir=docs_dir)
    n2 = pipeline.index_document(str(p2), "doc-b", docs_dir=docs_dir)

    rag = pipeline.ChatRAG(
        [
            {"id": "doc-a", "name": "alpha.pdf", "pages": n1},
            {"id": "doc-b", "name": "beta.pdf", "pages": n2},
        ],
        docs_dir=docs_dir,
    )

    for mode in ("bm25", "dense", "hybrid", "hybrid_rerank"):
        res = rag.retrieve("irrigation agricole", top_n=2, mode=mode)
        assert res[0]["doc_id"] == "doc-b"
        assert res[0]["doc_name"] == "beta.pdf"


def test_delete_document_preserves_old_citation_doc_id(tmp_path, monkeypatch):
    _patch_models(monkeypatch)
    monkeypatch.setattr(pipeline, "stream_answer", lambda q, p, d, **kw: iter(["Réponse [D2 p.1]"]))
    monkeypatch.setattr(db, "DB", str(tmp_path / "app.db"))
    monkeypatch.setattr(pipeline, "DOCS_DIR", tmp_path / "docs")
    monkeypatch.setattr(app_main, "DOCS_DIR", tmp_path / "docs")
    monkeypatch.setattr(app_main, "UPLOAD_DIR", tmp_path / "uploads")
    (tmp_path / "uploads").mkdir(parents=True, exist_ok=True)
    app_main.RAGS.clear()

    pdf1 = _make_pdf(tmp_path / "first.pdf", ["Premier document sur la physique quantique."])
    pdf2 = _make_pdf(tmp_path / "second.pdf", ["Second document sur les bases relationnelles SQLite."])

    with TestClient(app_main.app) as client:
        chat = client.post("/api/chats").json()
        cid = chat["id"]

        with pdf1.open("rb") as f1, pdf2.open("rb") as f2:
            uploaded = client.post(
                f"/api/chats/{cid}/documents",
                files=[
                    ("files", ("first.pdf", f1, "application/pdf")),
                    ("files", ("second.pdf", f2, "application/pdf")),
                ],
            ).json()

        d1_id, d2_id = uploaded[0]["id"], uploaded[1]["id"]

        resp = client.post(f"/api/chats/{cid}/ask", json={"question": "Parle du document SQLite", "history": []})
        assert resp.status_code == 200

        history_before = client.get(f"/api/chats/{cid}").json()
        sources = history_before["messages"][1]["sources"]
        assert {s["doc_id"] for s in sources} == {d1_id, d2_id}

        # Delete D1: D2 shifts from index 1 to index 0, yet old citation must still resolve by doc_id
        del_resp = client.delete(f"/api/chats/{cid}/documents/{d1_id}")
        assert del_resp.status_code == 204

        history_after = client.get(f"/api/chats/{cid}").json()
        assert [d["id"] for d in history_after["documents"]] == [d2_id]

        # Old message still preserves exact doc_ids
        saved_sources = history_after["messages"][1]["sources"]
        d1_source = next(s for s in saved_sources if s["doc_name"] == "first.pdf")
        d2_source = next(s for s in saved_sources if s["doc_name"] == "second.pdf")
        assert d1_source["doc_id"] == d1_id
        assert d2_source["doc_id"] == d2_id

        # Opening old citation to deleted D1 yields 404 (does not open D2 by position)
        assert client.get(f"/api/documents/{d1_source['doc_id']}/file").status_code == 404
        # Opening old citation to D2 by doc_id still succeeds
        d2_file = client.get(f"/api/documents/{d2_source['doc_id']}/file")
        assert d2_file.status_code == 200
        assert d2_file.headers["content-type"] == "application/pdf"


def test_run_eval_metrics_single_and_multi_doc(tmp_path, monkeypatch):
    _patch_models(monkeypatch)
    uploads = tmp_path / "uploads"
    uploads.mkdir()
    _make_pdf(uploads / "a.pdf", ["Page un climatisation solaire", "Page deux stockage batterie lithium"])
    _make_pdf(uploads / "b.pdf", ["Page un bilan carbone annuel", "Page deux politique recyclage eau"])

    qa = [
        {
            "docs": ["a.pdf"],
            "question": "batterie lithium stockage",
            "gold_pages": [2],
            "split": "dev",
        },
        {
            "docs": ["a.pdf", "b.pdf"],
            "question": "recyclage eau politique",
            "gold_pages": [{"doc": "b.pdf", "page": 2}],
            "split": "dev",
        },
        {
            "docs": ["a.pdf"],
            "question": "question hors sujet",
            "gold_pages": [],
            "split": "dev",
        },
        {
            "docs": ["b.pdf"],
            "question": "bilan carbone",
            "gold_pages": [1],
            "split": "test",
        },
    ]

    res = run_eval.evaluate(
        qa,
        uploads_dir=uploads,
        mode="hybrid_rerank",
        top_n=2,
        split="dev",
        cache_dir=tmp_path / "eval_cache",
    )
    s = res["summary"]
    assert s["evaluated"] == 2
    assert s["unanswerable_skipped"] == 1
    assert s["multi_doc_evaluated"] == 1
    assert s["recall_at_k"] == 1.0
    assert s["mrr"] == 1.0
    assert s["multi_doc_hit"] == 1.0


def test_off_topic_returns_not_found(tmp_path, monkeypatch):
    _patch_models(monkeypatch)
    docs_dir = tmp_path / "docs"
    p1 = _make_pdf(tmp_path / "solar.pdf", ["Centrale solaire photovoltaique 450 MW."])
    n1 = pipeline.index_document(str(p1), "doc-solar", docs_dir=docs_dir)
    rag = pipeline.ChatRAG([{"id": "doc-solar", "name": "solar.pdf", "pages": n1}], docs_dir=docs_dir)

    sources, tokens = rag.ask_stream("prix bitcoin 2030", [])
    assert sources == []
    assert "".join(tokens) == pipeline.NOT_FOUND


def test_typo_and_accent_recovery(tmp_path, monkeypatch):
    _patch_models(monkeypatch)
    docs_dir = tmp_path / "docs"
    p1 = _make_pdf(
        tmp_path / "cv.pdf",
        [
            "Recherche un stage de fin d'études de six mois en intelligence artificielle.",
            "Expérience en bases de données et systèmes distribués.",
        ],
    )
    p2 = _make_pdf(
        tmp_path / "solar.pdf",
        [
            "Capacité de stockage par batterie lithium-ion de 120 MWh.",
            "Production photovoltaïque annuelle.",
        ],
    )
    n1 = pipeline.index_document(str(p1), "doc-cv", docs_dir=docs_dir)
    n2 = pipeline.index_document(str(p2), "doc-solar", docs_dir=docs_dir)
    rag = pipeline.ChatRAG(
        [
            {"id": "doc-cv", "name": "cv.pdf", "pages": n1},
            {"id": "doc-solar", "name": "solar.pdf", "pages": n2},
        ],
        docs_dir=docs_dir,
    )

    # Misspelled query + missing accents
    cleaned = rag._normalize_query_for_llm("uel type de satge en intelligenc etudes ?")
    assert cleaned.lower().startswith("quel type de stage")
    res = rag.retrieve("capacite batrie photovoltaique", top_n=2, mode="bm25")
    assert res[0]["doc_id"] == "doc-solar"


def test_extract_highlight_picks_answering_sentence():
    chunk = (
        "MERYEM MARJANA BELBIAD\n"
        "Temara, Maroc | +212 639 741 435\n"
        "PROFIL Étudiante en dernière année du cycle ingénieur en IA à l'EMSI Rabat.\n"
        "Recherche un stage de fin d'études (PFE) de six mois, à partir de février 2027."
    )
    excerpt, hl = pipeline.extract_highlight(
        chunk,
        "Quel type de stage recherche la candidate et à partir de quelle date ?",
        "Elle recherche un stage PFE de six mois à partir de février 2027 [D1 p.1].",
    )
    assert "février 2027" in hl
    assert "stage" in hl.lower()
    assert hl in excerpt


def test_summary_question_includes_opening_chunk(tmp_path, monkeypatch):
    _patch_models(monkeypatch)
    docs_dir = tmp_path / "docs"
    p1 = _make_pdf(
        tmp_path / "cv.pdf",
        [
            "MERYEM MARJANA BELBIAD - Etudiante ingenieur en IA et donnees.",
            "Competences techniques: Python, SQL, Docker, FastAPI.",
            "Application de questions-reponses sur documents PDF.",
        ],
    )
    n1 = pipeline.index_document(str(p1), "doc-cv", docs_dir=docs_dir)
    rag = pipeline.ChatRAG([{"id": "doc-cv", "name": "cv.pdf", "pages": n1}], docs_dir=docs_dir)

    monkeypatch.setattr(pipeline, "stream_answer", lambda q, p, d, **kw: iter(["CV IA [D1 p.1]"]))
    sources, tokens = rag.ask_stream("Quel est le sujet principal de ce document ?", [], top_n=2)
    assert "".join(tokens) == "CV IA [D1 p.1]"
    assert "MERYEM MARJANA BELBIAD" in sources[0]["text"]
