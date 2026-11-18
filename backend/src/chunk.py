from langchain_text_splitters import RecursiveCharacterTextSplitter


def make_chunks(pages: list[dict], chunk_size: int = 800, overlap: int = 150) -> list[dict]:
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=overlap,
        separators=["\n\n", "\n", ". ", " ", ""],
    )
    chunks = []
    for p in pages:
        for j, txt in enumerate(splitter.split_text(p["text"])):
            chunks.append({
                "id": f'{p["page"]}-{j}',
                "text": txt,
                "page": p["page"],
                "source": p["source"],
            })
    return chunks
