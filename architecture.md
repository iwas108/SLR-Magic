# SLR-Magic v2.0: System Architecture Blueprint

This document defines the clean-break v2.0 monorepo architecture, module boundaries, and security invariants for **SLR-Magic v2.0** (`v2-dev`).

---

## 1. Monorepo Topology (`npm` Workspaces)

SLR-Magic v2.0 is organized into shared packages, local-first applications, and a native loopback launcher:

1. **`packages/slr-contracts` (`@slr-magic/contracts@2.0.0`)**: Zero-framework Zod v2.0 schemas for `.slr-archive`, `.slr-review`, `.slr-viewer`, `ProtocolDefinition`, `CodebookDefinition`, `protocol_amendments`, `PROPOSAL` / `HumanDecision` HITL contracts, and opt-in external `PDFish` HTTP DTOs.
2. **`packages/slr-visual` (`@slr-magic/visual@2.0.0`)**: Shared dynamic-codebook metric engine (Unique Paper Prevalence vs. Hare-Hamilton Tag Share), 19-chart ECharts Studio option builder (`buildStudioChartOption`), 13-invariant PRISMA 2020 validator and SVG renderer (`validatePrisma2020`, `renderPrisma2020Svg`), and template-driven 3D scene compiler + 2D SVG fallback (`compileTemplate3dScene`, `renderTemplate2dFallbackSvg`).
3. **`apps/slr-workbench` (`@slr-magic/workbench@2.0.0`)**: Local-first Next.js 16 + Drizzle ORM + dual SQLite (`slr.db` + `slr_texts.db`) + auto-managed TypeScript worker core (`ModelProviderRouter` for Ollama, `llama-server`, LM Studio, vLLM, OpenAI, Anthropic, OpenRouter/custom, Gemini) with per-project workflow/codebook editors, Ground-Truth & Prompt Lab with Critic auto-loop, Edge-Case/Trap Finder/Consistency Bench & Rolling QC, strict DDD layering (`domain/`, `application/`, `infra/`, `api/`, `ui/`, `worker/`), ESLint import boundary rules, and `<= 300`-line non-test source files.
4. **`apps/slr-viewer` (`@slr-magic/viewer`) + `launcher/`**: Offline read-only mirror of `apps/slr-workbench` (`ReadOnlyWorkbenchApp` + `@/*` alias to `apps/slr-workbench/src` + IDE `globals.css` design tokens + 7 read-only screens: `Protocol`, `Records`, `Review`, `Coding`, `Record journey`, `Reports & Export`, `3D & Visual Studio`), sharing the identical 2-arm PRISMA 2020 SVG + client-side `svg2pdf.js`/`jsPDF` Vector PDF export, `19-Chart Studio` + generic `ThreeSceneRenderer` 3D Projection, and `VirtualApiRouter` hydration (`hydrateWorkbenchDb.ts`) for gzipped/JSON `.slr-viewer` v2.0 snapshots, multi-chunk Vite bundle embedded in Go `launcher/` (`127.0.0.1:0`), and standalone `file:///` single-file HTML distribution.
5. **`apps/inter-rater` (`@slr-magic/inter-rater`)**: Offline React SPA for Track A blinded multi-human 4-stage review (`.slr-review` v2.0 with pure-JS FIPS 180-4 SHA-256 parity, local PDF attachment, and Track A Consensus/IRR `.slr-review-consensus` signing).

```mermaid
flowchart TD
    Contracts["packages/slr-contracts (Zod v2.0 Schemas)"] --> Visual["packages/slr-visual (19-Chart Studio, PRISMA 2020, 3D Compiler)"]
    Contracts --> IDE["apps/slr-workbench (Next.js 16 + Drizzle + TypeScript Worker)"]
    Visual --> IDE
    Contracts --> InterRater["apps/inter-rater (Track A Blinded SPA)"]
    Contracts --> Viewer["apps/slr-viewer (Offline Snapshot SPA)"]
    Visual --> Viewer
    IDE <-->|"SQLite (slr.db + slr_texts.db)"| DB["Local Project Databases"]
    IDE -->|"Export Blinded .slr-review v2.0"| InterRater
    InterRater -->|"Signed Consensus Bundle"| IDE
    IDE -->|"Export .slr-viewer v2.0"| Viewer
    Viewer -->|"Multi-Chunk Embed"| Launcher["launcher/ (Go Loopback 127.0.0.1:0)"]
    IDE <-->|"Local-Only Loopback or Opt-in LAN"| UserBrowser["Researcher Browser"]
    IDE -->|"Opt-in Verbatim Sync (shell: false)"| Rclone["External rclone CLI"]
    IDE -.->|"Opt-in Disabled-by-Default HTTP (250 MB / 2x Cap)"| PDFish["External PDFish Service"]
```

---

## 2. Security, Network & Legal Boundaries

- **External `PDFish` Boundary**: `PDFish` stays completely outside this repository. Only opt-in HTTP connector support (disabled by default, 250 MB per-file / 2× total cap, `AbortController`, `%PDF-` magic-byte and SHA-256 verification) is permitted inside `SLR-Magic`.
- **Zero In-Repo Scraping**: Browser-automation and scraping dependencies (`puppeteer`, `selenium`, `playwright-stealth`, `undetected-chromedriver`, and `python_engine/`) are banned and enforced by `scripts/check-invariants.mjs`.
- **Local-First Hosting Defaults**: Both `apps/slr-viewer` and `apps/slr-workbench` per-project hosting default to loopback (`127.0.0.1`). Switching a project to `lan` (`0.0.0.0`) requires explicit `lanWarningAcknowledged: true`.
- **Opt-In Verbatim `rclone` Sync**: Disabled by default; validates remote names and paths against shell metacharacters and `..` traversal, executing `rclone` with `shell: false` and `--checksum`.

---

## 3. Clean-Break v2.0 & Static Invariants

- **Zero v1 Compatibility Shims**: Legacy `slr.db` importers, `CAST(Project_ID AS TEXT)` shims, Umbrellanizer, and LaTeX Reference Syncer are removed.
- **Architectural Enforcement**: `npm run check` (`node scripts/check-invariants.mjs && npm run typecheck && npm run lint && npm test`) enforces `domain/` purity, `<= 300`-line source files, zero AI-to-human decision bypass (invariant rule 12), and ESLint layer boundaries.
