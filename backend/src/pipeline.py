import os
os.environ.setdefault("HF_HOME", r"E:\huggingface_cache")
os.environ.setdefault("TEMP", r"E:\temp")
os.environ.setdefault("TMP", r"E:\temp")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import json
import numpy as np
from pathlib import Path
from typing import Generator

from sentence_transformers import SentenceTransformer, CrossEncoder
from rank_bm25 import BM25Okapi
import faiss

from .extract import extract_pdf
from .chunk import make_chunks as chunk_pages
from .generate import stream_answer

DOCS_DIR = Path("data/docs")
EMBED_MODEL = os.getenv("EMBED_MODEL", "intfloat/multilingual-e5-base")
RERANK_MODEL = os.getenv("RERANK_MODEL", "BAAI/bge-reranker-v2-m3")

_emb: SentenceTransformer | None = None
_rerank: CrossEncoder | None = None


def _get_emb() -> SentenceTransformer:
    global _emb
    if _emb is None:
        _emb = SentenceTransformer(EMBED_MODEL)
    return _emb


def _get_rerank() -> CrossEncoder:
    global _rerank
    if _rerank is None:
        _rerank = CrossEncoder(RERANK_MODEL, max_length=512)
    return _rerank


def _embed(texts: list[str]) -> np.ndarray:
    prefixed = [f"passage: {t}" for t in texts]
    vecs = _get_emb().encode(prefixed, normalize_embeddings=True, show_progress_bar=False)
    return vecs.astype("float32")


def index_document(pdf_path: str, doc_id: str) -> int:
    """Extract, chunk, embed a PDF and persist to data/docs/{doc_id}/."""
    out = DOCS_DIR / doc_id
    out.mkdir(parents=True, exist_ok=True)

    pages = extract_pdf(pdf_path)
    chunks = chunk_pages(pages)

    texts = [c["text"] for c in chunks]
    vecs = _embed(texts)

    with open(out / "chunks.json", "w", encoding="utf-8") as f:
        json.dump(chunks, f, ensure_ascii=False)
    np.save(str(out / "emb.npy"), vecs)

    return len({p["page"] for p in pages})


def load_document(doc_id: str) -> dict:
    """Return {chunks, vecs} for a previously indexed doc."""
    out = DOCS_DIR / doc_id
    with open(out / "chunks.json", encoding="utf-8") as f:
        chunks = json.load(f)
    vecs = np.load(str(out / "emb.npy"))
    return {"chunks": chunks, "vecs": vecs}


class ChatRAG:
    """Multi-document RAG for one conversation."""

    def __init__(self, docs: list[dict]):
        """
        docs: list of {id, name} dicts (from db.list_docs)
        Loads each doc's chunks+vecs and builds merged FAISS + BM25.
        """
        self.doc_meta = docs          # [{id, name, pages}, ...]
        self.chunks: list[dict] = []
        self.doc_index: list[int] = []  # parallel to self.chunks: which doc index

        all_vecs = []
        for di, doc in enumerate(docs):
            data = load_document(doc["id"])
            for c in data["chunks"]:
                self.chunks.append(c)
                self.doc_index.append(di)
            all_vecs.append(data["vecs"])

        if not self.chunks:
            raise ValueError("No chunks found for any document.")

        all_vecs_np = np.vstack(all_vecs).astype("float32")
        dim = all_vecs_np.shape[1]
        self.index = faiss.IndexFlatIP(dim)
        self.index.add(all_vecs_np)

        tokenized = [c["text"].lower().split() for c in self.chunks]
        self.bm25 = BM25Okapi(tokenized)

    # ------------------------------------------------------------------ #

    def retrieve(self, query: str, k_candidates: int = 20, top_n: int = 5) -> list[dict]:
        emb = _get_emb()
        qvec = emb.encode(
            [f"query: {query}"], normalize_embeddings=True, show_progress_bar=False
        ).astype("float32")

        k = min(k_candidates, len(self.chunks))
        _, dense_ids = self.index.search(qvec, k)
        dense_set = {int(i): rank for rank, i in enumerate(dense_ids[0])}

        bm25_scores = self.bm25.get_scores(query.lower().split())
        bm25_ranked = sorted(range(len(self.chunks)), key=lambda i: -bm25_scores[i])[:k]
        bm25_set = {i: rank for rank, i in enumerate(bm25_ranked)}

        # Reciprocal Rank Fusion
        all_ids = set(dense_set) | set(bm25_set)
        rrf = {i: (1 / (60 + dense_set.get(i, k)) + 1 / (60 + bm25_set.get(i, k)))
               for i in all_ids}
        candidates = sorted(rrf, key=lambda i: -rrf[i])[:k]

        pairs = [(query, self.chunks[i]["text"]) for i in candidates]
        rerank_scores = _get_rerank().predict(pairs)
        ranked = sorted(zip(candidates, rerank_scores), key=lambda x: -x[1])[:top_n]

        results = []
        for idx, score in ranked:
            c = dict(self.chunks[idx])
            c["doc_index"] = self.doc_index[idx]
            c["doc_name"] = self.doc_meta[self.doc_index[idx]]["name"]
            c["score"] = float(score)
            results.append(c)
        return results

    def rewrite(self, question: str, history: list[dict]) -> str:
        """Return standalone question (skip rewrite if question is explicit)."""
        if not history or "?" not in question or len(question) > 120:
            return question
        # Simple: prepend last assistant context keywords — keep it cheap
        last_a = next((m["content"] for m in reversed(history)
                       if m["role"] == "assistant"), "")
        if not last_a:
            return question
        keywords = " ".join(last_a.split()[:20])
        return f"{keywords} — {question}"

    def ask_stream(
        self, question: str, history: list[dict]
    ) -> tuple[list[dict], Generator]:
        q = self.rewrite(question, history)
        passages = self.retrieve(q)
        docs = self.doc_meta
        gen = stream_answer(question, passages, docs)
        return passages, gen
