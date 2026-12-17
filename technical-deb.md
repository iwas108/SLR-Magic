# SLR-Magic Technical Debt Ledger

This document tracks deferred architectural cutovers, environment-gated builds, and post-Phase-5 cleanup items.

## Active Technical Debt

| ID | Affected Module | Severity | Description | Resolution Requirements |
| :--- | :--- | :--- | :--- | :--- |
| `TD-002` | `launcher/` | Low | Go CLI (`go`) is not installed locally in this environment, so native Go launcher binaries (`.exe`/ELF/Mach-O) are not built during local verification. | Build via `.github/workflows/release-standalone.yml` or run `go build` locally once Go >= 1.22 is on `PATH`. |
| `TD-003` | `apps/slr-workbench` | Low | 5 inherited Workbench domain files (`independent-core-check.ts`, `independent-core-replacement.ts`, `decisions-log-tiebreak.ts`, `decisions-log-sections.ts`, `verification-pack.ts`) remain slightly below 100% branch coverage. | Add targeted branch tests to bring inherited domain files to 100% branch coverage while keeping workspace thresholds green. |

## Resolved Debt

| ID | Affected Module | Severity | Description | Resolved Date / Commit |
| :--- | :--- | :--- | :--- | :--- |
| `TD-R01` | `apps/slr-viewer/public/fonts/` | Low | 3 byte-identical `*-700-normal.woff2` font files duplicated `*-400-normal.woff2` (`stix-two-text`, `eb-garamond`, `roboto`). | Resolved in Phase 5 (`e1a2b18`): deduplicated via `@font-face` in `apps/slr-viewer/src/index.css`. |
| `TD-R02` | `slr-workbench/` (repo root) | Low | Stale tracked `next-env.d.ts` and `tsconfig.tsbuildinfo` remained at repo root after `apps/slr-workbench/` promotion. | Resolved in Phase 5 (`e1a2b18`): removed stale root `slr-workbench/` tracked artifacts. |
| `TD-R03` | `apps/slr-viewer` & `apps/slr-workbench` (`TD-001`) | Medium | Cut over `apps/slr-viewer` UI to clean-break `.slr-viewer` v2.0 + `@slr-magic/visual`, and expose v2.0 API routes (`archive-v2`, `viewer-snapshot-v2`, `hosting`, `sync/rclone`, `hitl/track-a`, `hitl/track-b`) + `V2GovernanceAndPortabilityPanel.tsx` in `apps/slr-workbench`. | Resolved on `v2-dev` (`feat(v2): complete viewer v2.0 UI cutover...`). |
| `TD-R04` | `apps/slr-viewer` (`TD-004`) | Low | Removed dead v1 viewer services, screens, and components (`StorageService.ts`, `ViewerContext.tsx`, legacy directories) during M6 viewer polish. | Resolved in `M6` (`239634b`). |
