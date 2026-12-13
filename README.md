# RAG Platform - Analyse Documentaire Intelligente sur PDF

Plateforme d'analyse et d'interrogation de documents PDF en langage naturel utilisant une architecture RAG (Retrieval-Augmented Generation) hybride, un LLM local via Ollama et une interface web moderne synchronisée avec le visualiseur de documents.

## Architecture

- **Backend :** FastAPI, PyMuPDF, LangChain Text Splitters, BM25, FAISS, Sentence-Transformers (`intfloat/multilingual-e5-base`), Cross-Encoder (`BAAI/bge-reranker-v2-m3`), Ollama (`llama3.2` par défaut, configurable via `OLLAMA_MODEL`).
- **Frontend :** React 19 + TypeScript + Vite + Tailwind CSS + Lucide Icons + React-PDF.
- **Évaluation :** Ragas, métriques Recall@k, MRR, latence.
- **Conteneurisation :** Docker & Docker Compose (Backend, Frontend, Ollama).

---

## Démarrage rapide

### 1. Prérequis
- **Python 3.11**
- **Node.js 20+**
- **Ollama** installé et en cours d'exécution avec le modèle par défaut `llama3.2` (ou `mistral` en définissant `OLLAMA_MODEL=mistral`) :
  ```powershell
  ollama pull llama3.2
  ```

### 2. Lancer le Backend
```powershell
cd backend
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --port 8000
```
L'API est accessible sur http://localhost:8000 (documentation Swagger sur `/docs`).

### 3. Lancer le Frontend
```powershell
cd frontend
npm run dev
```
L'application web est accessible sur http://localhost:5173.

---

## Déploiement Docker

Pour lancer l'ensemble des services (Ollama, API FastAPI, Frontend Nginx) :

```powershell
docker compose up --build
```
Accès à l'application sur http://localhost.

---

## Tests & Évaluation

### Tests unitaires
```powershell
cd backend
pytest -q
```

### Benchmark de récupération (Recall@5, MRR, Latence)
```powershell
cd backend
python -m eval.run_eval
```
