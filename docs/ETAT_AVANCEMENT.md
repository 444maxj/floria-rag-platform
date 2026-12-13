# État d'avancement du projet — `rag-platform`

> **Projet :** Analyse documentaire intelligente (RAG hybride sur PDF, local & souverain)  
> **Dossier racine :** `E:\rag-platform`  
> **Dernière mise à jour :** 13 décembre 2026  
> **Dernier commit Git :** `b20b2d3` (`feat: v2 rewrite - multi-conv SQLite, multi-doc RAG, 3D constellation UI`)

---

## 1. Vue d'ensemble

Le socle technique **v2** (multi-conversations, multi-documents par conversation, persistance SQLite, indexation sur disque et interface React + 3D) est **implémenté et fonctionnel**.  
Les phases restantes concernent principalement **l'évaluation scientifique** (jeu de test complet, métriques RAGAS, ablation réelle), **les tests end-to-end / Docker** et **la rédaction du rapport LaTeX**.

| Module | Avancement | Statut |
|---|---|---|
| Environnement & modèles locaux (Ollama + HF sur `E:`) | 100 % | ✅ Opérationnel |
| Pipeline RAG Backend v2 (Extraction, Chunking, Hybride + Rerank) | 100 % | ✅ Opérationnel |
| API FastAPI + Persistance SQLite + Streaming SSE | 95 % | ✅ Opérationnel (quelques ajustements mineurs) |
| Frontend React + TypeScript + Tailwind + Constellation 3D | 95 % | ✅ Compile sans erreur (`vite build` OK) |
| Tests unitaires (`pytest`) | 60 % | 🟡 1 test unitaire passant (`make_chunks`) |
| Évaluation & Ablation (`qa.json`, `run_eval.py`, RAGAS, `results.csv`) | 25 % | 🟡 Squelette en place, jeu de test réel à compléter |
| Conteneurisation (`Dockerfile`, `docker-compose.yml`) | 85 % | 🟡 Fichiers prêts, build Docker complet à valider |
| Documentation (`README.md`, `docs/cdc.tex`, rapport) | 30 % | 🟡 `README.md` prêt, `cdc.tex` minimal, rapport à rédiger |

---

## 2. État détaillé par composant

### 2.1 Infrastructure & Modèles locaux
- [x] **Python 3.11** avec environnement virtuel `backend/.venv`
- [x] **Node.js / npm** pour le frontend Vite + React 19 + TypeScript
- [x] **Ollama** configuré avec modèles locaux stockés sur `E:` (`llama3.2` par défaut via `OLLAMA_MODEL`, `mistral` disponible)
- [x] **Caches HuggingFace & temp** redirigés sur `E:` (`HF_HOME=E:\huggingface_cache`, `TEMP/TMP=E:\temp`) dans `main.py`, `pipeline.py` et `run_eval.py`
- [x] Modèles d'embeddings et reranking utilisés : `intfloat/multilingual-e5-base` et `BAAI/bge-reranker-v2-m3`

### 2.2 Backend (`E:\rag-platform\backend`)
- [x] **`src/extract.py`** : Extraction PDF via PyMuPDF (`import pymupdf as fitz`), nettoyage des césures/espaces, suppression des en-têtes et pieds de page répétés (`remove_repeated_lines`), détection des PDF sans texte extractible.
- [x] **`src/chunk.py`** : Découpage via `RecursiveCharacterTextSplitter` (`make_chunks`, défaut `chunk_size=800`, `overlap=150`) avec conservation du numéro de page et de la source.
- [x] **`src/db.py`** : Base SQLite (`data/app.db`) avec schéma relationnel :
  - `chats` (`id`, `title`, `created_at`, `updated_at`)
  - `documents` (`id`, `chat_id` FK cascade, `name`, `pages`, `created_at`)
  - `messages` (`id`, `chat_id` FK cascade, `role`, `content`, `sources` JSON, `created_at`)
  - État actuel de `data/app.db` : `1` conversation, `1` document, `2` messages.
- [x] **`src/pipeline.py`** :
  - `index_document(pdf_path, doc_id)` : extraction + chunking + embeddings `passage:` persistés sur disque (`data/docs/{doc_id}/chunks.json` + `emb.npy`).
  - `ChatRAG` : agrégation en mémoire des documents d'une conversation, index dense `FAISS` (`IndexFlatIP`) + lexical `BM25Okapi`, fusion **RRF** (*Reciprocal Rank Fusion*), reranking cross-encoder, réécriture légère de question (`rewrite`) et génération streamée.
- [x] **`src/generate.py`** : Prompt système multi-documents avec légende (`D1 = ...`) et citations `[D1 p.12]`, streaming Ollama (`stream_answer`) et complétion (`complete`).
- [x] **`app/main.py`** : API REST FastAPI + SSE :
  - `GET /api/health`
  - `POST/GET/PATCH/DELETE /api/chats` et `/api/chats/{chat_id}`
  - `POST/DELETE /api/chats/{chat_id}/documents` (upload multi-PDF)
  - `GET /api/documents/{doc_id}/file`
  - `POST /api/chats/{chat_id}/ask` (streaming SSE `data:` + `event: sources` + `event: done`, sauvegarde auto en SQLite, renommage automatique sur la 1ère question).

### 2.3 Frontend (`E:\rag-platform\frontend`)
- [x] **Configuration** : React 19, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), proxy `/api` → `http://localhost:8000` (`vite.config.ts`).
- [x] **Design & Effets (`src/index.css`, `src/lib/spot.ts`, `src/lib/colors.ts`)** : Thème sombre (`atmos`, `obsidian`, `graphite`, `coral`, `lime`), cartes `.glass`, bordures `.hairline`, effet spotlight `.spot`, squelettes `.shimmer`, palette couleur par document (`DOC_COLORS`).
- [x] **Gestion d'état (`src/hooks/useWorkspace.ts`, `src/lib/api.ts`)** : Chargement des conversations au démarrage, mémorisation de la conversation active dans `localStorage` (`rag_patform.activeChat`), upload multi-fichiers, streaming SSE, renommage et suppression.
- [x] **Composants UI (`src/components/`)** :
  - `Sidebar.tsx` : historique groupé par période (*Aujourd'hui*, *7 derniers jours*, *Plus ancien*), barre active animée (`framer-motion`), renommage par double-clic, suppression.
  - `DocTray.tsx` : pastilles colorées numérotées par document + ajout/suppression de PDF.
  - `ChatPanel.tsx` : zone de discussion, suggestions de démarrage, glisser-déposer de PDF.
  - `Message.tsx` : parsing des citations `[D1 p.12]` en boutons cliquables colorés, panneau dépliable des sources, bouton *Copier*.
  - `PdfViewer.tsx` : visionneuse `react-pdf` multi-onglets avec navigation par page et zoom.
  - `Constellation.tsx` : sphère 3D interactive (`@react-three/fiber` + `three`) représentant les pages colorées par document et mettant en avant les pages citées.
  - `App.tsx` : écran d'accueil (*HeroScreen*) + workspace complet avec tiroir PDF escamotable.

### 2.4 Tests, Évaluation & Déploiement
- [x] **Tests (`backend/tests/test_pipeline.py`)** : `pytest -v` passe (`5 passed in 16.56s`) — `make_chunks`, `extract_pdf` (suppression en-têtes répétés), `ChatRAG.retrieve` sur les 4 modes (`bm25`, `dense`, `hybrid`, `hybrid_rerank`) en multi-doc, **suppression d'un document + conservation/résolution des anciennes citations par `doc_id`**, et `run_eval.evaluate`.
- [x] **Build Frontend** : `tsc -b && vite build` passe sans erreur (`dist/` généré).
- [x] **Docker** : `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf` (avec `proxy_buffering off` pour SSE) et `docker-compose.yml` (services `ollama`, `api`, `web`) créés.
- [x] **Script d'évaluation (`backend/eval/run_eval.py`)** : réécrit avec `Recall@k`, `MRR`, `MultiDocHit`, latence, splits `dev`/`test`, support multi-documents et modes d'ablation (`bm25` → `dense` → `hybrid` → `hybrid_rerank`).
- [ ] **Jeu de test & Campagne d'évaluation (`backend/data/eval/qa.json`, `docs/results.csv`)** :
  - `docs/results.csv` remis à zéro (en-tête uniquement) pour éviter toute confusion avec des valeurs factices.
  - Il reste à annoter 40–60 questions réelles par `gold_pages` (splits `dev` et `test`) et à lancer l'ablation réelle + RAGAS + vérification manuelle sur ~20 réponses.
- [x] **Rapport (`docs/rapport.tex`)** : Chapitre Architecture & Protocole d'évaluation rédigés ; section Résultats à compléter après la campagne sur `qa.json`.

---

## 3. Points d'attention / écarts identifiés

1. **Pipeline d'évaluation prêt pour la campagne réelle** :
   - `qa.json` et `run_eval.py` sont alignés (`docs`, `gold_pages`, `split`), et `results.csv` a été nettoyé (en-tête seul).
2. **Corrections rapides appliquées** :
   - **Git / `.gitignore`** : chemins complets ajoutés (`backend/data/app.db`, `backend/data/docs/`, `backend/*.log`, `backend/*.err`, `frontend/*.log`, `frontend/*.err`) et fichiers retirés du suivi Git (`git rm --cached`). *(Note : `backend/data/app.db` reste présent dans le commit `b20b2d3` — nettoyer l'historique si le dépôt est partagé avec des documents privés.)*
   - **Citations par `doc_id`** : `doc_id` et `score` enregistrés dans chaque source (`pipeline.py` / `main.py`) et résolution stricte par `doc_id` dans `Message.tsx`, `PdfViewer.tsx`, `Constellation.tsx` et `App.tsx`.
   - **Bug corrigé dans `load_document`** (`pipeline.py`) : `open(..., encoding="utf-8")` au lieu de passer `"utf-8"` en mode positionnel.
   - **Portabilité Docker** : redirections `E:\` (`HF_HOME`, `TEMP`, `TMP`) limitées à Windows (`os.name == "nt"`), chemins configurables par variables d'environnement (`RAG_DB_PATH`, `RAG_DOCS_DIR`, `RAG_UPLOAD_DIR`, `HF_HOME`, `OLLAMA_MODEL`) et intégrés dans `docker-compose.yml`.
   - **Modèle par défaut** : `README.md` aligné sur `llama3.2` (configurable via `OLLAMA_MODEL`).
3. **Configuration SQLite en développement** :
   - En développement local avec SQLite (`app.db`), éviter plusieurs workers Uvicorn (`--workers 1`) pour prévenir les verrous `database is locked`.

---

## 4. Prochaines étapes recommandées (par priorité)

1. **Annoter le jeu de test réel (`backend/data/eval/qa.json`)** :
   - Constituer **40 à 60 questions** sur 3 à 5 PDF multi-pages avec `gold_pages` (plutôt que des extraits) et séparation `split: "dev"` / `"test"`.
2. **Exécuter la campagne d'évaluation et l'ablation** :
   - Régler les paramètres sur `--split dev` en ne changeant qu'un seul paramètre à la fois (`bm25` → `dense` → `hybrid` → `hybrid_rerank`, puis taille de chunk).
   - Valider sur `--split test`, exporter dans `docs/results.csv`, lancer RAGAS et vérifier ~20 réponses manuellement.
3. **Valider Docker & finaliser le rapport** :
   - Tester `docker compose up --build` de bout en bout.
   - Compléter la section Résultats de `docs/rapport.tex` et préparer la soutenance.
