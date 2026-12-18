# SLR-Magic v2.0 Session Handoff Ledger

This file enables seamless, zero-context-loss handoffs between **Antigravity** and **Claude Code**.
Read `WORKPLAN.md` and this file at the start of any session, and update both before ending or handing off.

## Current State
- **Active Branch**: `main` (`v2.2.0` release; `v2-dev` aligned to `main`)
- **Active Phase**: `v2.2.0` Release (`B2D` Stages 0–14 + Standalone FAIR Exports + Real Digital Twin 3D Showcase + SEO)
- **Completed Work Packages / Milestones**:
  - `WP-001` through `WP-024` (`DONE`)
  - `M1` — Multi-Vendor & Local-First Model Hub + Auto-Managed Worker (`DONE`)
  - `M2` — Domain-Neutral Project Configuration, Stage Toggles, Criteria/QA/Codebook Editors & Modernized Shell (`DONE`)
  - `M3` — Ground-Truth Datasets & Iterative Prompt Lab with Critic Auto-Loop (`DONE`)
  - `M4` — Edge-Case & Inter-/Intra-Model Consistency Workbench + Rolling QC (`DONE`)
  - `M5` — `apps/inter-rater` v2.0 Dynamic 4-Stage Parity & Lint Zero (`DONE`)
  - `M6` — `apps/slr-viewer` Full UX Polish, Local PDF Proof Highlighting & Real 3D Canvas (`DONE`)
  - `M7` — Cross-App End-to-End Integration, Documentation & Release Readiness (`DONE`)
  - `T0`–`T8` — Full-Scale Ecosystem E2E Testing & Iterative Improvement (`DONE` — commits `79359e5`, `7587606`, `b40690a`, `b847048`, `7ce00da`, `4dca733`)
  - `U1`–`U5` — Unified IDE-Mirroring `SLR-Viewer` & Canonical v2.0 Data Architecture (`DONE` — commit `b76b335` + `U5-polish` commit)
  - `R1`–`R8` — Universal SLR Readiness, Live E2E Verification, `docs/ss/v2/` Showcase (14 PNGs) & `index.html` / `README.md` Overhaul (`DONE` — commits `a4f87b8`, `ad0b1d6`, `15ed014`, + `R6`–`R8` final commit)
  - `UI-4.3.5` — Tailwind CSS `4.3.5`, Spacious Compact UI (`13px` base / `12px` floor / slate+cobalt), Repo-Wide God-Code Elimination (`<= 300` lines enforced across all 5 workspaces + `scripts/`), Live Browser Audits & 14 Refreshed `docs/ss/v2/*.png` Screenshots (`DONE` — commits `bd26e56`, `6635440`, `b479e01`, `6361cee`, `78846ea`, + Phase 6 close-out)
  - `M8` — Clean-Slate `v2.0.0` GA Release & Final Polish (`DONE` — card padding refresh `4c13408`, second-pass God-code decomposition `85e833c`, `codebook-metrics-portable.ts` bibliographic metadata fix + 14 `2880×1800` HiDPI screenshots `778778c`, `package-lock.json` sync, orphan `main` + `v2.0.0` tag)
  - `V2.0.1` — `surfaceCard` Padding Fix, `SLR Workbench` Rename (`apps/slr-workbench`, `@slr-magic/workbench`), Refreshed `2880×1800` Screenshots & Read-Only `SLR-Workbench` Migration Export (`DONE` — tag `v2.0.1` live with 10 assets)
  - `V2.1.0` — Compressed ZIP/Gzip Embedded-PDF Portability (`.slr-review`, `.slr-viewer`, `.slr-archive`), 1-Click Publication Strip-PDF Re-Export (`SLR Workbench`, `apps/inter-rater`, `apps/slr-viewer`), Gemini Batch UI & Stage-Settings Parity, and Regenerated Local Gitignored Exports (`DONE`)
  - `B2D` — Birth-to-Death Full-Ecosystem Lifecycle Audit & Final Verification (`Stages 0–14` + `Final`, `DONE` on `v2-dev`)
  - `V2.2.0` — Standalone `CITATION.cff` / `datapackage.json` Exports, Real Digital Twin 3D Showcase (`15` screenshots in `docs/ss/v2/`), `robots.txt` / `sitemap.xml` & Brand-Disambiguating SEO (`DONE`)
- **Next Milestone**: None (`v2.2.0` released on `main`)
- **Last Passing Gate**:
  - `npm run check`: exited 0 (`check-invariants.mjs` across all 5 workspaces + `scripts/` <= 300 lines + `typecheck` + `--max-warnings=0` `lint` + full workspace `npm test`).
  - `npm run test:coverage`: exited 0 (`489` test files / `1,669` tests passed; `All files` `97.07%` statements/lines, `90.35%` branches, `99.25%` functions; `src/domain/` >=98% branches & `src/application/` >=80% branches thresholds met).
  - `build:contracts`, `build:visual`, `build:workbench`, `build:launcher-assets`, `build:standalone:all` (`slr-viewer-v1.1.62.html`, `inter-rater-v0.0.29.html`), and `@slr-magic/inter-rater` / `@slr-magic/viewer` Vite preview builds: exited 0.
  - **Live Browser Audits (`B2D Final`)**: verified `SLR Workbench` (`127.0.0.1:3000`, `Reports & Export` Table 1/PRISMA 2020 Checklist/RIS/CSL-JSON/Embed All Project PDFs + `3D & Visual Studio` `Validate YAML`), `Inter-Rater` (`127.0.0.1:4173`, Stage 1 sample v2.0 bundle), `SLR Viewer` (`127.0.0.1:4174`, sample snapshot, `Verify SHA-256 Now`, `Reports & Export`, `3D & Visual Studio`), and `index.html` (`127.0.0.1:4180`, all 14 gallery PNGs + lightbox loaded) with `0` console errors across all 4 surfaces.

## Locked-In Architectural Decisions
1. **Topology 4 (Phased Strangler) + Clean-Break v2.0**: `SLR-Workbench` promoted into `apps/slr-workbench/`. Zero backward compatibility with v1 `slr.db` or v1 schemas.
2. **Git History Purge (`1A` / `M8`)**: **ON HOLD**. Never touch `main` or `origin` until explicitly instructed.
3. **External `PDFish` Boundary (`2A`)**: `PDFish` stays completely outside this repo. Only opt-in HTTP client contract (disabled by default) in `packages/slr-contracts`. Zero scraping deps allowed in `SLR-Magic`.
4. **Single Viewer + Utilities Triage**: Only `apps/slr-viewer` + Go `launcher/`. Keep 19-chart ECharts Studio (refactored onto dynamic codebook), opt-in `rclone`, opt-in LAN `0.0.0.0` toggle, `.slr-archive` v2.0. Remove Umbrellanizer, LaTeX Reference Syncer, and `python_engine/`.
5. **HITL (`5A`)**: AI emits `PROPOSAL` records only. Track A ($H \ge 2$ humans via `apps/inter-rater`) and Track B ($H = 1$ blind calibration + $K \ge 2$ same-class models + human adjudication/supervised sign-off).
6. **Local-First LLMs (`3A`, `M1`)**: Pure-`fetch` adapters (`OllamaAdapter`, `LocalOpenAiAdapter`, `OpenAiAdapter`, `AnthropicAdapter`, `OpenRouterCustomAdapter`, `GeminiInteractionsProvider`) routed via `ModelProviderRouter` (`generateWithProfile` / `testModelProfile`) and `WorkerRunProcessor`.
7. **Domain-Neutral Protocol & Workflow Config (`M2`)**: Per-project `workflow_config.v2` (`ReviewType`, stage toggles enforced in run preview & execution, research questions), 5 generic/domain starter templates, visual Criteria/QA Rubric/Codebook editors, and `@slr-magic/visual` dynamic codebook synthesis.
8. **Ground-Truth & Prompt Lab (`M3`)**: Project-scoped `ground_truth_datasets.v2` (CSV import, manual curation, Track A/B/Review human label sync) + `prompt_lab_experiments.v2` (live Recall/Precision/F1/Cohen's $\kappa$, failure inspector, LCS diff, bounded Critic auto-loop 1–5 iterations with recall-regression guard, and explicit human promotion to protocol draft).
9. **Edge-Case & Consistency Workbench + Rolling QC (`M4`)**: Project-scoped `edge_cases.v2` (manual pin, auto-harvest from Prompt Lab/Consistency/Human-AI conflicts, TF-IDF & `HttpEmbeddingRunner` hybrid Trap Finder), `consistency_bench_runs.v2` (same-model $R$-run stability & $K$-model Track B peer-class matrix with Fleiss' $\kappa$/Krippendorff's $\alpha$), and `rolling_qc_batches.v2` (deterministic seeded spot-checks with Wilson 95% CI & Clopper-Pearson FN drift alerts).

10. **`apps/inter-rater` v2.0 Dynamic 4-Stage Parity & Consensus (`M5`)**: Pure-JS FIPS 180-4 SHA-256 parity with `apps/slr-workbench` (browser/`file:///` + Node safe), dynamic 4-stage `.slr-review` v2.0 UI (Stage 1 T&A, Stage 2 Full-Text + `[Page N]` quote spans, Stage 3 QA rubric + `computeQaSummaryV2`, Stage 4 all-6 codebook field types + quote grounding), browser-only local PDF attachment, Track A Consensus & IRR Workbench (Cohen's/Fleiss' $\kappa$, Krippendorff's $\alpha$, `.slr-review-consensus` signing), and 0 ESLint errors/warnings (`--max-warnings=0`).

11. **`apps/slr-viewer` v2.0 Polish, Local PDF Proof Highlighting & Three.js 3D (`M6`)**: Dead v1 viewer code removed; `PortablePaperRecordV2` preserves `verifiedQuotes`, `rationale`, `extracted`, and `quality` from IDE snapshot export; browser-only `LocalPdfContext` + `ViewerLocalPdfPane` + `PdfCanvasViewer` highlight verified `[Page N]` quotes locally with `pdfjs-dist`; interactive Three.js 3D canvas (`Scene3DCanvas`) renders `grid_pillars` / `cluster_spheres` / `temporal_ribbon` with WebGL-safe 2D SVG fallback and node-to-record drilldown; PRISMA Vector PDF (`svg2pdf.js`), ECharts PNG/PDF, and FAIR RFC 4180 CSV exports wired.

12. **Cross-App E2E Fidelity & Release Readiness (`M7`)**: IDE `.slr-archive` / `.slr-viewer` v2.0 exports preserve `workflowRqs`, `qaRubric`, `qaThresholds`, `amendments`, Stage 3 QA carry-forward, and 13-invariant conserved PRISMA counts; `exportAuthoritativeCohort` prioritizes `hd_consensus_` Track A decisions over individual blinded ratings; cross-app E2E suite (`m7-cross-app-e2e.test.ts`) verifies IDE ↔ `inter-rater` ↔ `slr-viewer` ↔ `@slr-magic/visual` SHA-256, IRR, PRISMA, 3D, and isolation parity.

## Immediate Next Actions
1. `SLR-Magic v2.1.0` is released on `main` (`v2.0.1` + `v2.1.0` tags pushed; `.github/workflows/release-standalone.yml` compiles the 4 native Go binaries + singlefile HTMLs). Future work should branch from `main` / `v2-dev` and pass `npm run check`.
