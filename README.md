# SLR-Magic v2.0
### *A local-first toolkit for human-audited, AI-assisted systematic literature reviews*

[![Landing Page](https://img.shields.io/badge/Docs-Landing%20Page-2563eb.svg?style=flat-square&logo=githubpages&logoColor=white)](https://iwas108.github.io/SLR-Magic/)
[![GitHub Releases](https://img.shields.io/github/v/release/iwas108/SLR-Magic?style=flat-square&logo=github&color=blue)](https://github.com/iwas108/SLR-Magic/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](package.json)
[![Architecture](https://img.shields.io/badge/Architecture-Local--First-0052CC.svg?style=flat-square&logo=sqlite&logoColor=white)](architecture.md)
[![Reporting](https://img.shields.io/badge/Reporting-PRISMA%202020-success.svg?style=flat-square)](methodology.md)

> [!NOTE]
> **Release `v2.0.0`.** v2.0 is a clean-break rewrite organized as an npm-workspaces monorepo. It does **not** read v1 `slr.db` files or legacy `.slr-viewer` 1.x snapshots.

---

## Overview

SLR-Magic supports the organization, calibration, and documentation of **systematic literature reviews (SLRs)**. A review is defined up front by a frozen **protocol** and a typed **codebook**. Large language models (LLMs) may be used to *propose* screening and extraction outcomes, but every proposal is **non-authoritative**: only recorded human decisions (or explicitly supervised sign-off) count as results.

Study databases and review artifacts stay on your machine by default. Network requests happen only when you configure them (for example, a cloud LLM provider, an optional external PDF service, or `rclone` sync).

LLM output is probabilistic and can be wrong. SLR-Magic is meant to help you measure and report agreement between models and humans, not to replace scholarly judgment or to stand in for protocol design, search strategy, or reporting standards.

---

## Monorepo Layout

| Workspace | Package | Role |
| :--- | :--- | :--- |
| [`packages/slr-contracts`](./packages/slr-contracts) | `@slr-magic/contracts` | Zero-framework, clean-break **Zod v2.0 schemas**: `.slr-archive`, `.slr-review`, `.slr-viewer`, `ProtocolDefinition`, `CodebookDefinition`, `protocol_amendments`, HITL `PROPOSAL` / `HumanDecision` contracts, and opt-in external `PDFish` HTTP DTOs. |
| [`packages/slr-visual`](./packages/slr-visual) | `@slr-magic/visual` | Dynamic-codebook metrics (**Unique Paper Prevalence** vs. **Hare-Hamilton Tag Share**), a **19-chart ECharts Studio** option builder, a **13-invariant PRISMA 2020** validator + SVG renderer, and a template-driven 3D scene compiler with a 2D SVG fallback. |
| [`apps/slr-workbench`](./apps/slr-workbench) | `@slr-magic/workbench` | Local-first **Next.js 16** + **Drizzle ORM** + dual SQLite (`slr.db` + `slr_texts.db`) + TypeScript worker, with DDD layering (`domain/`, `application/`, `infra/`, `api/`, `ui/`, `worker/`). |
| [`apps/slr-viewer`](./apps/slr-viewer) + [`launcher/`](./launcher) | `@slr-magic/viewer` | Offline, read-only snapshot visualizer. A multi-chunk Vite build is embedded in a Go launcher that serves on loopback (`127.0.0.1:0`); a standalone single-file HTML build runs from `file:///`. |
| [`apps/inter-rater`](./apps/inter-rater) | `@slr-magic/inter-rater` | Offline React SPA for **Track A** blinded multi-human review (`.slr-review` v2.0). |

See [`architecture.md`](./architecture.md) for the module diagram and [`files.md`](./files.md) for the file map.

---

## End-to-End Researcher Workflow

```mermaid
flowchart LR
  S1["1. Freeze Protocol<br/>&amp; Codebook (SHA-256)"] --> S2["2. Multi-DB Import<br/>&amp; Deduplication"]
  S2 --> S3["3. Local Models &amp;<br/>Prompt Calibration"]
  S3 --> S4["4. HITL Screening<br/>(Track A / Track B)"]
  S4 --> S5["5. Stage 4 Coding<br/>&amp; [Page N] Quotes"]
  S5 --> S6["6. PRISMA 2020,<br/>19-Chart &amp; 3D Studio"]
  S6 --> S7["7. Offline .slr-viewer<br/>&amp; FAIR CSV Export"]
```

---

## Methodology Highlights

Details are in [`methodology.md`](./methodology.md).

- **Frozen protocols and dynamic codebooks.** Domain-agnostic `ProtocolDefinition` and typed `CodebookDefinition` are defined before authoritative screening or extraction. A frozen protocol snapshot is content-hashed; later changes are recorded as append-only `protocol_amendments` rather than silent edits.
- **Human-in-the-loop (HITL) authority.** AI models emit `PROPOSAL` records only (`llm_proposals`). A static invariant blocks code paths that would write `human_decisions` without human authority.
  - **Track A** (≥ 2 humans): blinded `.slr-review` v2.0 bundles are exported to `apps/inter-rater`; consensus is imported back as `HUMAN_VERIFIED`.
  - **Track B** (1 human + ≥ 2 same-class models): blind human calibration plus mandatory adjudication of disagreements. Decisions are `HUMAN_VERIFIED`, or `HUMAN_SUPERVISED_UNANIMOUS` when unanimous model proposals pass supervised sign-off.
- **Local-first LLM adapters.** Pure-`fetch` `OllamaAdapter` and `LocalOpenAiAdapter` (`llama-server`, LM Studio, vLLM) are the priority path; cloud adapters (Gemini, OpenAI, Anthropic, OpenRouter/custom) are also available. Review your provider's data-handling terms before sending full texts or unpublished manuscripts to any external API.
- **Multi-vendor local-first Model Hub & auto-managed worker.** Configure Ollama, `llama-server`, LM Studio, vLLM, OpenAI, Anthropic, OpenRouter/custom, and Gemini profiles in one place with live discovery, direct ping checks, multi-key AES-256-GCM worker vault, and automatic worker lifecycle management (`npm run dev`).
- **Domain-neutral protocol, workflow & codebook editors.** Per-project `workflow_config.v2` (review type, stage toggles, research questions), 5 generic/domain starter templates, and visual Criteria, QA Rubric, and Codebook editors feed `@slr-magic/visual` directly.
- **Ground-Truth Datasets, Prompt Lab & Consistency/QC Workbench.** Curate ground-truth sets (CSV import, manual labels, Track A/B human label sync), iterate prompts with Recall/Precision/F1/$\kappa$, side-by-side LCS diff, and a bounded Critic auto-loop (explicit human promotion only), pin edge cases with TF-IDF/embedding Trap Finder, benchmark $R$-run stability / $K$-model matrices, and run deterministic Rolling QC batches with Wilson 95% CI & Clopper-Pearson FN drift alerts.
- **Page-tagged full text and quote grounding.** PDFs are parsed into `[Page N]` v3 text (stored in `slr_texts.db`); extracted quotes are deterministically checked against the page text. Selective, opt-in vision is limited to `maxVisionPages = 6`.
- **Interactive offline review & visualization (`apps/inter-rater` & `apps/slr-viewer`).** `apps/inter-rater` supports full 4-stage `.slr-review` v2.0 blinded review, pure-JS FIPS 180-4 SHA-256 verification, browser-only local PDF attachment, and Track A Consensus/IRR signing. `apps/slr-viewer` renders `.slr-viewer` v2.0 snapshots with local PDF quote highlighting (`pdfjs-dist`), interactive Three.js 3D scenes (`grid_pillars`, `cluster_spheres`, `temporal_ribbon` + 2D SVG fallback), 19-chart ECharts Studio PNG/PDF export, PRISMA 2020 SVG/Vector PDF export, and FAIR RFC 4180 CSV download.
- **Inter-model consistency.** Same-class model runs (K ≥ 2) report Fleiss' kappa, Krippendorff's alpha, percent agreement, and quote-grounding rate. These are descriptive reliability measures, not proof of correctness.
- **Reporting.** `packages/slr-visual` reports both *Unique Paper Prevalence* (share of unique papers mentioning a tag) and *Hare-Hamilton Tag Share* (largest-remainder distribution across tag mentions, summing to 100%). The PRISMA 2020 validator checks count conservation before a diagram is rendered.

---

## Safety, Privacy & Network Defaults

- **Loopback first.** The IDE dev server and the Go launcher bind to `127.0.0.1`. LAN exposure (`0.0.0.0`) is opt-in per project and requires an explicit acknowledgment (`lanWarningAcknowledged`).
- **No destructive PDF compression.** Original PDFs are preserved byte-for-byte; the size limit is configurable (`maxPdfSizeMb`).
- **Opt-in `rclone` sync.** Disabled by default, verbatim (`--checksum`), arguments validated, and executed with `shell: false`. Do not publish public share links to copyrighted PDFs.
- **Project isolation.** Project-scoped queries and worker operations are filtered by `project_id`.
- **No leaked artifacts.** Databases, PDFs, backups, secrets, and archives are excluded from version control.
- **No in-repo scraping.** Browser-automation and scraping dependencies are banned and checked by `scripts/check-invariants.mjs`.

### Optional external PDF service (`PDFish`)

`PDFish` is a **separate external repository/service**; it is not part of this repository. SLR-Magic includes only an optional HTTP connector that is **disabled by default**, with a 250 MB per-file / 2× total cap, `AbortController` timeouts, and `%PDF-` magic-byte plus SHA-256 verification of anything imported.

> [!CAUTION]
> Prefer your local PDF library, open-access sources, publisher-sanctioned text-and-data-mining APIs, and interlibrary loan first. Use any external retrieval service only for works you are lawfully entitled to access, with your own authorized credentials, and in line with publisher terms, institutional policy, and applicable law. Never use this software to bypass paywalls, DRM, or CAPTCHA/anti-bot challenges, and stop if you are rate-limited or challenged. This is informational guidance, not legal advice. Read [`RESPONSIBLE_USE.md`](./RESPONSIBLE_USE.md) before enabling any retrieval or sharing features.

---

## Setup

**Prerequisites:** Node.js 22 (as used in CI) and npm. Go ≥ 1.22 is needed only to compile the native launcher. `rclone` and local-LLM servers (e.g., Ollama) are optional.

```bash
git clone https://github.com/iwas108/SLR-Magic.git
cd SLR-Magic

npm install                  # installs all workspaces
npm run build:contracts      # build shared packages first
npm run build:visual
npm run check                # invariants + typecheck + lint + tests
```

### Run the applications (development)

```bash
npm --workspace=@slr-magic/workbench run dev   # SLR Workbench on http://127.0.0.1:3000 (same as: npm run dev:workbench)
npm run worker:workbench                       # TypeScript worker for background jobs
npm run dev:inter-rater                  # Inter-rater SPA (default port 3001)
npm run dev:viewer                       # Viewer (default port 3002)
```

The viewer and inter-rater dev servers read host/port from `slr-magic.config.json` (or environment variables), which defaults to `127.0.0.1` loopback. Change it to `0.0.0.0` only if you deliberately want LAN access on a trusted network.

### Build

```bash
npm run build:workbench                 # production build of the IDE
npm run build:viewer              # viewer (hosted-path build)
npm run build:inter-rater
npm run build:launcher-assets     # multi-chunk viewer assets -> launcher/dist/ for Go embed
npm run build:all                 # contracts, visual, ide, viewer, inter-rater
npm run build:standalone:all      # single-file HTML bundles (see below)
npm run build:dist-bin            # stage standalone files + SHA256SUMS.txt in dist-standalone/
```

> [!NOTE]
> The helper scripts `install.sh`, `install.ps1`, `install.bat`, and `npm run setup` predate v2.0 and still assume the v1 layout (including Python tooling). Use the `npm install` workflow above.

---

## Offline Viewer & Inter-Rater Builds

Tagged releases are intended to publish, via [`.github/workflows/release-standalone.yml`](./.github/workflows/release-standalone.yml):

| Artifact | Platform | Notes |
| :--- | :--- | :--- |
| `slr-viewer.html` | Any modern browser | Single file; open directly (`file:///`) and load a `.slr-viewer` snapshot. |
| `slr-viewer-windows-amd64.exe`, `slr-viewer-linux-amd64`, `slr-viewer-darwin-amd64`, `slr-viewer-darwin-arm64` | Windows / Linux / macOS | Go launcher that serves the embedded viewer on an ephemeral loopback port (`127.0.0.1:0`) and opens your browser. |
| `inter-rater.html` | Any modern browser | Single-file blinded reviewer client. |
| `SHA256SUMS.txt` | — | Verify downloads against these checksums. |

Download from [GitHub Releases](https://github.com/iwas108/SLR-Magic/releases). Native binaries are built in CI; local Go builds require Go ≥ 1.22.

Hosted copies (base path `/SLR-Magic/<app>/dist/`) are published on GitHub Pages at the [Inter-Rater SPA](https://iwas108.github.io/SLR-Magic/inter-rater/dist/) and the [SLR Viewer](https://iwas108.github.io/SLR-Magic/slr-viewer/dist/). Treat them as convenience copies; for sensitive material, prefer the offline builds.

---

## Interface Screenshots (v2.0)

Captured at `1440×900` from live local runs across Clinical PICO, Scoping Review, and 1,050-record benchmark projects:

| SLR Workbench: Frozen Protocol & Codebook | SLR Workbench: Ingestion & Deduplication |
| :---: | :---: |
| ![Frozen protocol and dynamic codebook](./docs/ss/v2/02-workbench-protocol-codebook.png) | ![PRISMA-S search log and DOI deduplication](./docs/ss/v2/03-workbench-ingestion-dedupe.png) |
| *Content-hashed frozen protocol (`v1.0.0`) and typed Stage 4 codebook.* | *PRISMA 2020 identification accounting and DOI duplicate removal.* |

| SLR Workbench: Local-First Model Hub | SLR Workbench: Full-Text Screening & PDF |
| :---: | :---: |
| ![Local Ollama model hub](./docs/ss/v2/04-workbench-model-hub-local.png) | ![Stage 2 full-text screening with PDF preview](./docs/ss/v2/06-workbench-screening-pdf-highlight.png) |
| *Local Ollama endpoint (`gemma4:12b`) and direct prompt test.* | *Stage 2 queue with embedded local PDF preview and criteria.* |

| SLR Workbench: Stage 4 Coding Studio | SLR Workbench: PRISMA 2020 Flow Diagram |
| :---: | :---: |
| ![Stage 4 coding studio with page-tagged text](./docs/ss/v2/07-workbench-coding-studio.png) | ![Count-conserved PRISMA 2020 flow diagram](./docs/ss/v2/08-workbench-prisma-2020.png) |
| *Side-by-side `[Page N]` full text and structured extraction fields.* | *Count-conserved PRISMA 2020 SVG/PDF diagram (`diff = 0`).* |

| SLR Workbench: 19-Chart Analytics Studio | SLR Workbench: Three.js 3D Projection |
| :---: | :---: |
| ![19-Chart ECharts Studio](./docs/ss/v2/09-workbench-analytics-studio.png) | ![Three.js 3D scene projection](./docs/ss/v2/10-workbench-3d-visualizer.png) |
| *Unique Paper Prevalence vs. Hare-Hamilton Tag Share metrics.* | *Interactive Three.js 3D projection with 2D SVG fallback.* |

| SLR-Inter-Rater: Track A Blinded Review | SLR-Viewer: Offline Read-Only Explorer |
| :---: | :---: |
| ![Inter-Rater Track A blinded pre-screen](./docs/ss/v2/11-inter-rater-blinded.png) | ![SLR-Viewer read-only coding explorer](./docs/ss/v2/12-slr-viewer-explorer.png) |
| *SHA-256-verified blinded bundle without AI outputs.* | *Read-only snapshot explorer mirroring SLR Workbench.* |

| Dark Theme: SLR Workbench Screening | Dark Theme: SLR-Viewer Analytics |
| :---: | :---: |
| ![SLR Workbench dark mode screening](./docs/ss/v2/13-workbench-dark-screening.png) | ![SLR-Viewer dark mode 19-Chart Studio](./docs/ss/v2/14-viewer-dark-analytics.png) |
| *Dark-theme full-text screening with PDF preview.* | *Dark-theme ECharts Studio stacked by HITL provenance.* |

All 14 v2.0 screenshots are stored in [`docs/ss/v2/`](./docs/ss/v2) and showcased in the [landing page gallery](https://iwas108.github.io/SLR-Magic/#gallery).

---

## Known Limitations

Tracked in [`technical-deb.md`](./technical-deb.md):

- **Native launchers (`TD-002`).** Go binaries are compiled in CI, not in every local environment.
- **Inherited domain branch coverage (`TD-003`).** Five inherited Workbench domain files remain slightly below 100% branch coverage; workspace coverage thresholds pass.
- **Legacy helper scripts (`install.sh`, `install.ps1`, `install.bat`).** These predate v2.0; use the `npm install` monorepo workflow above.
- This is pre-release software. Validate outputs against your own protocol and report limitations transparently (e.g., alongside PRISMA 2020 reporting).

---

## Documentation Index

- [`RESPONSIBLE_USE.md`](./RESPONSIBLE_USE.md): responsible, ethical, and lawful use
- [`architecture.md`](./architecture.md): monorepo topology and security boundaries
- [`methodology.md`](./methodology.md): protocol, HITL tracks, and reporting methodology
- [`files.md`](./files.md): repository file map
- [`technical-deb.md`](./technical-deb.md): deferred technical debt
- [`improvements.md`](./improvements.md): work-package and release ledger
- [`docs/INVARIANTS.md`](./docs/INVARIANTS.md): static invariants
- [`agents.md`](./agents.md): developer and coding-agent directives

---

## License

Distributed under the **MIT License** (declared in [`package.json`](./package.json)).
