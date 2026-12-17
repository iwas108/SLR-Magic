# CLAUDE.md — SLR-Magic v2.0 Cross-Agent Operational Guide

This repository uses a synchronized dual-agent workflow (**Antigravity** via `agents.md` and **Claude Code** via `CLAUDE.md`).

## First Read on Every Session
1. Read `WORKPLAN.md` to identify the active Work Package (`WP-xxx`).
2. Read `SESSION_HANDOFF.md` for the exact last gate status, branch state, and next steps.
3. Read `agents.md` for full architectural invariants.

## Monorepo Layout (`v2-dev`)
- `packages/slr-contracts` (`@slr-magic/contracts`) — Zod schemas for v2.0 portable formats, protocols/codebooks, HITL proposals/decisions, and opt-in external `PDFish` HTTP API.
- `packages/slr-visual` (`@slr-magic/visual`) — Shared 19-chart dynamic-codebook ECharts Studio, 13-invariant PRISMA 2020 SVG engine, and template-driven Three.js visualizer.
- `apps/slr-workbench` (`@slr-magic/workbench`) — Local-first Next.js 16 + Drizzle ORM + SQLite (`slr.db` + `slr_texts.db`) + TypeScript worker core.
- `apps/slr-viewer` (`@slr-magic/viewer`) — Offline React + Dexie/IndexedDB snapshot visualizer with local PDF proof highlighting and interactive Three.js 3D canvas.
- `apps/inter-rater` (`@slr-magic/inter-rater`) — Offline React SPA for Track A blinded 4-stage human review (`.slr-review` v2.0) and Consensus/IRR signing (`.slr-review-consensus`).
- `launcher/` — Go binary embedding `apps/slr-viewer` assets.

## Non-Negotiable Rules
- **Branch & History Policy**: `main` is the clean-slate `v2.x` release branch (`M8` / `1A` history purge completed, with `v2-dev` aligned). Branch new feature work from `main` or `v2-dev`.
- **Portable Bundle Policy**: `.slr-review`, `.slr-viewer`, and `.slr-archive` support Gzip compression (`PUBLICATION_SAFE`) and optional ZIP packaging with embedded SHA-256-verified PDFs (`INTERNAL_ONLY_CONTAINS_PDFS`). Always strip embedded PDFs before public/supplementary release.
- **Zero Scraping Policy**: Never add `puppeteer`, `selenium`, `undetected-chromedriver`, `playwright-stealth`, or Python scrapers inside `SLR-Magic`. `PDFish` stays external and disabled by default.
- **No Umbrellanizer / No v1 Shims**: Do not reintroduce `umbrellanizer_results`, `taxonomy-resolver`, `v1-sqlite-importer`, or `CAST(Project_ID AS TEXT)`.
- **Human-in-the-Loop (HITL)**: AI models emit non-authoritative `llm_proposals` only; human decisions own authoritative cohort state.
- **Code Discipline**: Files across all 5 workspaces (`apps/*/src`, `packages/*/src`, and `scripts/`, excluding tests) must stay `<= 300` lines. Domain layer remains pure TypeScript with 100% test coverage.
- **Mandatory Gate**: Always run `npm run check` (`node scripts/check-invariants.mjs && npm run typecheck && npm run lint && npm test` across all 5 workspaces) and update `WORKPLAN.md` + `SESSION_HANDOFF.md` before finishing a WP or milestone.
