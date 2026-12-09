# SLR Magic
### *Local-First Toolkit for Human-Audited, AI-Assisted Systematic Literature Reviews*

[![Landing Page](https://img.shields.io/badge/%F0%9F%8C%90%20Live%20Platform-SLR%20Magic%20Docs-2563eb.svg?style=for-the-badge&logo=githubpages&logoColor=white)](https://iwas108.github.io/SLR-Magic/)
[![Live Inter-Rater SPA](https://img.shields.io/badge/%F0%9F%91%A5%20Live%20SPA-Inter--Rater%20Reviewer-purple.svg?style=for-the-badge&logo=react&logoColor=white)](https://iwas108.github.io/SLR-Magic/inter-rater/dist/)
[![Live SLR Viewer SPA](https://img.shields.io/badge/%F0%9F%93%8A%20Live%20SPA-SLR%20Viewer%20Analytics-emerald.svg?style=for-the-badge&logo=apacheecharts&logoColor=white)](https://iwas108.github.io/SLR-Magic/slr-viewer/dist/)
[![GitHub Release](https://img.shields.io/github/v/release/iwas108/SLR-Magic?style=for-the-badge&logo=github&color=blue)](https://github.com/iwas108/SLR-Magic/releases)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge&logo=opensourceinitiative&logoColor=white)](LICENSE)
[![Architecture: Local-First](https://img.shields.io/badge/Architecture-Local--First%20%26%20File--Based-0052CC.svg?style=for-the-badge&logo=sqlite&logoColor=white)](architecture.md)
[![AI Engine: Gemini Interactions](https://img.shields.io/badge/AI%20Engine-Google%20Gemini%203-8E75B2.svg?style=for-the-badge&logo=googlegemini&logoColor=white)](slr-ide)
[![Compliance: PRISMA 2020](https://img.shields.io/badge/Compliance-PRISMA%202020-success.svg?style=for-the-badge&logo=readme&logoColor=white)](methodology.md)
[![Validation: Inter--Rater](https://img.shields.io/badge/Validation-Cohen's%20Kappa%20%CE%BA-purple.svg?style=for-the-badge&logo=analytics&logoColor=white)](inter-rater)

---

## 🌐 Live Web Deployments & Applications

Access the live web deployments of the SLR Magic platform components directly in your browser:

| Application / Module | Live Deployment URL | Purpose |
| :--- | :--- | :--- |
| 🏠 **SLR Magic Landing Page** | [https://iwas108.github.io/SLR-Magic/](https://iwas108.github.io/SLR-Magic/) | Platform overview, visual gallery & system documentation |
| 👥 **Inter-Rater SPA** | [https://iwas108.github.io/SLR-Magic/inter-rater/dist/](https://iwas108.github.io/SLR-Magic/inter-rater/dist/) | Offline double-blind human reviewer workspace |
| 📊 **SLR Viewer SPA** | [https://iwas108.github.io/SLR-Magic/slr-viewer/dist/](https://iwas108.github.io/SLR-Magic/slr-viewer/dist/) | Interactive PRISMA 2020 flowchart & ECharts visualizer |

---

## 📦 Ready-to-Use Standalone Builds (Zero Setup & 100% Offline)

For readers, peer reviewers, and meta-analysts who want to inspect published study snapshots without installing Node.js, Python, or any build tools, we provide **pre-built, zero-dependency, standalone executables and single-file bundles** for all major operating systems:

| Download / Package | Target Platform | Type | How to Run |
| :--- | :--- | :--- | :--- |
| 📊 **`slr-viewer.html`** | **Universal** (Windows, macOS, Linux, iPad) | Single-File HTML (~5.2 MB) | **Double-click to open in any web browser.** Runs 100% offline with embedded typography. Drag & drop your `.slr-viewer` snapshot to view. |
| 🪟 **`slr-viewer-windows-amd64.exe`** | **Windows (x64)** | Native Desktop Binary (~10 MB) | Double-click to launch. Binds an ephemeral local port dynamically and opens your default browser with zero port collisions. |
| 🐧 **`slr-viewer-linux-amd64`** | **Linux (x64)** | Statically-Linked ELF Binary | Run `./slr-viewer-linux-amd64` in terminal. Zero glibc/system dependencies. |
| 🍎 **`slr-viewer-darwin-arm64` / `amd64`** | **macOS (Apple Silicon & Intel)** | Native Mach-O Binaries | Run `./slr-viewer-darwin-arm64` (M1/M2/M3/M4) or `./slr-viewer-darwin-amd64` (Intel). |
| 👥 **`inter-rater.html`** | **Universal** (Any Browser) | Single-File HTML (~550 KB) | Double-click to open offline blinded reviewer client. Drag & drop any `.slr` calibration pool. |

👉 **[Download Pre-Built Binaries from GitHub Releases](https://github.com/iwas108/SLR-Magic/releases)**

> [!TIP]
> **Building Standalone Packages Locally**:
> You can also generate the standalone distribution locally anytime with:
> ```bash
> npm run build:standalone:all
> ```
> Compiled artifacts, versioned copies, and RFC-compliant `SHA256SUMS.txt` will be output directly to [`dist-standalone/`](dist-standalone/).

---

## 🌟 Overview

**SLR Magic** is a local-first toolkit designed to organize, calibrate, and document **Systematic Literature Reviews (SLRs)**. By pairing staged Large Language Model (LLM) assistance with blinded human calibration pools, SLR Magic supports high-volume review workflows—such as title/abstract screening, full-text eligibility checks, quality appraisal, and structured extraction—while keeping study databases and review artifacts on your local machine. Model outputs remain probabilistic aids and are calibrated and audited against human reviewer decisions.

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                             SLR MAGIC PLATFORM ARCHITECTURE                     │
├───────────────────────────────────┬──────────────────────────────────────────────┤
│  🚀 SLR IDE (slr-ide/)            │  👥 INTER-RATER SPA (inter-rater/)           │
│  - Next.js + SQLite Desktop App   │  - Standalone Offline React SPA              │
│  - Staged Gemini LLM Pipeline     │  - Blinded Human Reviewer Isolation          │
│  - Turbovec Semantic Vector RPC   │  - Cohen's Kappa (κ) Agreement Engine        │
├───────────────────────────────────┼──────────────────────────────────────────────┤
│  📊 SLR VIEWER (slr-viewer/)      │  🌐 OPEN SCIENCE REPOS (Zenodo / OSF)        │
│  - Read-Only Snapshot Visualizer │  - Standard RFC 4180 CSV & JSON Artifacts    │
│  - Interactive PRISMA 2020 Canvas │  - FAIR Data Compliant Open Archiving        │
│  - Descriptive ECharts Panels     │  - Zero Proprietary Lock-In Format           │
└───────────────────────────────────┴──────────────────────────────────────────────┘
```

---

## 🗺️ End-to-End SLR Workflow & Visual Showcase

### 1. Ingestion Hub & Deduplication Guardrails
Import paper collections from major bibliographic databases (Scopus, Web of Science, PubMed, IEEE Xplore) with dynamic column mapping and automated deduplication.

| Ingestion Hub Workspace | Raw Metadata Ingestion |
| :---: | :---: |
| ![02 SLR IDE Ingestion](./docs/ss/02-slr-ide-ingestion-hub.jpg) | ![03 SLR IDE Raw Data](./docs/ss/03-slr-ide-raw-data.jpg) |
| *Figure 1.1: Interactive CSV schema mapper with real-time duplicate preview.* | *Figure 1.2: Title similarity matching and DOI conflict resolution.* |

---

### 2. Local PDF Cache Matching, Proof Highlighting & Standalone PDFish Server
Local PDF acquisition via multi-tier local cache matching (MD5, DOI, title similarity, OCR page-1 matching), interactive `pdfjs-dist` proof highlighting across review workspaces, verbatim cloud staging without blanket compression, configurable oversized-PDF preparation, and optional integration with a standalone **PDFish** retrieval server.

| Local PDF Cache & Verbatim Cloud Sync | Legacy Retrieval View (Superseded by PDFish) |
| :---: | :---: |
| ![10 PDF Acquisition](./docs/ss/10-slr-ide-pipeline-execution-data-aquisition-pipeline-cloud-sync.jpg) | ![17 PDF Retrieval](./docs/ss/17-slr-ide-pipeline-execution-Remote-Workers-PDFs-Scraper.jpg) |
| *Figure 2.1: Local PDF repository caching, verbatim staging, and cloud rclone sync.* | *Figure 2.2: Legacy retrieval screen retained for archival context; PDF retrieval is now delegated to the standalone PDFish server panel inside Data Acquisition (use only with authorized access; see [`RESPONSIBLE_USE.md`](./RESPONSIBLE_USE.md)).* |

---

### 3. 4-Stage Sequential LLM Screening Pipeline
Chained LLM execution powered by the Google Gemini Interactions API with stateful multi-turn context and cryptographic AES-256 API key encryption.

| Sequential LLM Operations | LLM Execution & Audit Log |
| :---: | :---: |
| ![14 LLM API Call Execution](./docs/ss/14-slr-ide-pipeline-execution-llm-operations-api-call-execution.jpg) | ![15 LLM Audit Log](./docs/ss/15-slr-ide-pipeline-execution-llm-operations-audit-trail.jpg) |
| *Figure 3.1: 4-Stage screening (Fast Filter, Gatekeeper, Scientist, Miner).* | *Figure 3.2: Real-time execution monitor, token counter, and spend audit log.* |

---

### 4. Double-Blind Pre-Calibration & Inter-Rater SPA
Blind human reviewers evaluate assigned paper pools independently to calculate statistical agreement before executing large-scale automated runs.

| Pre-Calibration Sandbox | Blinded Human Reviewer SPA |
| :---: | :---: |
| ![04 Calibration Sandbox](./docs/ss/04-slr-ide-pre-calibration-statistics.jpg) | ![32 Inter-Rater Blinded](./docs/ss/32-inter-rater-blinded-inter-rater-review-workspace-1.jpg) |
| *Figure 4.1: Pre-calibration agreement metrics and prompt tuning.* | *Figure 4.2: Standalone blinded human reviewer workspace.* |

| Discrepancy Matrix & Cohen's Kappa | Pool Calibration Adjudication |
| :---: | :---: |
| ![08 Inter-Rater Dashboard](./docs/ss/08-slr-ide-pre-calibration-inter-rater-dashboard-pool-a.jpg) | ![09 Pool Adjudication](./docs/ss/09-slr-ide-pre-calibration-inter-rater-dashboard-pool-c-calibration-adjudication.jpg) |
| *Figure 4.3: Inter-rater agreement matrix and QA score alignment.* | *Figure 4.4: Adjudication panel resolving rater/AI discrepancies.* |

---

### 5. PRISMA 2020 Canvas & Descriptive Visualizations
Generate interactive PRISMA 2020 flowcharts alongside multi-panel ECharts visualizations.

| Interactive PRISMA 2020 Canvas | Calibration & ECharts Analytics |
| :---: | :---: |
| ![39 PRISMA Canvas](./docs/ss/39-slr-viewer-scientific-rigor-prisma-2020-flowchart-auto-generated.jpg) | ![40 SLR Viewer Analytics](./docs/ss/40-slr-viewer-scientific-rigor-calibration-to-validation-dashboard.jpg) |
| *Figure 5.1: Interactive PRISMA flowchart with SVG export.* | *Figure 5.2: Multi-level Sankey diagrams, radar charts, and spend grids.* |

---

### 6. FAIR Data & Snapshot Exports
Export structured research metadata and extracted variables into FAIR-compliant `.csv` tables and `.slr-viewer` offline snapshots (do not redistribute copyrighted full-text PDFs in public exports or public cloud links).

| FAIR Data Tabular Exporter | Cloud Export View |
| :---: | :---: |
| ![29 FAIR Data Export](./docs/ss/29-slr-ide-insight-and-export-scientific-rigor-FAIR-Data-Export.jpg) | ![30 Cloud Export](./docs/ss/30-slr-ide-insight-and-export-scientific-rigor-cloud-gold-mine.jpg) |
| *Figure 6.1: Tabular CSV exporter with inline logic traces.* | *Figure 6.2: Cloud-synced export overview for study metadata.* |

---

## 🏛️ Platform Architecture & Active Modules

The SLR Magic workspace consists of three active software modules alongside open-science export formats:

### 1. 🚀 [SLR IDE (`slr-ide/`)](./slr-ide)
- **Role:** Main desktop workspace & workflow coordinator.
- **Tech Stack:** Next.js 16 (App Router), SQLite (`slr.db`), Python 3.10+, `google-genai`, Rclone.
- **Key Features:** CSV Ingestion Hub, Local PDF Cache Matcher & Optional Retrieval Assistant, 4-Stage Gemini Screening Queue, Encrypted Key Vault, Turbovec RPC Vector Daemon, Pre-Calibration Sandbox, Wide Cohort Exporter.

### 2. 👥 [Inter-Rater SPA (`inter-rater/`)](./inter-rater) &bull; [Live SPA](https://iwas108.github.io/SLR-Magic/inter-rater/dist/)
- **Role:** Blinded human review & calibration web tool.
- **Tech Stack:** React 19, Vite 8, Tailwind CSS 4.
- **Key Features:** Blinded evaluation mode, Cohen's Kappa ($\kappa$) calculator, offline `localStorage` persistence, native `.slr` JSON schema file import/export.

### 3. 📊 [SLR Viewer (`slr-viewer/`)](./slr-viewer) &bull; [Live SPA](https://iwas108.github.io/SLR-Magic/slr-viewer/dist/)
- **Role:** Standalone offline dashboard for dataset snapshot analysis.
- **Tech Stack:** React 19, Vite 8, Dexie.js (IndexedDB), Apache ECharts 6.
- **Key Features:** Offline `.slr-viewer` snapshot import, interactive PRISMA 2020 canvas, multi-panel ECharts visualizations (Sankey, Radar, Stacked Bar), per-stage LLM spend grid.

### 4. 🌐 Open Science & FAIR Compliance Publishing
- **Role:** Metadata and extracted-variable archiving for repositories (Zenodo, OSF, Dataverse).
- **Standards:** RFC 4180 CSV, structured JSON snapshot packages, PRISMA 2020 SVG/PNG vector flowcharts.
- **Key Features:** Open file formats, reproducible literature review trails, and FAIR (Findable, Accessible, Interoperable, Reusable) data compliance without external cloud database dependencies.

---

## 🔬 Reference Calibration & Agreement Targets

SLR Magic provides configurable reference calibration targets documented in [`methodology.md`](./methodology.md):

| Screening Stage | Focus Area | Reference Target | Goal |
| :--- | :--- | :--- | :--- |
| **Stage 1 (Fast Filter)** | Title & Abstract Screening | $Recall \ge 100\%$, $F_1 \ge 85\%$ | High sensitivity on calibration sample |
| **Stage 2 (Gatekeeper)** | Full-Text Inclusion Verification | $Precision \ge 85\%$, $Recall \ge 90\%$ | Eligibility alignment |
| **Stage 3 (Scientist)** | Quality Assessment (QA) | $Critical\ Miss\ Rate = 0\%$ | Ordinal tolerance $\le 0.5$ |
| **Stage 4 (Miner)** | Structured Data Extraction | $Schema\ Integrity = 100\%$ | 0 missing JSON keys |

### Inter-Rater Agreement Equation (Cohen's Kappa)
$$\kappa = \frac{P_o - P_e}{1 - P_e}$$
*Where $P_o$ is observed agreement and $P_e$ is expected chance agreement.*

---

## 🔒 Security & Local-First Privacy Model

- **Zero Database Leakage:** SQLite files (`slr.db`), downloaded PDFs, and local vector indexes are excluded from version control via strict `.gitignore` rules.
- **Encrypted Vault:** LLM credentials are encrypted with AES-256-GCM + PBKDF2 inside local SQLite.
- **Local-First Execution:** All core SPAs (`inter-rater/`, `slr-viewer/`) run offline in client browsers without sending data to tracking servers; external requests occur only for user-initiated LLM API calls, optional Crossref metadata lookups, `rclone` sync, or optional supervised PDF retrieval.

---

## ⚠️ Responsible, Ethical & Lawful Use

> [!CAUTION]
> **Optional PDFish Server Integration:** Prefer local cache matching, open-access repositories, and publisher-sanctioned TDM APIs first. Use the standalone **PDFish** server only for open-access works or publications covered by your authorized institutional access. Never use this software to bypass paywalls, DRM, or CAPTCHA/anti-bot challenges; maintain conservative inter-request delays; do not run concurrent automated sessions aggressively against a single publisher host or shared proxy; and do not publish public `rclone` share links to copyrighted PDFs.

Read the complete guidance and technical caveats in **[`RESPONSIBLE_USE.md`](./RESPONSIBLE_USE.md)** before enabling automated retrieval or sharing datasets.

---

## ⚡ Automated Quick Setup (Recommended)

SLR Magic provides automated, cross-platform installation scripts that check system prerequisites (Node.js, npm, nvm, Python 3, and Python `venv` support), intelligently detect or create Python virtual environments, and install all submodule dependencies in a single step.

### 🐧 Linux & 🍎 macOS
```bash
chmod +x install.sh
./install.sh
```

### 🪟 Windows (PowerShell / Command Prompt)
```powershell
# In PowerShell:
.\install.ps1

# Or in Command Prompt / double-click:
install.bat

# Or via npm from root:
npm run setup
```

---

## 🚀 Manual Quick Start Guide

### 1. Launching SLR IDE (Main Desktop App)
```bash
cd slr-ide
npm install

# Setup Python environment for scrapers & Turbovec daemon
# Linux / macOS:
python3 -m venv python_engine/venv
source python_engine/venv/bin/activate
pip install -r python_engine/requirements.txt

# Windows (PowerShell / CMD):
python -m venv python_engine/venv
python_engine\venv\Scripts\activate
pip install -r python_engine/requirements.txt

# Start Next.js desktop engine
npm run dev
```
Open **`http://localhost:3000`** in your browser.

### 2. Launching Inter-Rater SPA (Or access [Live Web Version](https://iwas108.github.io/SLR-Magic/inter-rater/dist/))
```bash
cd inter-rater
npm install
npm run dev
```
Open **`http://localhost:3001`** in your browser.

### 3. Launching SLR Viewer (Or access [Live Web Version](https://iwas108.github.io/SLR-Magic/slr-viewer/dist/))
```bash
cd slr-viewer
npm install
npm run dev
```
Open **`http://localhost:3002`** in your browser.

---

## 📘 Documentation Index

- ⚠️ **[Responsible, Ethical & Lawful Use (`RESPONSIBLE_USE.md`)](./RESPONSIBLE_USE.md)**
- 📐 **[System Architecture Blueprint (`architecture.md`)](./architecture.md)**
- 🎯 **[Methodology & Calibration Standards (`methodology.md`)](./methodology.md)**
- 📜 **[System Improvements History (`improvements.md`)](./improvements.md)**
- 📘 **[SLR IDE Documentation (`slr-ide/README.md`)](./slr-ide/README.md)**
- 📘 **[Inter-Rater SPA Documentation (`inter-rater/README.md`)](./inter-rater/README.md)**
- 📘 **[SLR Viewer Documentation (`slr-viewer/README.md`)](./slr-viewer/README.md)**

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for complete details.
