import ollama

MODEL = "mistral"
NOT_FOUND = "Je n'ai pas trouvé cette information dans le document."

SYSTEM = f"""Tu es un assistant d'analyse documentaire.
Réponds UNIQUEMENT à partir des extraits fournis.
Si l'information n'est pas dans les extraits, réponds exactement : "{NOT_FOUND}"
Cite la source après chaque affirmation sous la forme [p. X].
Réponds dans la langue de la question. Sois précis et concis."""


def build_prompt(question: str, passages: list[dict]) -> str:
    ctx = "\n\n".join(f"[p. {p['page']}] {p['text']}" for p in passages)
    return f"EXTRAITS :\n{ctx}\n\nQUESTION : {question}\n\nRÉPONSE :"


def stream_answer(question: str, passages: list[dict]):
    stream = ollama.chat(
        model=MODEL, stream=True, options={"temperature": 0.1},
        messages=[
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": build_prompt(question, passages)},
        ],
    )
    for part in stream:
        yield part["message"]["content"]


def complete(prompt: str) -> str:
    r = ollama.chat(model=MODEL, options={"temperature": 0},
                    messages=[{"role": "user", "content": prompt}])
    return r["message"]["content"].strip()
