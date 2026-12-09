# SLR IDE Sub-module (`slr-ide/`)
### *Local Next.js Workspace & Gemini LLM Pipeline*

[![Module: SLR IDE](https://img.shields.io/badge/Module-SLR%20IDE-0052CC.svg?style=for-the-badge&logo=nextdotjs&logoColor=white)](.)
[![Framework: Next.js 16](https://img.shields.io/badge/Framework-Next.js%2016-black.svg?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![Database: SQLite](https://img.shields.io/badge/Database-SQLite-003B57.svg?style=for-the-badge&logo=sqlite&logoColor=white)](db/schema.md)
[![API: Google Gemini](https://img.shields.io/badge/API-Google%20Gemini%202.5-8E75B2.svg?style=for-the-badge&logo=googlegemini&logoColor=white)](src/lib/services)
[![Vector: Turbovec RPC](https://img.shields.io/badge/Vector-Turbovec%20Daemon-purple.svg?style=for-the-badge&logo=python&logoColor=white)](python_engine/vector)

---

## 🚀 Overview

**SLR IDE** is the core local web application and workflow coordinator of the SLR Magic workspace. Operating local-first via Next.js (App Router) + SQLite (`slr.db`), it manages metadata ingestion, local PDF cache matching, optional supervised PDF retrieval, semantic vector indexing, 4-stage Gemini LLM screening, prompt calibration, and FAIR metadata/variable export.

| Ingestion Hub | 4-Stage Gemini Operations |
| :---: | :---: |
| ![Ingestion Hub](../docs/ss/02-slr-ide-ingestion-hub.jpg) | ![LLM Operations](../docs/ss/14-slr-ide-pipeline-execution-llm-operations-api-call-execution.jpg) |
| *Figure 1: CSV import & duplicate resolution.* | *Figure 2: Chained multi-turn LLM screening.* |

---

## 🏛️ Key Sub-System Features

### 1. Ingestion Hub & Deduplication Guardrails
- **Multi-Database CSV Ingestion:** Import raw search exports from Scopus, Web of Science, PubMed, and IEEE Xplore.
- **Header Mapping & Auto-Detection:** Interactive header resolution preview matching imported columns to normalized database schemas.
- **Multi-Level Deduplication:** Guards against duplicate papers using exact DOI matching, title similarity threshold checks, and numeric `Paper_ID` conflict resolution.

### 2. PDF Cache Matching & Optional Retrieval Assistant
- **Smart Cache Matcher (`python_engine/entrypoints/match_cache.py`):** Automatically links existing local PDF files using MD5 hashes, DOI tags, title similarity, and Page 1 OCR text matching.
- **Optional PDF Retrieval Assistant (`python_engine/entrypoints/scrape_pdfs.py`):** Interactive, sequential Chrome browser helper supporting manual sign-in to authorized institutional proxies with configurable delays and jitter. See [`../RESPONSIBLE_USE.md`](../RESPONSIBLE_USE.md) before use (including technical caveats and compliance requirements).
- **Cloud Sync (`rclone-sync.ts`):** Subprocess wrapper executing `rclone` to sync PDF repositories with personal/institutional cloud storage. Do **not** generate or publish public shareable links (`rclone link`) for copyrighted publisher PDFs without rights-holder permission.

> [!CAUTION]
> **Responsible Use:** Prefer local cache matching, open-access repositories, and publisher-sanctioned TDM APIs first. Use the optional PDF Retrieval Assistant strictly with authorized access, respect publisher Terms of Service and `robots.txt`, keep delays conservative, and never attempt to bypass paywalls, DRM, or CAPTCHA challenges. Full details: [`../RESPONSIBLE_USE.md`](../RESPONSIBLE_USE.md).

### 3. 4-Stage Sequential Gemini LLM Screening
- Powered by the official **Google Gemini Interactions API** (`google-genai`) with stateful turn chaining.
- **Stage Breakdown:**
  1. **Stage 1 (Fast Filter):** Broad title/abstract screening targeting $Recall \ge 100\%$.
  2. **Stage 2 (Gatekeeper):** Methodological abstract & full-text screening targeting $Precision \ge 85\%$.
  3. **Stage 3 (Scientist):** Quality Assessment (QA) scoring across custom evaluation rubrics.
  4. **Stage 4 (Miner):** Structured JSON taxonomy and research variable extraction.
- **AES-256 Vault (`src/lib/vault.ts`):** Encrypts API credentials locally using AES-256-GCM + PBKDF2.

### 4. Turbovec Semantic Vector RPC Daemon
- Integrates a persistent Python background daemon (`vector_worker.py`) that pre-loads sentence-transformer embedding models into memory once.
- Exposes JSON RPC over `stdin`/`stdout` for sub-100ms vector similarity searches without model reload overhead.

### 5. Pre-Calibration & Inter-Rater Sandbox
- Isolated double-blind calibration adjudication tables (`reviewer_decisions`, `calibration_papers`) ensuring calibration activity never pollutes general review datasets.
- Sequential rolling batch audits evaluating statistical stopping rules.

---

## 📁 Directory Structure

```
slr-ide/
├── db/                     # SQLite database files & schema documentation
├── python_engine/          # Python subprocess engine (retrieval assistant, vector daemon, LLM queue)
│   ├── core/               # DB, security & IPC modules
│   ├── crawler/            # Interactive Selenium browser retrieval helpers (see RESPONSIBLE_USE.md)
│   ├── llm/                # Gemini API interaction queue handlers
│   └── vector/             # Turbovec index manager & vector_worker.py RPC
├── src/
│   ├── app/                # Next.js App Router (pages & API routes)
│   ├── components/         # Modular functional React UI components
│   │   ├── features/       # Feature panels (Ingestion, Pipeline, Cohort, LLM)
│   │   └── ui/             # Reusable UI primitives
│   ├── hooks/              # Custom React state hooks
│   ├── lib/                # SQLite client, vault & backend services
│   └── types/              # TypeScript interface declarations
├── architecture.md         # Detailed module blueprint
├── files.md                # Complete file & function index
└── improvements-log.md     # Sequential iteration log
```

---

## ⚡ Quick Start Setup

### Automated Setup (From Workspace Root)
Run the automated installer from the repository root to configure `slr-ide` and its Python engine automatically:
- **Linux / macOS**: `./install.sh`
- **Windows (PowerShell)**: `.\install.ps1` (or `install.bat`)

### Manual Setup
```bash
# 1. Install Node.js dependencies
npm install

# 2. Setup Python environment
# Linux / macOS:
python3 -m venv python_engine/venv
source python_engine/venv/bin/activate
pip install -r python_engine/requirements.txt

# Windows:
python -m venv python_engine/venv
python_engine\venv\Scripts\activate
pip install -r python_engine/requirements.txt

# 3. Start development server
npm run dev
```
Open **`http://localhost:3000`** in your browser.

---

## 📘 Documentation Index

- ⚠️ **[Responsible, Ethical & Lawful Use (`../RESPONSIBLE_USE.md`)](../RESPONSIBLE_USE.md)**
- 📐 **[Module Architecture (`architecture.md`)](./architecture.md)**
- 📁 **[File Directory Index (`files.md`)](./files.md)**
- 📜 **[Iteration Log (`improvements-log.md`)](./improvements-log.md)**
