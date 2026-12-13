import os
if os.name == "nt":
    os.environ.setdefault("HF_HOME", r"E:\huggingface_cache")
    os.environ.setdefault("TEMP", r"E:\temp")
    os.environ.setdefault("TMP", r"E:\temp")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import json
import re
import numpy as np
from pathlib import Path
from typing import Generator

from sentence_transformers import SentenceTransformer, CrossEncoder
from rank_bm25 import BM25Okapi
import faiss

from .extract import extract_pdf
from .chunk import make_chunks as chunk_pages
from .generate import stream_answer

DOCS_DIR = Path(os.getenv("RAG_DOCS_DIR", "data/docs"))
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


def _tok(text: str) -> list[str]:
    return re.findall(r"\w+", text.lower())


def index_document(
    pdf_path: str,
    doc_id: str,
    chunk_size: int = 800,
    overlap: int = 150,
    docs_dir: Path | None = None,
) -> int:
    """Extract, chunk, embed a PDF and persist to docs_dir/{doc_id}/."""
    out = (docs_dir or DOCS_DIR) / doc_id
    out.mkdir(parents=True, exist_ok=True)

    pages = extract_pdf(pdf_path)
    chunks = chunk_pages(pages, chunk_size=chunk_size, overlap=overlap)

    texts = [c["text"] for c in chunks]
    vecs = _embed(texts)

    with open(out / "chunks.json", "w", encoding="utf-8") as f:
        json.dump(chunks, f, ensure_ascii=False)
    np.save(str(out / "emb.npy"), vecs)

    return len({p["page"] for p in pages})


def load_document(doc_id: str, docs_dir: Path | None = None) -> dict:
    """Return {chunks, vecs} for a previously indexed doc."""
    out = (docs_dir or DOCS_DIR) / doc_id
    with open(out / "chunks.json", encoding="utf-8") as f:
        chunks = json.load(f)
    vecs = np.load(str(out / "emb.npy"))
    return {"chunks": chunks, "vecs": vecs}


class ChatRAG:
    """Multi-document RAG for one conversation."""

    VALID_MODES = ("bm25", "dense", "hybrid", "hybrid_rerank")

    def __init__(self, docs: list[dict], docs_dir: Path | None = None):
        """
        docs: list of {id, name} dicts (from db.list_docs)
        Loads each doc's chunks+vecs and builds merged FAISS + BM25.
        """
        self.doc_meta = docs          # [{id, name, pages}, ...]
        self.chunks: list[dict] = []
        self.doc_index: list[int] = []  # parallel to self.chunks: which doc index

        all_vecs = []
        for di, doc in enumerate(docs):
            data = load_document(doc["id"], docs_dir=docs_dir)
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

        tokenized = [_tok(c["text"]) for c in self.chunks]
        self.bm25 = BM25Okapi(tokenized)

    # ------------------------------------------------------------------ #

    def retrieve(
        self,
        query: str,
        k_candidates: int = 20,
        top_n: int = 5,
        mode: str = "hybrid_rerank",
    ) -> list[dict]:
        if mode not in self.VALID_MODES:
            raise ValueError(f"Unsupported mode {mode!r}; expected one of {self.VALID_MODES}")

        k = min(k_candidates, len(self.chunks))
        n_out = min(top_n, len(self.chunks))

        if mode == "bm25":
            bm25_scores = self.bm25.get_scores(_tok(query))
            top_indices = sorted(range(len(self.chunks)), key=lambda i: -bm25_scores[i])[:n_out]
            ranked = [(i, float(bm25_scores[i])) for i in top_indices]
        elif mode == "dense":
            qvec = _get_emb().encode(
                [f"query: {query}"], normalize_embeddings=True, show_progress_bar=False
            ).astype("float32")
            dense_scores, dense_ids = self.index.search(qvec, n_out)
            ranked = [
                (int(i), float(s))
                for i, s in zip(dense_ids[0], dense_scores[0])
                if int(i) >= 0
            ]
        else:
            qvec = _get_emb().encode(
                [f"query: {query}"], normalize_embeddings=True, show_progress_bar=False
            ).astype("float32")
            _, dense_ids = self.index.search(qvec, k)
            dense_set = {int(i): rank for rank, i in enumerate(dense_ids[0]) if int(i) >= 0}

            bm25_scores = self.bm25.get_scores(_tok(query))
            bm25_ranked = sorted(range(len(self.chunks)), key=lambda i: -bm25_scores[i])[:k]
            bm25_set = {i: rank for rank, i in enumerate(bm25_ranked)}

            # Reciprocal Rank Fusion
            all_ids = set(dense_set) | set(bm25_set)
            rrf = {
                i: (1 / (60 + dense_set.get(i, k)) + 1 / (60 + bm25_set.get(i, k)))
                for i in all_ids
            }
            candidates = sorted(rrf, key=lambda i: -rrf[i])[:k]

            if mode == "hybrid":
                ranked = [(i, float(rrf[i])) for i in candidates[:n_out]]
            else:
                pairs = [(query, self.chunks[i]["text"]) for i in candidates]
                rerank_scores = _get_rerank().predict(pairs)
                ranked = sorted(zip(candidates, rerank_scores), key=lambda x: -x[1])[:n_out]

        results = []
        for idx, score in ranked:
            meta = self.doc_meta[self.doc_index[idx]]
            c = dict(self.chunks[idx])
            c["doc_id"] = meta["id"]
            c["doc_index"] = self.doc_index[idx]
            c["doc_name"] = meta["name"]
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
