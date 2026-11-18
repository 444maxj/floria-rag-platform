import json, time
from src.pipeline import RAG

def main():
    qa = json.load(open("data/eval/qa.json", encoding="utf-8"))
    rags: dict[str, RAG] = {}
    hits, rr, lat = [], [], []

    for item in qa:
        if not item.get("gold_pages"):
            continue
        rag = rags.setdefault(item["doc"], RAG.from_path(f"data/uploads/{item['doc']}"))
        t = time.time()
        passages = rag.retrieve(item["question"], top_n=5)
        lat.append(time.time() - t)
        pages = [p["page"] for p in passages]
        hits.append(any(g in pages for g in item["gold_pages"]))
        rank = next((i + 1 for i, p in enumerate(pages) if p in item["gold_pages"]), None)
        rr.append(1 / rank if rank else 0)

    if hits:
        print(f"Recall@5 : {sum(hits)/len(hits):.2%}")
        print(f"MRR      : {sum(rr)/len(rr):.3f}")
        print(f"Latence retrieval moyenne : {sum(lat)/len(lat):.2f}s")
    else:
        print("Aucune question avec gold_pages trouvée dans le jeu de test.")

if __name__ == "__main__":
    main()
