# SLR Magic: System Architecture Blueprint

This document defines the global architectural design, data models, and module interactions across the **SLR Magic** workspace.

---

## 1. System Ecosystem Overview

The SLR Magic workspace coordinates systematic literature reviews (SLRs) through a local, laptop-first architecture. It prioritizes offline-capable local processes and file-based exchanges over complex network configurations (dropping requirements for custom VPN configurations, HAProxy reverse proxies, or centralized cloud databases).

The workspace comprises three active, complementary modules:
1. **Local Desktop Workspace Hub (`slr-ide/`)**: A local Next.js + SQLite application acting as the **one-stop solution** for the entire workflow. It handles project setup, reference ingestion, optional Python-based PDF cache matching and supervised browser retrieval, cloud syncing, 4-stage Gemini LLM screening, calibration pool assignment, and consensus Kappa metric calculation.
2. **Blinded Review Client (`inter-rater/`)**: An offline-capable React SPA that **facilitates blinded inter-rater review** sessions. Reviewers import rating packages, score papers independently using keyboard shortcuts, and export results back without seeing AI ratings or co-reviewer selections.
3. **Read-Only Snapshot Visualizer (`slr-viewer/`)**: An offline React SPA operating on Dexie.js (IndexedDB). It imports `.slr-viewer` snapshot datasets to render interactive 2D PRISMA 2020 flowcharts, 17 scientific ECharts panels, and LLM accounting breakdowns.

```mermaid
graph TD
    subgraph "Local Desktop Environment (Laptop-First)"
        A[slr-ide: One-Stop Hub] <-->|SQLite Client| B[(Local SQLite DB)]
        A -->|1. Export Blinded .slr| C[inter-rater: Blinded SPA]
        C -->|2. Export Rated .slr| A
        A -->|3. Export Snapshot .slr-viewer| D[slr-viewer: Snapshot SPA]
        A -->|Spawn Subprocesses| E[Python Engine]
        E -->|Execute Entrypoints| F[match_cache.py / verify_pdfs.py / main.py]
        F -->|JSON Output to Stdout| B
        B -->|SSE / ReadableStream Stream| A
        F -->|Write Local PDFs| G[pdf_library/repo/ & pdf_library/raw/]
        B -->|Rclone CLI Sync| H[Cloud Storage Google Drive / OneDrive]
        A <-->|REST: Queue CSV & Verified PDFs| P[Optional PDFish Server :5000]
    end
    
    A -->|4. Export RFC 4180 CSV / JSON| I[Open Science FAIR Repositories: Zenodo / OSF / Dataverse]
    E -->|Upload matched PDFs| H
    A -->|Fetch shareable file links| H
```

---

## 2. Active Module Blueprints

### I. Local Desktop Workspace (`slr-ide/`)
*For details, refer to the module blueprint: [slr-ide/architecture.md](slr-ide/architecture.md)*

*   **Role**: The one-stop control hub for the systematic review lifecycle.
*   **Frontend Core**: Next.js App Router, React, and Tailwind CSS v4. Operates through a clean modular architecture separating functional Views (`DashboardView`, `PipelineExecutionView`, `InsightExportView`, etc.) and Custom Hooks (`useProjects`, `usePapers`, `usePipeline`, etc.) from the main `page.tsx` entry point.
*   **Persistence**: SQLite database (`db/slr.db`) for multi-project segmentation and paper metadata. Integrates with `prompt_templates` to store global/project prompts and JSON Schemas, `llm_pricing` to compute token costs, and `api_key_vault` for encrypted credential storage.
*   **Pipeline & Execution Engine**: Spawns Python Engine subprocesses for cache matching, PDF verification, vector indexing, and 4-stage Gemini LLM screening. Hosts a Centralized Pipeline Dashboard orchestrating optional standalone **PDFish** REST integration (`/api/pdfish/*`; see [RESPONSIBLE_USE.md](RESPONSIBLE_USE.md)), interactive `pdfjs-dist` proof highlighting, configurable non-destructive oversized-PDF derivative preparation (`pdf-lib` + `sharp`), Turbovec vector searches (`vector_worker.py`), Cloud Syncing (`rclone`), and Semantic LLM Screening (using Google Gemini's stateful Interactions API) via live SSE terminal streams and process recovery endpoints.
*   **Credential Vault & Audit Logs**: API keys are encrypted at rest via AES-256-GCM + PBKDF2 derived from a user-provided master password cached in-memory. Every model execution writes to an immutable database audit log table capturing interaction IDs, telemetry costs, and raw payloads.
*   **Cloud Gateway**: Verbatim repository staging (`repo-stager.ts`) copies verified original PDFs without blanket Ghostscript compression before executing `rclone` to upload project-scoped Drive/OneDrive folders and retrieve shareable file links.

### II. Inter-Rater Blinded Review SPA (`inter-rater/`)
*For details, refer to the module blueprint: [inter-rater/architecture.md](inter-rater/architecture.md)*

*   **Role**: Facilitates double-blind human rating reviews of calibration pools.
*   **Principles**: Offline-First & Serverless React Core using `localStorage` for browser-level persistence. Reviewer name variables and AI ratings are stripped from workflows to support blinding.
*   **Interface**: Page-level scrolling layouts locking keyboard shortcuts (`I` / `E` / rules `1`-`9` / page navigation) alongside dynamic QA scoring fields and description templates.
*   **Standardized Schema**: Enforces whitelisted paper keys (including Abstract) and snake_case project metadata naming rules specifically for `CAL_Pool_A` sessions.

### III. Read-Only Dataset Snapshot Visualizer (`slr-viewer/`)
*For details, refer to the module blueprint: [slr-viewer/architecture.md](slr-viewer/architecture.md)*

*   **Role**: Interactive dashboard for presenting and analyzing exported `.slr-viewer` dataset snapshots.
*   **Principles**: Operates 100% offline in client browsers using Dexie.js (IndexedDB Wrapper) for dataset persistence and Apache ECharts 6 for visual rendering.
*   **Features**:
    - **2D PRISMA 2020 Canvas:** Interactive rendering of identification, screening, eligibility, and inclusion numbers with vector SVG & high-DPI PNG export.
    - **Cohort Visualizer:** 17 scientific chart types (Sankey flow diagrams, Stacked Bar, Radar, Line, Pie, Boxplot, Sunburst).
    - **LLM Spend & Accounting:** Per-stage cost grid and top expensive API call telemetry.

---

## 3. Data Ingestion & Sync Protocol

Literature reference data exchanges are synchronized using localized file-based exports and imports:

1. **Ingestion into slr-ide**: Project databases are initialized by importing research reference files (CSV/BibTeX) from external scholarly databases (Scopus, IEEE Xplore, Web of Science, PubMed, etc.).
2. **Blinded Review Exchange**:
   - `slr-ide` exports a blinded `.slr` JSON package containing snake_case metadata configuration details and whitelisted paper data (excluding AI decisions).
   - The reviewer imports this `.slr` file into `inter-rater`, ratings are entered locally, and the completed `.slr` file is exported back to `slr-ide` to auto-ingest reviewer decisions.
3. **Offline Snapshot Analysis**:
   - `slr-ide` exports project state into a `.slr-viewer` JSON snapshot file.
   - Stakeholders and peer reviewers import this snapshot into `slr-viewer` to explore PRISMA flowcharts, cohort statistics, and spend metrics offline.
4. **Open Science & FAIR Data Export**:
   - The completed database cohort is exported from `slr-ide` as standardized RFC 4180 `.csv` and structured `.json` data packages ready for direct deposit into open research repositories such as Zenodo, OSF, or institutional dataverse instances.

---

## 4. File-Based Network & Multi-Interface Listening Protocol

To enable seamless multi-device collaboration on local area networks (LAN / Wi-Fi) and allow optional connection to a standalone **PDFish** retrieval server on localhost or a trusted local network (see [RESPONSIBLE_USE.md](RESPONSIBLE_USE.md)), SLR Magic implements unified file-based network configuration:

1. **Configuration Hierarchy**:
   - `slr-magic.config.json` / `slr.config.json` (Workspace root)
   - `.env.local` / `.env`
   - System Environment Variables (`HOSTNAME`, `PORT`, `SLR_IDE_HOST`, `SLR_IDE_PORT`, `INTER_RATER_HOST`, `INTER_RATER_PORT`, `SLR_VIEWER_HOST`, `SLR_VIEWER_PORT`)
   - Default: `0.0.0.0` (All Network Interfaces) across active ports `3000` (SLR-IDE), `3001` (Inter-Rater), and `3002` (SLR-Viewer) (switch to `127.0.0.1` / localhost-only when LAN collaboration is not actively needed). Standalone **PDFish** defaults to port `5000`; legacy `worker_server` (`7291`) config keys are deprecated and tolerated only for backward compatibility with older config files.

2. **Network Discovery & UI Management**:
   - The Next.js backend detects available LAN IPv4 addresses using `os.networkInterfaces()` and serves them via `GET /api/network-info`.
   - The Global Settings Modal provides an interactive **Network & Interfaces** tab to switch between **All Interfaces (`0.0.0.0`)** and **Localhost Only (`127.0.0.1`)**, view one-click copyable LAN access URLs (e.g. `http://192.168.1.50:3000`), and customize port allocations.

---

## 5. Standalone Single-File Distributions & Executable Architecture

To enable friction-free, zero-dependency distribution to peer reviewers, research collaborators, and replication packages without requiring Node.js or local package installation:

1. **Zero-Dependency Single-File HTML Distribution**:
   - `slr-viewer` and `inter-rater` are compiled via Vite + `vite-plugin-singlefile` into monolithic, self-contained `.html` bundles (`slr-viewer-v<version>.html`, `inter-rater-v<version>.html`) housed in `dist-standalone/`.
   - **Offline Font Inlining**: The 12 core publication fonts (`.woff2`) are converted into inline Base64 Data URIs (`data:font/woff2;charset=utf-8;base64,...`) during bundling, eliminating any external network dependencies or missing font HTTP requests.
   - **Hybrid Storage Engine**: In environments where browser storage policies block IndexedDB (such as `file:///` origins in certain enterprise browsers), a lazy-initialized dual storage engine automatically fails over to `InMemorySessionStore`, preventing DOMException errors and UI freezing.

2. **Standalone Go Micro-Server Launcher (`launcher/`)**:
   - A lightweight, cross-platform Go executable embeds the compiled SPA assets via `embed.FS`.
   - **Dynamic Loopback Binding**: Listens on `127.0.0.1:0` to allocate a random available port, preventing port collisions.
   - **Preloaded Snapshot & CLI Support**: Supports loading a `.slr-viewer` snapshot via CLI argument (`./slr-viewer paper_snapshot.slr-viewer`) served via `/api/snapshot` and `/initial-snapshot`.
   - **Lifecycle Management**: Automatically launches the OS default browser and uses a resilient 60-second heartbeat combined with a `/api/shutdown` beacon (`navigator.sendBeacon`) to cleanly terminate the background process when all tabs close.
