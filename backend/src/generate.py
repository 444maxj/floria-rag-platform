import os
from typing import Generator

import ollama

MODEL = os.getenv("OLLAMA_MODEL", "llama3.2")
NOT_FOUND = "Je n'ai pas trouvé cette information dans les documents fournis."

SYSTEM = f"""Tu es un assistant d'analyse documentaire rigoureux.
Règles strictes :
1. Réponds UNIQUEMENT à partir des EXTRAITS fournis. N'invente rien, n'extrapole pas et n'ajoute aucun commentaire sur l'orthographe ou la forme des mots.
2. Va droit au but : n'écris jamais « Selon les extraits fournis », « semble être » ni « Cela suggère que ».
3. Cite la source exacte après chaque fait au format [D1 p.3] (D = numéro du document, p = page).
4. Si l'information n'est pas dans les extraits, réponds exactement : "{NOT_FOUND}"
5. Réponds dans la même langue que la question (français ou anglais), de manière synthétique (3 à 5 phrases ou puces avec sauts de ligne, sans recopier de longues listes brutes).
6. Si la question contient des fautes de frappe ou des mots tronqués, interprète-la naturellement sans jamais le mentionner.
7. Si l'utilisateur demande un nom, prénom, titre ou coordonnée présent en en-tête d'un document, donne l'identité complète et exacte (prénom(s) et nom) telle qu'elle figure dans l'extrait.

Exemple de réponse attendue :
- Le contrat est conclu pour une durée de 12 mois [D1 p.3].
- Chaque partie peut résilier avec un préavis écrit de 60 jours [D2 p.7]."""

OLLAMA_OPTIONS = {
    "temperature": 0.1,
    "top_p": 0.9,
    "repeat_penalty": 1.1,
    "num_ctx": int(os.getenv("OLLAMA_NUM_CTX", "2048")),
}


def build_prompt(question: str, passages: list[dict], docs: list[dict]) -> str:
    legend = "\n".join(f"D{i + 1} = {d['name']}" for i, d in enumerate(docs))
    blocks = [
        f"[D{p.get('doc_index', 0) + 1} p.{p['page']}]\n{p['text']}"
        for p in passages
    ]
    context = "\n\n---\n\n".join(blocks)
    return f"DOCUMENTS :\n{legend}\n\nEXTRAITS :\n{context}\n\nQUESTION : {question}"


def _clean_history(history: list[dict] | None, limit: int = 4) -> list[dict]:
    if not history:
        return []
    cleaned = []
    for m in history[-limit:]:
        role = m.get("role")
        content = (m.get("content") or "").strip()
        if role in ("user", "assistant") and content:
            cleaned.append({"role": role, "content": content})
    return cleaned


def stream_answer(
    question: str,
    passages: list[dict],
    docs: list[dict],
    history: list[dict] | None = None,
) -> Generator[str, None, None]:
    if not passages:
        yield NOT_FOUND
        return

    prompt = build_prompt(question, passages, docs)
    messages = [
        {"role": "system", "content": SYSTEM},
        *_clean_history(history),
        {"role": "user", "content": prompt},
    ]
    stream = ollama.chat(
        model=MODEL,
        messages=messages,
        options=OLLAMA_OPTIONS,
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
        options={"temperature": 0.0, "num_ctx": OLLAMA_OPTIONS["num_ctx"]},
    )
    return resp.message.content
