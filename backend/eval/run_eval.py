"""Simple eval script for v2 pipeline."""
import sys, os
os.environ.setdefault("HF_HOME", r"E:\huggingface_cache")
os.environ.setdefault("TEMP", r"E:\temp")
sys.path.insert(0, str(__import__("pathlib").Path(__file__).parent.parent))

import json
from pathlib import Path
from src.pipeline import index_document, ChatRAG

QA_FILE = Path("data/eval/qa.json")
UPLOAD_DIR = Path("data/uploads")


def main():
    if not QA_FILE.exists():
        print("No QA file found at", QA_FILE)
        return

    with open(QA_FILE, encoding="utf-8") as f:
        qa_items = json.load(f)

    results = []
    for item in qa_items:
        pdf = UPLOAD_DIR / item["pdf"]
        if not pdf.exists():
            print(f"Skipping {item['pdf']} (not found)")
            continue

        doc_id = "eval_" + pdf.stem
        try:
            n_pages = index_document(str(pdf), doc_id)
        except Exception as e:
            print(f"Index failed for {item['pdf']}: {e}")
            continue

        rag = ChatRAG([{"id": doc_id, "name": item["pdf"], "pages": n_pages}])
        passages, gen = rag.ask_stream(item["question"], [])
        answer = "".join(gen)
        results.append({
            "question": item["question"],
            "answer": answer,
            "expected": item.get("answer", ""),
            "sources": [{"page": p["page"]} for p in passages],
        })
        print(f"Q: {item['question'][:60]}")
        print(f"A: {answer[:120]}\n")

    out = Path("data/eval/results.json")
    out.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Results written to {out}")


if __name__ == "__main__":
    main()
