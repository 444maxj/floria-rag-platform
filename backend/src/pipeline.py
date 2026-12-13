import os
if os.name == "nt":
    os.environ.setdefault("HF_HOME", r"E:\huggingface_cache")
    os.environ.setdefault("TEMP", r"E:\temp")
    os.environ.setdefault("TMP", r"E:\temp")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import difflib
import json
import re
import unicodedata
import numpy as np
from pathlib import Path
from typing import Generator

from sentence_transformers import SentenceTransformer, CrossEncoder
from rank_bm25 import BM25Okapi
import faiss

from .extract import extract_pdf
from .chunk import make_chunks as chunk_pages
from .generate import NOT_FOUND, stream_answer

DOCS_DIR = Path(os.getenv("RAG_DOCS_DIR", "data/docs"))
EMBED_MODEL = os.getenv("EMBED_MODEL", "intfloat/multilingual-e5-base")
RERANK_MODEL = os.getenv("RERANK_MODEL", "BAAI/bge-reranker-v2-m3")
MIN_RERANK_SCORE = float(os.getenv("MIN_RERANK_SCORE", "0.0005"))

_emb: SentenceTransformer | None = None
_rerank: CrossEncoder | None = None


def _get_emb() -> SentenceTransformer:
    global _emb
    if _emb is None:
        try:
            _emb = SentenceTransformer(EMBED_MODEL, local_files_only=True)
        except Exception:
            _emb = SentenceTransformer(EMBED_MODEL)
    return _emb


def _get_rerank() -> CrossEncoder:
    global _rerank
    if _rerank is None:
        try:
            _rerank = CrossEncoder(RERANK_MODEL, max_length=512, local_files_only=True)
        except Exception:
            _rerank = CrossEncoder(RERANK_MODEL, max_length=512)
    return _rerank


def _embed(texts: list[str]) -> np.ndarray:
    prefixed = [f"passage: {t}" for t in texts]
    vecs = _get_emb().encode(prefixed, normalize_embeddings=True, show_progress_bar=False)
    return vecs.astype("float32")


def _tok(text: str) -> list[str]:
    norm = unicodedata.normalize("NFKD", text)
    ascii_folded = "".join(ch for ch in norm if not unicodedata.combining(ch))
    return re.findall(r"\w+", ascii_folded.lower())


_COMMON_TYPOS = {
    "uel": "quel",
    "uell": "quelle",
    "uelle": "quelle",
    "quels": "quels",
    "quell": "quelle",
    "qul": "quel",
    "commnt": "comment",
    "commet": "comment",
    "combienn": "combien",
    "pourqoi": "pourquoi",
    "pourquio": "pourquoi",
    "recherchee": "recherche",
    "candiate": "candidate",
    "candiat": "candidat",
}


def _clean_typos(text: str) -> str:
    """Fix obvious keyboard typos on common question words while preserving casing/punctuation."""
    def repl(m: re.Match) -> str:
        word = m.group(0)
        fixed = _COMMON_TYPOS.get(word.lower())
        if not fixed:
            return word
        return fixed.capitalize() if word[0].isupper() else fixed

    return re.sub(r"\b[A-Za-zÀ-ÿ]+\b", repl, text)


_STOPWORDS = {
    "les", "des", "une", "pour", "avec", "dans", "par", "sur", "est", "sont",
    "quel", "quelle", "quels", "quelles", "comment", "pourquoi", "quand", "qui",
    "que", "quoi", "dont", "cette", "cet", "ces", "son", "ses", "leur", "leurs",
    "aux", "pas", "plus", "tout", "tous", "from", "with", "that", "this", "what",
    "which", "when", "where", "how", "the", "and", "for", "are", "was", "were",
}


def extract_highlight(passage_text: str, question: str, answer: str = "") -> tuple[str, str]:
    """
    Pick the sentence/line in passage_text that best answers question/answer,
    and return (contextual_excerpt, highlight_sentence).
    """
    clean_p = passage_text.strip()
    if not clean_p:
        return "", ""

    # Remove synthetic [D1 p.1] tags from answer before scoring
    clean_ans = re.sub(r"\[D\d+[,\s]+p\.?\s*\d+\]", " ", answer)
    q_terms = {t for t in _tok(question) if (len(t) >= 3 or t.isdigit()) and t not in _STOPWORDS}
    a_terms = {t for t in _tok(clean_ans) if (len(t) >= 3 or t.isdigit()) and t not in _STOPWORDS}
    all_terms = q_terms | a_terms

    # Split into natural lines/sentences without breaking inside emails/URLs (require whitespace after [.!?])
    segments: list[tuple[int, int, str]] = []
    for line_m in re.finditer(r"[^\n]+", clean_p):
        line_start = line_m.start()
        line_text = line_m.group(0)
        pos = 0
        for part in re.split(r"(?<=[.!?])\s+", line_text):
            seg = part.strip()
            idx = line_text.find(seg, pos) if seg else -1
            if idx != -1 and len(seg) >= 8:
                segments.append((line_start + idx, line_start + idx + len(seg), seg))
            pos += len(part) + 1

    if not segments:
        hl = clean_p[:240]
        return clean_p[:450], hl

    def score_seg(seg_text: str) -> float:
        toks = set(_tok(seg_text))
        if not toks or not all_terms:
            return 0.0
        # Give slightly higher weight to answer-grounded terms & numbers
        q_hits = len(toks & q_terms)
        a_hits = len(toks & a_terms) * 1.4
        num_hits = sum(1.5 for t in (toks & all_terms) if any(ch.isdigit() for ch in t))
        return q_hits + a_hits + num_hits

    best_idx = max(range(len(segments)), key=lambda i: score_seg(segments[i][2]))
    best_score = score_seg(segments[best_idx][2])
    start, end, hl = segments[best_idx]

    # Merge next line only if the winning segment is a very short label (< 20 chars) or low-score heading
    if (len(hl) < 20 or best_score < 2.0) and best_idx + 1 < len(segments):
        end = segments[best_idx + 1][1]
        hl = clean_p[start:end].strip()

    if len(hl) > 260:
        hl = hl[:260].rsplit(" ", 1)[0]

    # Build a <=480-char excerpt centered around [start, end] so hl is always inside it
    if len(clean_p) <= 480:
        excerpt = clean_p
    else:
        mid = (start + end) // 2
        w_start = max(0, min(mid - 240, len(clean_p) - 480))
        w_end = min(len(clean_p), w_start + 480)
        if w_start > 0:
            space = clean_p.find(" ", w_start)
            if space != -1 and space < start:
                w_start = space + 1
        if w_end < len(clean_p):
            space = clean_p.rfind(" ", end, w_end)
            if space != -1:
                w_end = space
        excerpt = clean_p[w_start:w_end].strip()

    return excerpt, hl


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


_SUMMARY_RE = re.compile(
    r"\b(sujet principal|de quoi parle|resum\w*|synthes\w*|objet du|main topic|summar\w*|overview)\b"
)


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
        self.doc_first_chunk: list[int] = []  # global index of first chunk per doc

        all_vecs = []
        for di, doc in enumerate(docs):
            data = load_document(doc["id"], docs_dir=docs_dir)
            if data["chunks"]:
                self.doc_first_chunk.append(len(self.chunks))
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
        self.vocab = sorted({t for doc_toks in tokenized for t in doc_toks if len(t) >= 4})

    # ------------------------------------------------------------------ #

    def _bm25_tokens(self, query: str) -> list[str]:
        """Tokenize query for BM25 without stopword noise, with fuzzy typo recovery."""
        raw = _tok(query)
        content = [t for t in raw if t not in _STOPWORDS and len(t) >= 2]
        tokens = content or raw
        out = []
        for t in tokens:
            out.append(t)
            if len(t) >= 4 and self.vocab and t not in self.vocab:
                matches = difflib.get_close_matches(t, self.vocab, n=1, cutoff=0.78)
                if matches:
                    out.append(matches[0])
        return out

    def _normalize_query_for_llm(self, query: str) -> str:
        """Fix obvious typos and recover misspelled corpus words (>=5 chars) for cleaner embeddings & LLM."""
        q = _clean_typos(query)
        if not self.vocab:
            return q

        def repl(m: re.Match) -> str:
            w = m.group(0)
            fold = _tok(w)
            if not fold or len(fold[0]) < 5 or fold[0] in self.vocab:
                return w
            matches = difflib.get_close_matches(fold[0], self.vocab, n=1, cutoff=0.78)
            return matches[0] if matches else w

        return re.sub(r"\b[A-Za-zÀ-ÿ]{5,}\b", repl, q)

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
            bm25_scores = self.bm25.get_scores(self._bm25_tokens(query))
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

            bm25_scores = self.bm25.get_scores(self._bm25_tokens(query))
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
        """Expand only short/anaphoric follow-ups using the last user topic (0ms overhead)."""
        if not history:
            return question
        q_tokens = _tok(question)
        follow_up_markers = {
            "il", "elle", "ils", "elles", "son", "sa", "ses", "leur", "leurs",
            "ce", "cet", "cette", "ces", "ca", "ça", "cela", "celui", "celle",
            "it", "its", "this", "that", "they", "their", "them",
        }
        needs_context = len(q_tokens) <= 4 or any(t in follow_up_markers for t in q_tokens)
        if not needs_context:
            return question
        last_user = next(
            (m.get("content", "").strip() for m in reversed(history)
             if m.get("role") == "user" and m.get("content", "").strip() != question.strip()),
            "",
        )
        return f"{last_user} — {question}" if last_user else question

    def _summary_passages(self, top_n: int = 4) -> list[dict]:
        """Pick opening/representative chunks from each document for global summary questions."""
        chosen_indices: list[int] = []
        for idx in self.doc_first_chunk:
            if idx not in chosen_indices:
                chosen_indices.append(idx)
        # Fill remaining slots evenly across the corpus
        if len(chosen_indices) < top_n and len(self.chunks) > len(chosen_indices):
            step = max(1, len(self.chunks) // top_n)
            for idx in range(0, len(self.chunks), step):
                if idx not in chosen_indices:
                    chosen_indices.append(idx)
                if len(chosen_indices) >= top_n:
                    break
        results = []
        for idx in chosen_indices[:top_n]:
            meta = self.doc_meta[self.doc_index[idx]]
            c = dict(self.chunks[idx])
            c["doc_id"] = meta["id"]
            c["doc_index"] = self.doc_index[idx]
            c["doc_name"] = meta["name"]
            c["score"] = 1.0
            results.append(c)
        return results

    def ask_stream(
        self,
        question: str,
        history: list[dict],
        k_candidates: int = 10,
        top_n: int = 4,
    ) -> tuple[list[dict], Generator]:
        cleaned_q = self._normalize_query_for_llm(question)
        folded_q = " ".join(_tok(cleaned_q))
        if _SUMMARY_RE.search(folded_q) and self.doc_first_chunk:
            relevant = self._summary_passages(top_n=top_n)
            gen = stream_answer(cleaned_q, relevant, self.doc_meta, history=history)
            return relevant, gen

        q = self.rewrite(cleaned_q, history)
        passages = self.retrieve(q, k_candidates=k_candidates, top_n=top_n, mode="hybrid_rerank")
        if not passages or passages[0]["score"] < MIN_RERANK_SCORE:
            return [], iter([NOT_FOUND])
        top_score = passages[0]["score"]
        cutoff = max(MIN_RERANK_SCORE, min(0.01, top_score * 0.25))
        relevant = [p for p in passages if p["score"] >= cutoff]
        gen = stream_answer(cleaned_q, relevant, self.doc_meta, history=history)
        return relevant, gen
