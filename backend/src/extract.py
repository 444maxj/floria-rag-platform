import re
from collections import Counter
import fitz  # PyMuPDF


def clean(text: str) -> str:
    text = re.sub(r"-\n(\w)", r"\1", text)      # césures
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def remove_repeated_lines(pages: list[dict], ratio: float = 0.5) -> list[dict]:
    """Supprime en-têtes / pieds de page présents sur > ratio des pages."""
    if len(pages) < 4:
        return pages
    counter = Counter()
    for p in pages:
        counter.update({l.strip() for l in p["text"].split("\n") if l.strip()})
    limit = len(pages) * ratio
    repeated = {l for l, c in counter.items() if c > limit and len(l) < 120}
    for p in pages:
        lines = [l for l in p["text"].split("\n") if l.strip() not in repeated]
        p["text"] = "\n".join(lines)
    return pages


def extract_pdf(path: str) -> list[dict]:
    doc = fitz.open(path)
    pages = []
    for i, page in enumerate(doc, start=1):
        text = clean(page.get_text("text"))
        if text:
            pages.append({"page": i, "text": text, "source": path})
    n_pages = len(doc)
    doc.close()
    if not pages:
        raise ValueError("Aucun texte extractible (PDF scanné ? OCR requis).")
    pages = remove_repeated_lines(pages)
    for p in pages:
        p["n_pages"] = n_pages
    return pages
