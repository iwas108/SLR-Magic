# SLR-Magic v2.1+ Birth-to-Death Researcher Lifecycle Plan & Tracker

Branch: `v2-dev` (fast-forwarded from `main` `6894aa2`)
Gate command per stage: `npm run check` (`node scripts/check-invariants.mjs && npm run typecheck && npm run lint && npm test`)

## Stage Status Ledger

| Stage | Lifecycle Phase | Status | Commit | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `Stage 0` | Birth: Landing, Installers, Shell, Vault, Backups, Hosting & Settings | `DONE` | `v2-dev` | Dual-DB backup+restore, vault split-brain, restore confirm, `maxPdfSizeMb`, installers, `index.html`; 474 files / 1,633 tests passed |
| `Stage 1` | Projects: Create, Switch, Archive Import, Delete | `DONE` | `v2-dev` | `app_settings` delete cascade, empty-workspace `.slr-archive` import, project summaries, template init, workflow link fix; 475 files / 1,636 tests passed |
| `Stage 2` | Protocol: Workflow, Criteria, QA, Codebook, Consistency, Freeze | `DONE` | `v2-dev` | Dynamic Stage 1–3 schema regen, Stage 3 prompt preservation, `v1.1.0` parent, consistency rules editor, PRISMA-P; 476 files / 1,638 tests passed |
| `Stage 3` | Models & Providers + Prompt Lab | `DONE` | `v2-dev` | Stage 4 `{{codebook_rendered}}` promotion, `LOCAL_OPENAI` key guard, Critic `bestCandidateId`+schema, Train/Hold-out split, JSON smoke test; 478 files / 1,644 tests passed |
| `Stage 4` | Identification: Searches, Duplicates, Records, Study Grouping | `DONE` | `v2-dev` | PRISMA accounting/PRISMA-S, RIS/BibTeX/TSV/semicolon, `MERGE_A_INTO_B`, Records filters/CSV, Batch DOI lookup; 480 files / 1,649 tests passed |
| `Stage 5` | Full Texts & PDF Acquisition | `DONE` | `v2-dev` | PDFish SHA-256 + flat DTO + abort, Unpaywall SQLite OA cache, single-download OA, v3 layout upgrade + bulk confirm OK, batch drag-drop upload; 481 files / 1,651 tests passed |
| `Stage 6` | Automated Screening & Extraction Runs + Worker | `DONE` | `v2-dev` | `PAUSED_CALIBRATION` resume ack, non-Gemini pricing & budget resume, Gemini Batch thought strip, Flex stale recovery, Stage 3–4 quote reverification + Stage 4 coding rederive, 3-tier context sharding; 482 files / 1,655 tests passed |
| `Stage 7` | Human-in-the-Loop Review & PDF Proofing | `DONE` | `v2-dev` | Backward cursor `Prev 50`, dynamic protocol criteria/QA, PDF highlight/page reset, auto-advance, Pin Edge Case + Add to GT; 483 files / 1,658 tests passed |
| `Stage 8` | Scientific Validation & Offline `apps/inter-rater` | `DONE` | `v2-dev` | Track A/B bugs & reveal workbench, custom QA scale validation, `PdfViewer` TextLayer/cancel/persistent PDFs, `QuotaExceededError` safety, Paper Navigator; 485 files / 1,665 tests passed |
| `Stage 9` | Consistency & QC (`ConsistencyQcScreen`) | `DONE` | `v2-dev` | `[Page N]` hydration, `model_consistency_runs`, Blind Rolling QC + CI drift gate + FN promotion, Trap Finder batching, CSV exports; 486 files / 1,667 tests passed |
| `Stage 10` | Deep Data Extraction & Codebook Coding | `DONE` | `v2-dev` | `boolean`/`numeric`/`free_text` save & quote-before-value, 6-type CSV+`item_list` exports, `not (A and/or B)` DSL, targeted amendment, select-to-cite, stepper; 488 files / 1,673 tests passed |
| `Stage 11` | Backward & Forward Snowballing | `DONE` | `v2-dev` | PRISMA Arm-2 conservation, `Start Iteration N+1`, 0-citation chases, Stage 2-disabled + HITL seeds, OpenAlex 3rd source, opt-in Protocol §8/Benchmarks; 490 files / 1,678 tests passed |
| `Stage 12` | Record Journey & Viewer Hydration | `DONE` | `v2-dev` | Stage 2-disabled detail parity, dynamic QA/exclusions/Stage 4, `coding_records` audit trail + descendants + HITL provenance, Dossier MD/JSON, Diff CSV, URL/keyboard nav, Viewer hydration; 492 files / 1,683 tests passed |
| `Stage 13` | 3D & Visual Studio (`packages/slr-visual`) | `DONE` | 493 / 1,687 | `false`/`0`/`NR`/`12.5 ms` metrics, AI+HUMAN dedup, Funnel/Sankey/Sturges/Pareto/Bubble/Grounding, WebGL stability & Z/Color/Size 3D, Vector SVG/CSV/PNG & drilldown, `qaMaxTotal`, YAML validator |
| `Stage 14` | Death: Reports, PRISMA 2020, Portability, `SLR-Viewer` & Launcher | `DONE` | 495 / 1,694 | F5-safe Go launcher + embedded PDFs, lossless `.slr-archive`, sanitizer RQ fix, SHA-256 verify, PRISMA-2020 27-item, Table 1, RIS/CSL-JSON, FAIR |
| `Final` | Full-Ecosystem Verification, Coverage, Builds & Live Browser QA | `DONE` | `v2-dev` | `npm run test:coverage` (489/489 files, 1,669/1,669 tests; 97.07% stmts/lines, 90.35% branches, 99.25% funcs; domain & application thresholds met), all 5 production builds + `inter-rater`/`viewer` preview builds exit 0, live browser QA across all 4 surfaces (`0` console errors), `npm run check` passed |
