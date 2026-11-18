import re
import faiss
import numpy as np
from rank_bm25 import BM25Okapi
from sentence_transformers import SentenceTransformer, CrossEncoder

from .extract import extract_pdf
from .chunk import make_chunks
from .generate import stream_answer, complete, NOT_FOUND

EMB_MODEL = "intfloat/multilingual-e5-base"
RERANK_MODEL = "BAAI/bge-reranker-v2-m3"   # lourd : alternative "cross-encoder/mmarco-mMiniLMv2-L12-H384-v1"

_emb = None
_rerank = None

def get_models():
    global _emb, _rerank
    if _emb is None:
        _emb = SentenceTransformer(EMB_MODEL)
    if _rerank is None:
        _rerank = CrossEncoder(RERANK_MODEL)
    return _emb, _rerank


def tok(t: str) -> list[str]:
    return re.findall(r"\w+", t.lower())


class RAG:
    def __init__(self, chunks: list[dict], n_pages: int):
        emb_model, _ = get_models()
        self.chunks = chunks
        self.n_pages = n_pages
        texts = ["passage: " + c["text"] for c in chunks]
        emb = emb_model.encode(texts, normalize_embeddings=True, show_progress_bar=False)
        self.index = faiss.IndexFlatIP(emb.shape[1])
        self.index.add(np.asarray(emb, dtype="float32"))
        self.bm25 = BM25Okapi([tok(c["text"]) for c in chunks])

    @classmethod
    def from_path(cls, path: str, chunk_size: int = 800, overlap: int = 150):
        pages = extract_pdf(path)
        chunks = make_chunks(pages, chunk_size, overlap)
        return cls(chunks, pages[0]["n_pages"])

    # ---------- Récupération ----------
    def retrieve(self, query: str, k_candidates: int = 15, top_n: int = 4) -> list[dict]:
        emb_model, rerank_model = get_models()
        k = min(k_candidates, len(self.chunks))
        q = emb_model.encode(["query: " + query], normalize_embeddings=True)
        _, dense_ids = self.index.search(np.asarray(q, dtype="float32"), k)
        bm_scores = self.bm25.get_scores(tok(query))
        bm_ids = np.argsort(-bm_scores)[:k]

        # Fusion RRF
        rrf: dict[int, float] = {}
        for ranking in (dense_ids[0], bm_ids):
            for rank, i in enumerate(ranking):
                rrf[int(i)] = rrf.get(int(i), 0) + 1 / (60 + rank)
        cand_ids = sorted(rrf, key=rrf.get, reverse=True)[:k]
        candidates = [self.chunks[i] for i in cand_ids]

        # Reranking cross-encoder
        scores = rerank_model.predict([(query, c["text"]) for c in candidates])
        ranked = sorted(zip(candidates, scores), key=lambda x: -x[1])[:top_n]
        return [{**c, "score": float(s)} for c, s in ranked]

    # ---------- Mémoire conversationnelle ----------
    def rewrite(self, question: str, history: list[dict]) -> str:
        if not history:
            return question
        conv = "\n".join(f"{m['role']}: {m['content']}" for m in history[-6:])
        prompt = (
            "Reformule la dernière question pour qu'elle soit compréhensible seule, "
            "en tenant compte de la conversation. Renvoie uniquement la question.\n\n"
            f"Conversation :\n{conv}\n\nDernière question : {question}\n\nQuestion autonome :"
        )
        return complete(prompt) or question

    # ---------- Question-réponse ----------
    def ask_stream(self, question: str, history: list[dict] | None = None):
        standalone = self.rewrite(question, history or [])
        passages = self.retrieve(standalone)
        sources = [{"page": p["page"], "text": p["text"][:500],
                    "score": round(p["score"], 3)} for p in passages]
        return sources, stream_answer(question, passages)

    def ask(self, question: str, history: list[dict] | None = None) -> dict:
        """Version non-streamée, utile pour l'évaluation."""
        sources, tokens = self.ask_stream(question, history or [])
        return {"answer": "".join(tokens), "sources": sources}
