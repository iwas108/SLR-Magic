# SLR-Magic v2.0: Repository File Map

Top-level layout of the `v2-dev` monorepo:

## Workspaces (`packages/*` & `apps/*`)
- `packages/slr-contracts/` (`@slr-magic/contracts@2.0.0`) — Shared Zod v2.0 schemas for `.slr-archive`, `.slr-review`, `.slr-viewer`, `ProtocolDefinition`, `CodebookDefinition`, HITL `PROPOSAL`/`HumanDecision`, and opt-in external `PDFish` HTTP DTOs.
- `packages/slr-visual/` (`@slr-magic/visual@2.0.0`) — Dynamic-codebook metrics (Unique Paper Prevalence & Hare-Hamilton Tag Share), 19-chart ECharts Studio option builder, 13-invariant PRISMA 2020 validator + SVG renderer, and template-driven 3D scene compiler + 2D SVG fallback.
- `apps/slr-workbench/` (`@slr-magic/workbench@2.0.0`) — Local-first Next.js 16 + Drizzle ORM + SQLite (`slr.db` + `slr_texts.db`) + auto-managed TypeScript worker application with strict DDD layering (`src/domain/`, `src/application/`, `src/infra/`, `src/api/`, `src/ui/`, `src/worker/`), multi-vendor Model Hub, Ground-Truth & Prompt Lab, Edge-Case/Consistency Bench & Rolling QC, and cross-app E2E suite (`src/application/__tests__/m7-cross-app-e2e.test.ts`).
- `apps/slr-viewer/` (`@slr-magic/viewer`) — Read-only offline mirror of `apps/slr-workbench` mounting `ReadOnlyWorkbenchApp` (`apps/slr-workbench/src/explorer/ReadOnlyWorkbenchApp.tsx`), `hydrateWorkbenchDb.ts`, `importSnapshotV2.ts` (gzip + JSON auto-detection), `DropzoneV2.tsx`, and `useLauncherBridge.ts`, supporting multi-chunk launcher assets and standalone `file:///` single-file HTML builds.
- `apps/inter-rater/` (`@slr-magic/inter-rater`) — Offline React SPA for Track A blinded 4-stage multi-human review (`.slr-review` v2.0, pure-JS FIPS 180-4 SHA-256 `src/lib/sha256.js`, browser-only PDF attachment, and Track A Consensus/IRR `src/lib/consensusV2.js`).

## Native Launcher, Scripts & CI
- `launcher/` & `go.work` — Go loopback (`127.0.0.1:0`) HTTP server embedding `launcher/dist/` multi-chunk viewer assets.
- `scripts/check-invariants.mjs` — Static architectural, file-length (`<= 300` lines), zero-scraping, and HITL anti-bypass invariant checker.
- `scripts/sync-launcher-dist.mjs` — Syncs `apps/slr-viewer/dist/` multi-chunk launcher build into `launcher/dist/`.
- `scripts/build-standalone-dist.mjs` — Stages standalone single-file HTML bundles, checksums (`SHA256SUMS.txt`), and optional Go binaries into `dist-standalone/`.
- `.github/workflows/release-standalone.yml` — Automated release build workflow for standalone HTML bundles and cross-platform Go launcher binaries.
- `.githooks/pre-commit` — Local pre-commit hook running staged-file hygiene and static invariant checks.

## Documentation & Cross-Agent Ledgers
- `agents.md` & `CLAUDE.md` — Synchronized developer and cross-agent directives.
- `WORKPLAN.md` & `SESSION_HANDOFF.md` — Active Work Package (`WP-xxx`) tracker and session handoff ledger.
- `architecture.md`, `methodology.md`, `improvements.md`, `files.md`, `technical-deb.md`, `docs/INVARIANTS.md` — v2.0 architecture, scientific methodology, release ledger, file map, and deferred debt tracker.
- `README.md`, `RESPONSIBLE_USE.md` — Project overview and responsible-use guidance.
