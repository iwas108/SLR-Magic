# SLR Viewer Sub-module (`slr-viewer/`) ✨
### *Offline Snapshot Visualizer, PRISMA 2020 Canvas & ECharts Dashboard*

[![Module: SLR Viewer](https://img.shields.io/badge/Module-SLR%20Viewer-0052CC.svg?style=for-the-badge&logo=react&logoColor=white)](.)
[![Frontend: React 19](https://img.shields.io/badge/Frontend-React%2019-61DAFB.svg?style=for-the-badge&logo=react&logoColor=black)](https://react.dev)
[![Database: Dexie.js](https://img.shields.io/badge/Database-IndexedDB%20(Dexie)-003B57.svg?style=for-the-badge&logo=sqlite&logoColor=white)](https://dexie.org)
[![Charts: Apache ECharts](https://img.shields.io/badge/Charts-Apache%20ECharts%206-AA344D.svg?style=for-the-badge&logo=apache&logoColor=white)](https://echarts.apache.org)

---

## 📊 Overview

**SLR Viewer** is a standalone, read-only React 19 Single-Page Application (SPA) designed to visualize, analyze, and publish `.slr-viewer` snapshot datasets exported from `slr-workbench`.

Operating 100% offline via **Dexie.js (IndexedDB)**, it provides researchers, peer reviewers, and stakeholders with an interactive environment to explore calibration, agreement, and reporting metrics, PRISMA 2020 flowcharts, cohort synthesis tables, multi-panel ECharts visualizations, and LLM spend breakdowns without needing access to `slr-workbench` or a backend server.

| 2D PRISMA 2020 Canvas | Multi-Panel ECharts Visualizations |
| :---: | :---: |
| ![PRISMA Canvas](../docs/ss/39-slr-viewer-scientific-rigor-prisma-2020-flowchart-auto-generated.jpg) | ![SLR Viewer Analytics](../docs/ss/40-slr-viewer-scientific-rigor-calibration-to-validation-dashboard.jpg) |
| *Figure 1: Interactive 2D PRISMA flowchart.* | *Figure 2: Multi-level Sankey diagrams & radar graphs.* |

---

## 🌟 Key Features

### 1. Offline Snapshot Ingestion
- Drag-and-drop `.slr-viewer` JSON snapshot file importer.
- Persistent browser storage using **Dexie.js (IndexedDB)** with multi-workspace switching.

### 2. PRISMA 2020 Flowchart Engine
- Interactive 2D canvas depicting identification, screening, eligibility, and inclusion numbers.
- High-resolution SVG & PNG vector export options.

### 3. Final Cohort Visualizer & ECharts Analytics
- Wide cohort synthesis table with inline tooltip logic traces.
- **Descriptive ECharts Visualizations:** Sankey flow diagrams, Stacked Bar charts, Radar graphs, Line plots, and Pie charts.

### 4. Accounting & LLM Spend Grid
- Cumulative API spend log, per-stage token counters, and model cost distribution.

---

## 🛠️ Technical Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | React 19 + Vite 8 |
| **Styling** | Tailwind CSS 4 |
| **Local DB** | Dexie.js 4 (IndexedDB) |
| **Visualizations** | Apache ECharts 6 |
| **CSV Exporter** | PapaParse 5 |

---

## 📦 Pre-Built Standalone Releases (Zero-Install)

If you only need to inspect or verify a published study's `.slr-viewer` snapshot dataset, you do **not** need to install Node.js, Python, or build from source:

1. **Universal Single-File HTML (`slr-viewer.html`)**:
   - Download `slr-viewer.html` from [GitHub Releases](https://github.com/iwas108/SLR-Magic/releases).
   - Double-click to open in any modern browser (Chrome, Firefox, Safari, Edge).
   - 100% self-contained with base64-inlined fonts (~5.2 MB) and zero network requests.
2. **Native Desktop Executable (`slr-viewer.exe` / Linux / macOS)**:
   - Download the native binary for your OS from [GitHub Releases](https://github.com/iwas108/SLR-Magic/releases).
   - Double-click to launch (or drag & drop a `.slr-viewer` snapshot file onto `slr-viewer.exe`).
   - Automatically allocates a collision-free loopback port on `127.0.0.1` and opens your browser.

---

## ⚡ Quick Start Setup

### Automated Setup (From Workspace Root)
Run the root automated installer to install all workspace dependencies and sync shared components:
- **Linux / macOS**: `./install.sh`
- **Windows**: `.\install.ps1` (or `install.bat` / `npm run setup`)

### Manual Setup
```bash
# 1. Install dependencies
cd slr-viewer
npm install

# 2. Sync shared components from slr-workbench
npm --prefix .. run mirror:viewer

# 3. Start dev server
npm run dev
```
Open **`http://localhost:3002`** (or `http://localhost:5173`) in your browser.

---

## 📘 Documentation Index

- 📐 **[Module Architecture (`architecture.md`)](./architecture.md)**
- 📁 **[File Directory Index (`files.md`)](./files.md)**
- 📜 **[Iteration Log (`improvements-log.md`)](./improvements-log.md)**
