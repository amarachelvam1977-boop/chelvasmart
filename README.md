# ChelvaSmart — Trilingual AI Agent for Funding & Digital Marketing

**Live Browser App (GitHub Pages):** [https://amarachelvam1977-boop.github.io/chelvasmart/](https://amarachelvam1977-boop.github.io/chelvasmart/)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/amarachelvam1977-boop/chelvasmart)

**ChelvaSmart** is a complete full-stack, trilingual AI agent supporting **English**, **தமிழ் (Tamil)**, and **සිංහල (Sinhala)** for **funding readiness** and **digital marketing growth**.

It runs **two ways** from the exact same codebase:
1. **Zero-Server Live Web App** on GitHub Pages (instant, free, works in any browser).
2. **Full FastAPI Server** (`app/`) adding persistent **SQLite chat history**, **PDF & DOCX RAG uploads (up to 15 MB)**, **live DuckDuckGo web search**, **multi-provider AI** (Google Gemini, OpenAI/Groq/OpenRouter/DeepSeek, Ollama, or Smart Mode), and a REST API (`/api/*`).

---

## Features

- **Full Trilingual UI & Auto-Detection** — Switch between **EN**, **தமிழ்**, and **සිංහල**, or type directly in any script.
- **3-Lang Pack Mode** — Generates ad copy & WhatsApp promos in English, Tamil, and Sinhala together.
- **5 Specialized Modes** — **Funding**, **Ads**, **Budget & ROI**, **Content & SEO**, and **Proposals**.
- **Interactive Budget & ROI Planner** — LKR, USD, INR, and GBP channel sliders + `/api/calculator` endpoint.
- **PDF, DOCX & Text RAG** (Server Mode) — Upload grant guidelines, pitch decks, CSVs, and notes with Unicode-aware trilingual TF-IDF retrieval.
- **Live Web Search** (Server Mode) — DuckDuckGo search toggle for current grants, schemes, and market info.
- **Voice Input & Text-to-Speech** — Supports `en-US`, `ta-LK`/`ta-IN`, and `si-LK` where available.
- **Connect Remote Server to GitHub Pages** — Paste your Render / Railway / Fly.io URL in **Settings → ChelvaSmart Backend Server URL** to unlock Server Mode directly from the live GitHub Pages app!

---

## Convenient Server Setup (Pick Any Option)

### Option 1: One-Command Local Run

**Linux / macOS:**
```bash
./start.sh
```

**Windows:**
```bat
start.bat
```

Or manually:
```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # Optional: add GEMINI_API_KEY or OPENAI_API_KEY
python run.py
```

Open **`http://127.0.0.1:8000`** (API docs at `http://127.0.0.1:8000/docs`).

### Option 2: Docker / Self-Hosted VPS

```bash
cp .env.example .env
docker compose up -d --build
```

Data persists automatically in the `chelvasmart_data` Docker volume.

### Option 3: One-Click Cloud HTTPS Server

- **Render (Easiest — Free HTTPS URL):** Click the **Deploy to Render** button above (or **New → Blueprint** and select this repo; `render.yaml` is detected automatically).
- **Railway:** **New Project → Deploy from GitHub** (`Dockerfile` & `railway.json` are detected automatically).
- **Fly.io (Pre-tuned for Singapore `sin`, fast latency to Sri Lanka):**
  ```bash
  fly launch --no-deploy
  fly volumes create chelvasmart_data --size 1 --region sin
  fly secrets set GEMINI_API_KEY=your_key_here   # optional
  fly deploy
  ```

---

## REST API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Health check, active provider & feature flags |
| `GET` | `/api/modes` | List the 5 specialized agent modes |
| `POST` | `/api/chat` | Run trilingual agent with RAG, web search & math |
| `POST` | `/api/calculator` | Channel split & ROAS projection API |
| `GET/POST` | `/api/conversations` | List / create persistent SQLite chats |
| `GET/PATCH/DELETE` | `/api/conversations/{id}` | Read / rename / delete a conversation |
| `GET/POST` | `/api/documents` | List / upload PDF, DOCX, TXT, MD, CSV, JSON (15 MB) |
| `DELETE` | `/api/documents/{id}` | Remove uploaded document & chunks |
| `GET/PUT` | `/api/settings` | Read (masked) / update server AI settings |
| `POST` | `/api/settings/test` | Verify active AI provider connection |

## Running Automated Tests

```bash
python -m pytest -v
```
