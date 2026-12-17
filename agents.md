# SLR-Magic v2.0: Developer & Coding Agent Directives

Welcome, coding agent! This document contains the master developer instructions, monorepo architecture routing, and strict security/coding invariants for **SLR-Magic v2.0** (`v2-dev`).

> [!IMPORTANT]
> **MANDATORY SESSION STARTUP**:
> At the start of any task, read this file (`agents.md`), `WORKPLAN.md`, and `SESSION_HANDOFF.md` before taking action. Keep `CLAUDE.md` synchronized for cross-agent handoffs.

---

## 1. Monorepo Architecture (`v2-dev`)

SLR-Magic v2.0 is structured as an npm-workspaces monorepo (`packages/*`, `apps/*`, `launcher/`):

1. **`packages/slr-contracts` (`@slr-magic/contracts`)**: Zero-framework Zod schemas for `.slr-archive` v2.0, `.slr-review` v2.0, `.slr-viewer` v2.0, dynamic `CodebookDefinition` / `ProtocolDefinition`, HITL `PROPOSAL` / `HumanDecision` contracts, and opt-in external `PDFish` HTTP DTOs.
2. **`packages/slr-visual` (`@slr-magic/visual`)**: Shared dynamic-codebook 19-chart ECharts Studio, 13-invariant PRISMA 2020 SVG-to-PDF renderer, and template-driven Three.js 3D visualizer.
3. **`apps/slr-workbench` (`@slr-magic/workbench`)**: Local-first Next.js 16 + Drizzle ORM + SQLite (`slr.db` + `slr_texts.db`) + TypeScript worker core with DDD layering (`domain/`, `application/`, `infra/`, `api/`, `ui/`, `worker/`).
4. **`apps/slr-viewer` (`@slr-magic/viewer`)** + **`launcher/`**: The sole read-only offline snapshot visualizer (multi-chunk Vite embedded in Go `launcher/` + lean `file:///` single-HTML fallback) with local PDF quote highlighting and interactive Three.js 3D canvas.
5. **`apps/inter-rater` (`@slr-magic/inter-rater`)**: Offline React SPA for Track A blinded 4-stage multi-human review (`.slr-review` v2.0) and Consensus/IRR signing.

---

## 2. Non-Negotiable Locked Decisions & Invariants

- **Branch & History Policy**: `main` is the clean-slate `v2.0.0` GA release branch (`M8` / `1A` history purge completed, with `v2-dev` aligned). Branch new feature work from `main` or `v2-dev`, and never commit leaked data or secrets.
- **Clean-Break v2.0 Schema**: Zero backward compatibility with v1 `slr.db`, `v1-sqlite-importer`, `CAST(Project_ID AS TEXT)` shims, or legacy `.slr-viewer` 1.1–1.3 formats.
- **External `PDFish` & Legal Safety**: `PDFish` stays completely outside this repository. Only opt-in HTTP connector support (`/api/external/*`, disabled by default, 250 MB / 2x cap, `AbortController`, `%PDF-` + SHA-256 verification) is permitted. Scraping/browser-automation deps inside `SLR-Magic` are banned and enforced by `scripts/check-invariants.mjs`.
- **No Umbrellanizer / No LaTeX Syncer / No `python_engine/`**: Replaced by upfront typed `CodebookDefinition` + `protocol_amendments` to prevent context and epistemic drift. All 19 ECharts panels consume dynamic codebook metrics directly, distinguishing Unique Paper Prevalence from Hare-Hamilton Tag Share Distribution.
- **Human-in-the-Loop (HITL) Authority**: AI models emit non-authoritative `llm_proposals` (`PROPOSAL` only). Track A ($H \ge 2$ humans) and Track B ($H = 1$ blind calibration + $K \ge 2$ same-class models + mandatory adjudication / supervised sign-off) govern all authoritative `human_decisions` (`HUMAN_VERIFIED` vs `HUMAN_SUPERVISED_UNANIMOUS`).
- **Local-First LLM Priority**: Top priority for local models via 2 pure-`fetch` adapters (`OllamaAdapter` `/api/chat` and `LocalOpenAiAdapter` for `llama-server`, LM Studio, vLLM) using `[Page N]` v3 text default and Phase 3B selective opt-in vision.
- **Strict Multi-Project Isolation**: Every project-tied query and worker operation enforces strict foreign-key / `project_id` scoping.
- **DDD & File Discipline**:
  - `apps/slr-workbench/src/domain/` must remain pure TypeScript with 100% unit test coverage.
  - Non-test files across all 5 workspaces (`apps/*/src/`, `packages/*/src/`, and `scripts/`) must stay `<= 300` lines.
  - Zero leaked databases (`*.db*`), PDFs (`pdfs/`, `pdf_library/`), backups (`backups/`), secrets (`.env*`), or archives (`*.slr*`).

---

## 3. Mandatory Verification & Handoff Protocol

Before ending any Work Package:
1. Run `npm run check` (`node scripts/check-invariants.mjs && npm run typecheck && npm run lint && npm test` across all 5 workspaces).
2. Update `WORKPLAN.md` status and `SESSION_HANDOFF.md`.
