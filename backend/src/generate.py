import os
from typing import Generator

import ollama

MODEL = os.getenv("OLLAMA_MODEL", "llama3.2")
NOT_FOUND = "Je n'ai pas trouvé la réponse dans les documents."

SYSTEM = """Tu es un assistant d'analyse documentaire expert.
L'utilisateur a chargé un ou plusieurs PDF. Des extraits pertinents te sont fournis avec leur référence (numéro de document et page).
Réponds en français, de façon concise et structurée.
Pour chaque fait issu des documents, cite la source au format [D1 p.12] (D = numéro du document, p = page).
Si la réponse n'est pas dans les extraits, dis-le clairement."""


def build_prompt(question: str, passages: list[dict], docs: list[dict]) -> str:
    # Build a legend: D1 = filename, D2 = ...
    legend_lines = []
    for i, d in enumerate(docs):
        legend_lines.append(f"D{i+1} = {d['name']}")
    legend = "\n".join(legend_lines)

    blocks = []
    for p in passages:
        di = p.get("doc_index", 0)
        label = f"[D{di+1} p.{p['page']}]"
        blocks.append(f"{label}\n{p['text']}")

    context = "\n\n---\n\n".join(blocks)
    return f"Documents chargés :\n{legend}\n\nExtraits :\n{context}\n\nQuestion : {question}"


def stream_answer(
    question: str, passages: list[dict], docs: list[dict]
) -> Generator[str, None, None]:
    if not passages:
        yield NOT_FOUND
        return

    prompt = build_prompt(question, passages, docs)
    stream = ollama.chat(
        model=MODEL,
        messages=[
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": prompt},
        ],
        stream=True,
    )
    for chunk in stream:
        token = chunk.message.content
        if token:
            yield token


def complete(prompt: str) -> str:
    """Non-streaming completion for eval / testing."""
    resp = ollama.chat(
        model=MODEL,
        messages=[{"role": "user", "content": prompt}],
    )
    return resp.message.content
