from src.extract import extract_pdf
from src.chunk import make_chunks

def test_extract_and_chunk(tmp_path):
    # Test unitaire sur fonction de chunking
    mock_pages = [
        {"page": 1, "text": "Ceci est un document de test pour valider le pipeline RAG.", "source": "test.pdf"},
        {"page": 2, "text": "Le chunking découpe le texte en plusieurs segments avec recouvrement.", "source": "test.pdf"}
    ]
    chunks = make_chunks(mock_pages, chunk_size=50, overlap=10)
    assert len(chunks) >= 2
    assert all("page" in c and c["text"] for c in chunks)
