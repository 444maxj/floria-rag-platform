"""Evaluation and ablation script for RAG Platform v2 (Recall@k, MRR, latency, multi-doc)."""
import os
import sys

if os.name == "nt":
    os.environ.setdefault("HF_HOME", r"E:\huggingface_cache")
    os.environ.setdefault("TEMP", r"E:\temp")
    os.environ.setdefault("TMP", r"E:\temp")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import argparse
import csv
import hashlib
import json
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.pipeline import ChatRAG, index_document

DEFAULT_QA = Path("data/eval/qa.json")
DEFAULT_UPLOADS = Path("data/uploads")
EVAL_CACHE = Path("data/eval/cache")


def _doc_list(item: dict) -> list[str]:
    """Return ordered list of PDF filenames for a QA item (single or multi-doc)."""
    if "docs" in item and item["docs"]:
        return list(item["docs"])
    single = item.get("doc") or item.get("pdf")
    return [single] if single else []


def _gold_targets(item: dict, doc_names: list[str]) -> set[tuple[str, int]]:
    """
    Normalize gold_pages into {(doc_name, page), ...}.
    Supports:
      - [4, 5] when single document (or defaults to doc_names[0])
      - [{"doc": "a.pdf", "page": 4}, ...]
      - {"a.pdf": [4, 5], "b.pdf": [2]}
    """
    raw = item.get("gold_pages")
    if not raw:
        return set()
    if isinstance(raw, dict):
        return {(doc, int(p)) for doc, pages in raw.items() for p in pages}
    targets: set[tuple[str, int]] = set()
    for entry in raw:
        if isinstance(entry, dict):
            targets.add((entry["doc"], int(entry["page"])))
        elif isinstance(entry, str) and ":" in entry:
            doc, page = entry.rsplit(":", 1)
            targets.add((doc, int(page)))
        elif doc_names:
            targets.add((doc_names[0], int(entry)))
    return targets


def _ensure_indexed(
    pdf_name: str,
    uploads_dir: Path,
    cache_dir: Path,
    chunk_size: int,
    overlap: int,
) -> dict | None:
    """Index a PDF once per (name, chunk_size, overlap) and return ChatRAG doc metadata."""
    pdf_path = uploads_dir / pdf_name
    if not pdf_path.exists():
        print(f"[SKIP] Fichier introuvable : {pdf_path}")
        return None

    with pdf_path.open("rb") as source:
        content_hash = hashlib.file_digest(source, "sha256").hexdigest()
    key = f"{pdf_name}_{content_hash}_{chunk_size}_{overlap}"
    doc_id = hashlib.sha1(key.encode("utf-8")).hexdigest()[:16]
    doc_cache = cache_dir / doc_id
    meta_file = doc_cache / "meta.json"

    if meta_file.exists() and (doc_cache / "emb.npy").exists():
        return json.loads(meta_file.read_text(encoding="utf-8"))

    n_pages = index_document(
        str(pdf_path),
        doc_id,
        chunk_size=chunk_size,
        overlap=overlap,
        docs_dir=cache_dir,
    )
    meta = {"id": doc_id, "name": pdf_name, "pages": n_pages}
    meta_file.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    return meta


def evaluate(
    qa_items: list[dict],
    uploads_dir: Path,
    mode: str = "hybrid_rerank",
    chunk_size: int = 800,
    overlap: int = 150,
    top_n: int = 5,
    k_candidates: int = 20,
    split: str = "all",
    cache_dir: Path = EVAL_CACHE,
) -> dict:
    """Run retrieval evaluation on filtered QA items and return summary + per-item details."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    rags: dict[tuple[str, ...], ChatRAG] = {}

    filtered = [
        it for it in qa_items
        if split == "all" or it.get("split", "dev") == split
    ]

    hits: list[bool] = []
    doc_hits: list[bool] = []
    rr: list[float] = []
    latencies: list[float] = []
    details: list[dict] = []
    unanswerable_count = 0
    multi_doc_count = 0

    for item in filtered:
        doc_names = _doc_list(item)
        gold = _gold_targets(item, doc_names)
        if not gold:
            unanswerable_count += 1
            continue

        key = tuple(doc_names)
        if key not in rags:
            metas = []
            for name in doc_names:
                m = _ensure_indexed(name, uploads_dir, cache_dir, chunk_size, overlap)
                if m is None:
                    metas = []
                    break
                metas.append(m)
            if not metas:
                continue
            rags[key] = ChatRAG(metas, docs_dir=cache_dir)

        rag = rags[key]
        t0 = time.perf_counter()
        passages = rag.retrieve(
            item["question"],
            k_candidates=k_candidates,
            top_n=top_n,
            mode=mode,
        )
        elapsed = time.perf_counter() - t0
        latencies.append(elapsed)

        retrieved_pairs = [(p["doc_name"], int(p["page"])) for p in passages]
        gold_docs = {d for d, _ in gold}
        is_hit = any(pair in gold for pair in retrieved_pairs)
        is_doc_hit = any(d in gold_docs for d, _ in retrieved_pairs)
        rank = next((i + 1 for i, pair in enumerate(retrieved_pairs) if pair in gold), None)

        hits.append(is_hit)
        if len(doc_names) > 1:
            multi_doc_count += 1
            doc_hits.append(is_doc_hit)
        rr.append(1.0 / rank if rank else 0.0)

        details.append({
            "question": item["question"],
            "docs": doc_names,
            "type": item.get("type", ""),
            "split": item.get("split", "dev"),
            "gold": [[d, p] for d, p in sorted(gold)],
            "retrieved": [
                {"doc": p["doc_name"], "page": p["page"], "score": round(p["score"], 4)}
                for p in passages
            ],
            "hit": is_hit,
            "reciprocal_rank": round(1.0 / rank if rank else 0.0, 4),
            "latency_s": round(elapsed, 4),
        })

    n = len(hits)
    summary = {
        "mode": mode,
        "split": split,
        "chunk_size": chunk_size,
        "overlap": overlap,
        "top_n": top_n,
        "evaluated": n,
        "unanswerable_skipped": unanswerable_count,
        "multi_doc_evaluated": multi_doc_count,
        "recall_at_k": round(sum(hits) / n, 4) if n else 0.0,
        "mrr": round(sum(rr) / n, 4) if n else 0.0,
        "multi_doc_hit": round(sum(doc_hits) / len(doc_hits), 4) if doc_hits else None,
        "avg_latency_s": round(sum(latencies) / n, 4) if n else 0.0,
    }
    return {"summary": summary, "details": details}


def _append_csv(csv_path: Path, summary: dict) -> None:
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    header = [
        "Configuration", "Split", "ChunkSize", "Overlap",
        f"Recall@{summary['top_n']}", "MRR", "MultiDocHit", "Latence(s)", "Questions",
    ]
    write_header = not csv_path.exists() or csv_path.stat().st_size == 0
    with csv_path.open("a", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        if write_header:
            writer.writerow(header)
        writer.writerow([
            summary["mode"],
            summary["split"],
            summary["chunk_size"],
            summary["overlap"],
            f"{summary['recall_at_k']:.4f}",
            f"{summary['mrr']:.4f}",
            f"{summary['multi_doc_hit']:.4f}" if summary["multi_doc_hit"] is not None else "",
            f"{summary['avg_latency_s']:.4f}",
            summary["evaluated"],
        ])


def main():
    parser = argparse.ArgumentParser(description="RAG Platform retrieval evaluation & ablation")
    parser.add_argument("--qa", type=Path, default=DEFAULT_QA)
    parser.add_argument("--uploads", type=Path, default=DEFAULT_UPLOADS)
    parser.add_argument("--mode", choices=ChatRAG.VALID_MODES, default="hybrid_rerank")
    parser.add_argument("--ablation", action="store_true", help="Run bm25 -> dense -> hybrid -> hybrid_rerank")
    parser.add_argument("--chunk-size", type=int, default=800)
    parser.add_argument("--overlap", type=int, default=150)
    parser.add_argument("--top-n", type=int, default=5)
    parser.add_argument("--k-candidates", type=int, default=20)
    parser.add_argument("--split", choices=["dev", "test", "all"], default="all")
    parser.add_argument("--out", type=Path, default=Path("data/eval/results.json"))
    parser.add_argument("--csv", type=Path, default=None, help="Append summary row(s) to CSV")
    args = parser.parse_args()

    if not args.qa.exists():
        print(f"QA file introuvable : {args.qa}")
        return

    qa_items = json.loads(args.qa.read_text(encoding="utf-8"))
    modes = list(ChatRAG.VALID_MODES) if args.ablation else [args.mode]

    all_runs = []
    for mode in modes:
        res = evaluate(
            qa_items,
            uploads_dir=args.uploads,
            mode=mode,
            chunk_size=args.chunk_size,
            overlap=args.overlap,
            top_n=args.top_n,
            k_candidates=args.k_candidates,
            split=args.split,
        )
        s = res["summary"]
        all_runs.append(res)
        md_info = f" | MultiDocHit@{s['top_n']}: {s['multi_doc_hit']:.2%}" if s["multi_doc_hit"] is not None else ""
        print(
            f"[{s['mode']:13s} | split={s['split']} | chunk={s['chunk_size']}] "
            f"n={s['evaluated']} | Recall@{s['top_n']}: {s['recall_at_k']:.2%} | "
            f"MRR: {s['mrr']:.3f}{md_info} | Latence: {s['avg_latency_s']:.3f}s"
        )
        if args.csv:
            _append_csv(args.csv, s)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(all_runs if args.ablation else all_runs[0], ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Résultats détaillés écrits dans {args.out}")


if __name__ == "__main__":
    main()
