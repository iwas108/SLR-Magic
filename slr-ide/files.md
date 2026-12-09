# SLR IDE File & Function Directory (`files.md`)

This document serves as a comprehensive index of every file within the `slr-ide` module, detailing each file's specific function, architectural layer, and core purpose. This directory is specifically designed to assist coding agents in rapid codebase navigation, function searching, and architectural understanding.

---

## 1. Root Configuration & Documentation (`slr-ide/`)

| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `AGENTS.md` | Governance / Directives | Contains workspace-scoped rules, developer instructions, and behavioral guardrails specifically for coding agents operating in `slr-ide`. |
| `architecture.md` | Documentation | Module-scoped blueprint detailing the local Next.js + SQLite desktop application design, data flows, and IPC patterns. |
| `improvements-log.md` | Documentation | Chronological log of incremental features, bug fixes, refactoring iterations (including decision-exclusion code split), and optimizations with sequential IDs (e.g., `#001`). |
| `package.json` | Dependency / Scripts | Defines NPM package dependencies, project metadata, and execution scripts (e.g., `dev`, `prebuild`, `build`, `typecheck`, `lint`). |
| `package-lock.json` | Dependency | Lockfile ensuring reproducible dependency tree installation across environments. |
| `next.config.mjs` | Build Configuration | Next.js configuration injecting `NEXT_PUBLIC_APP_VERSION` and `NEXT_PUBLIC_BUILD_TIME` environment variables. |
| `scripts/bump-version.js` | Build Automation | Node.js script executing prior to build (`prebuild`) to auto-increment the patch version in `package.json`. |
| `tsconfig.json` | Build Configuration | TypeScript compiler configuration defining strict type-checking rules, module resolution, and path aliases (`@/*`). |
| `tsconfig.tsbuildinfo` | Build Configuration | Incremental TypeScript compiler cache file to speed up subsequent type-checking builds. |
| `next-env.d.ts` | Type Declarations | Automatically generated TypeScript definitions for Next.js environment compatibility. |
| `eslint.config.mjs` | Linting Configuration | ESLint configuration file defining strict code quality rules and linting standards. |
| `postcss.config.mjs` | Build Configuration | PostCSS configuration for processing Tailwind CSS utilities and global stylesheets. |
| `README.md` | Documentation | General developer onboarding guide and quickstart documentation for the Next.js workspace. |
| `.gitignore` | Security / Git | Git exclusion rules preventing the leakage of SQLite databases, PDF repositories, environment variables, and build caches. |
| `CLAUDE.md` | Governance / Directives | Quick reference configuration file for AI agent interactions. |

---

## 2. Database & Schema (`slr-ide/db/`)

| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `slr.db` | Persistence | Primary SQLite database storing all active project metadata, paper records, reviewer decisions, and configuration states. |
| `slr.db-shm` / `slr.db-wal` | Persistence | SQLite Write-Ahead Logging (WAL) shared-memory and log files enabling high-concurrency atomic transactions. |
| `cache_index.db` | Persistence / Caching | High-speed SQLite caching database storing MD5 hashes, file sizes, mtimes, extracted titles/DOIs, and page 1 OCR text for rapid local PDF matching. |
| `compression_manifest.json` | Persistence | Manifest file tracking PDF compression statistics, original/compressed file sizes, and cumulative storage savings. |
| `schema.md` | Documentation | Absolute source of truth for the SQLite database schema, documenting table structures (`papers`, `projects`, `configs`, `reviewer_decisions`, `calibration_commit_ledger`, `duplicate_pairs`), foreign keys, indexes, and historical migration changes. |

---

## 3. Public Static Assets (`slr-ide/public/`)

| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg` | Frontend / UI | Static vector illustration assets and branding icons utilized across the Next.js user interface. |
| `public/fonts/` | Offline Assets / Typography | Self-hosted, 100% offline publication font suite (WOFF2/TTF assets for Computer Modern, STIX Two Text, Carlito, EB Garamond, and Roboto) ensuring zero CDN leakage and airgap compliance. |

---

## 4. Scripts & Migration Utilities (`scripts/`)

| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `scripts/dev.mjs` | Server Launcher | Development server launcher resolving network interfaces, custom port configuration, and running Next.js dev server with Turbopack high-speed engine by default. |
| `scripts/start.mjs` | Server Launcher | Production server launcher binding Next.js server to resolved network configurations. |
| `scripts/migrate_rq3a_edge_hardware.py` | Database Migration | Migrates `extracted_data.rq3a_edge_hardware.value` inside `ai_extracted_data` from comma-separated strings or `'NOT_STATED'` to clean string arrays (`['NOT_STATED']` for `'NOT_STATED'`). |
| `scripts/surgical_migrate_rq3a_mcu.py` | Database Migration | Calibrates RQ3a edge hardware taxonomy for active project, renames category to 'Microcontrollers (MCUs)', reallocates pure application processors to IPCs/FPGAs, and asserts 14 MCU papers (30.4%) cohort invariant. |

---

## 5. Python Scraping & Processing Engine (`slr-ide/python_engine/`)

### Core & Infrastructure
| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `requirements.txt` | Dependency | Lists required Python packages (`pypdf`, `cryptography`, `selenium`, `undetected-chromedriver`, `pymupdf`, `pytesseract`, etc.). |
| `core/config.py` | Configuration | Parses environment variables and queries the SQLite `configs` table to establish operational settings for Python subprocesses. |
| `core/db.py` | Database Interop | Provides lightweight SQLite connection management, pragmas enforcement, and query execution helpers for Python scripts. |
| `core/events.py` | Real-time IPC | Formats and emits real-time NDJSON event objects to `stdout`, allowing Next.js API routes to stream progress updates to the frontend. |
| `core/security.py` | Security | Implements cryptographic routines (e.g., AES decryption for locked PDFs) and secure credential/proxy handling. |
| `vector/__init__.py` | Vector Processing | Package initialization file exposing the vector modules to python engine entrypoints. |
| `vector/embedder.py` | Vector Processing | Core embedding wrapper for sentence-transformers and local nomic-embed-text-v1.5 model. |
| `vector/index_manager.py` | Vector Indexing | Manages IdMapIndex creations, additions, updates, removals, and similarity searches. |
| `vector/id_map.py` | Database Interop | Bidirectional SQLite-backed mapper resolving string IDs to deterministic 63-bit integer keys. |

### CLI Entrypoints
| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `entrypoints/detect_duplicates.py` | CLI Subprocess | Implements fuzzy heuristic matching (token set ratios, Scopus Author ID overlap) to detect candidate duplicate paper pairs for human review. |
| `entrypoints/map_publisher.py` | CLI Subprocess | Normalizes raw publisher string fields from ingested literature datasets into standardized academic publisher entities. |
| `entrypoints/match_cache.py` | CLI Subprocess | Executes smart cached PDF matching against local libraries using Paper ID, DOI, Title similarity, MD5 hashes, and Tesseract OCR. Matched files are moved to raw/ eternal library. |
| `entrypoints/verify_pdfs.py` | CLI Subprocess | Audits MATCHED, DOWNLOADED, and SYNCED PDF files on disk using size, header, poison string, page count, and fuzzy title matching. |
| `entrypoints/build_vectors.py` | CLI Subprocess | CLI driver responsible for building and updating vector indices incrementally. |
| `entrypoints/semantic_search.py` | CLI Subprocess | CLI driver performing semantic searches across the paper corpus and PDF cache. |
| `entrypoints/find_traps.py` | CLI Subprocess | CLI driver isolating semantic near-miss traps for pre-calibration. |
| `entrypoints/vector_worker.py` | CLI Subprocess | Persistent daemon process loading embeddings model once and executing queries on stdin. |

### LLM Orchestration & Providers
| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `llm/main.py` | LLM Orchestration | Primary CLI entrypoint for executing Gemini Interactions API task executions. |
| `llm/client.py` | LLM Client | Wrapper for google-genai Client, calling interactions.create with flex-pacing. |
| `llm/screening.py` | LLM screening | Handles text-only title-abstract screening queries. |
| `llm/fulltext.py` | LLM screening | Uploads PDF to Gemini Files API and handles full-text screening queries with cleanup. |
| `llm/extraction.py` | LLM extraction | Executes structured data extraction queries matching custom JSON schemas. |
| `llm/queue_handler.py` | LLM Queue | Asynchronous queue management mechanism feeding paper batches to Gemini client. |
| `llm/database.py` | Database Interop | Interacts with `slr.db` to read configs and write decisions. |
| `llm/budget.py` | Cost Management | Fetches dynamic pricing from Gemini API and verifies budget limits. |
| `llm/test_budget.py` | Testing | Unit test suite validating pricing and budget cutout enforcement logic. |
| `llm/templating.py` | Prompt Management | Hydrates prompt templates using Jinja2 context formatting. |
| `llm/audit.py` | Audit Management | Logs all API interactions, costs, and inputs/outputs to llm_audit_log table. |
| `llm/schema_registry.py` | Schema Registry | Normalizes JSON schemas into uppercase formats accepted by Gemini. |
| `llm/vault.py` | Cryptography | Implements AES-256-GCM + PBKDF2 API key vault encryption/decryption. |
| `python_engine/llm/umbrellanizer.py` | Python Engine | Custom CLI task executor for running the Umbrellanizer taxonomy LLM call. |

### PDF Processing & Validation
| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `pdf/analyzer.py` | PDF Processing | Parses PDF binary structure, inspects internal metadata, and verifies file integrity before allowing ingestion. |
| `pdf/validator.py` | PDF Processing | Validates scientific document validity, enforcing minimum file size (>5KB) and rejecting conference schedules, TOCs, or paywall stubs. |

---

## 6. Frontend Source Code (`slr-ide/src/`)

### Types & Client Libraries (`src/types/` & `src/lib/`)
| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `types/index.ts` | TypeScript Definitions| Defines strict TypeScript interfaces for core entities: `Paper`, `Project`, `Config`, `ReviewerDecision`, `LedgerCommit`, and `DuplicatePair`. |
| `lib/db.ts` | Database Client | Exports the singleton `better-sqlite3` database instance, transaction wrappers, PRAGMA enforcements, and configuration helpers. |
| `lib/db/db-init.ts` | Database Client/Init | Isolation layer handling schema DDL execution, database migrations, default lookup table seeding (startup self-healing PDF path migrations and database healing are disabled). |
| `lib/db/migrate-project-ids.ts` | Database Migration | Self-healing migration helper permanently migrating legacy `default-project` records and PDF repository directories across all 11 tables to `proj-global-predictive-dt`. |
| `lib/llm-operations.ts` | Frontend Utility | Singleton queue process manager initiating background subprocess execution and SSE log streams. |
| `lib/vault.ts` | Cryptography | Node.js cryptographic utilities for vault key encryption/decryption matching python formats. |
| `lib/session.ts` | Session Management | In-memory server-side cache for storing master password inside active sessions. |
| `lib/pdf-utils.ts` | Frontend Utility | Contains helper functions for validating PDF paths, checking file accessibility, managing local preview URIs, and project-deletion asset rescue. |
| `lib/slr-compression.ts` | Compression / Utility | Universal GZIP compression and decompression utility supporting Node.js native `zlib` for API routes and Web Streams (`CompressionStream`/`DecompressionStream`) for client-side previews with automatic magic byte detection. |
| `lib/gemini-thinking-specs.ts` | Configuration / Specifications | Official Google Gemini model thinking specifications reference table and resolver enforcing supported qualitative thinking levels (`minimal`, `low`, `medium`, `high`, `off`) per model. |
| `lib/sync-utils.ts` | Synchronization | Implements the Agnostic BroadcastChannel pattern (`broadcastSync`, `subscribeSyncChannel`) for cross-tab synchronization and reactivity. |

### Core Backend Services & Inter-Rater Libraries (`src/lib/services/` & `src/lib/inter-rater/`)
| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `lib/services/prompt-defaults.ts` | Backend Service | Canonical single source of truth for global baseline prompt templates across all 8 pipeline engines (`fast_filter`, `gatekeeper`, `scientist`, `miner`, `umbrellanizer`, `duplicate_review`, `consolidation_audit`, `prompt_optimizer`) with deterministic SHA-256 prompt hashing. |
| `lib/services/prompt-validator.ts` | Backend Service | Service encapsulating stage baseline JSON schema validation (`fast_filter`, `gatekeeper`, `scientist`, `miner`, `umbrellanizer`, `duplicate_review`, `consolidation_audit`, `prompt_optimizer`) and default schema template generators. |
| `lib/services/prompt-hydrator.ts` | Backend / Domain Utility | Centralized Prompt Template Hydrator matching Python Jinja2 conventions with case-insensitive aliases and fallback protection. |
| `lib/services/trace-normalizer.ts` | Backend Service | Centralized Trace Normalizer Utility service providing robust logic trace mapping, QA/extraction key normalization (`normalizeQaKey`, `matchQaRuleKey`, `matchExtractionKey`), score extraction (`extractScoreValue`), and evidence quote resolution across all RQs and QA variables. |
| `lib/services/taxonomy-resolver.ts` | Backend / Domain Service | Centralized Taxonomy Resolver service enforcing exact case-insensitive key matching, canonical string/dash normalization, isomorphic stage dominance resolution (handling both SQLite strings and parsed objects), and single-source QA/extracted data retrieval. |
| `lib/services/cohort-metrics.ts` | Backend / Domain Service | Centralized Cohort Metrics service providing exact Unique Paper Prevalence calculations, Quota-balanced Tag Share distributions (Hare-Hamilton Largest Remainder Method), and multi-label cohort statistics. |
| `lib/services/goldmine-state-tracker.ts` | Backend Service | Singleton NDJSON state tracker for Gold Mine exports managing execution phase, progress counters, live logs, state restore on reconnect, and process cancellation. |
| `lib/services/process-manager.ts` | Backend Service | Singleton manager for active child process instances, arguments, PIDs, and clean tree termination (`taskkill` / `SIGKILL`). |
| `lib/services/stream-manager.ts` | Backend Service | Encapsulates Server-Sent Events (SSE) stream lifecycles, HTTP keep-alive headers, and periodic heartbeat pings. |
| `lib/services/batch-state-tracker.ts`| Backend Service | Thread-safe memory state manager for batch progress counters, with SQLite `configs` persistence checkpoints for batch resume. |
| `lib/services/batch-pipeline-executor.ts`| Backend Service | Orchestration service for sequential PDF acquisition batches, verbatim repository staging (`repo-stager.ts`), and cloud synchronizations. |
| `lib/services/backup-service.ts` | Backend Service | Background auto-backup scheduler copying database folder db/* to Rclone remotes by interval or changes. |
| `lib/services/semantic-search-cache.ts` | Backend Service | Lightweight SQLite caching system for turbovec semantic searches, fetching up-to-date metadata dynamically on hits. |
| `lib/services/vector-daemon-manager.ts` | Backend Service | Singleton service orchestrating the lifecycle, crash recovery, and request routing of the persistent Python vector worker daemon. |
| `lib/services/pipeline/subprocess-runner.ts` | Backend Service | Helper service orchestrating python child process execution, NDJSON buffering, and stdout/stderr event forwarding. |
| `lib/services/python-path.ts` | Backend Service | Centralized cross-platform Python executable path and virtual environment detector for Windows, Linux, and macOS. |
| `lib/services/pipeline/rclone-sync.ts` | Backend Service | Helper service constructing cloud sync commands, re-connecting OAuth configs, and updating paper local PDF paths to synced repo path upon link generation. |
| `lib/services/archive-service.ts` | Core Services | Core archiving and restore engine providing `exportProjectArchive`, `createProjectPdfZipBuffer`, `purgeProjectZeroTrace`, and `importProjectArchive`. |
| `lib/services/mockup-generator.ts` | Backend Service | Dedicated service for evaluating calibration papers with Gemini REST API following 100% LLM parameters configuration, extracting essential prompt configuration metadata (`getMockupPromptConfigs`), generating import-compatible blinded `.slr` payloads, handling timeout/errors, and tracking PRISMA-isolated LLM audit interactions. |
| `lib/services/prisma-svg-generator.ts` | Backend / Domain Service | Dedicated vector SVG generator service for the PRISMA 2020 flowchart, producing clean standards-compliant XML with exact dynamic text wrapping, rounded boxes, and theme styling. |
| `lib/services/pdf-export-service.ts` | Backend / Domain Service | Vector PDF export service utilizing jsPDF and svg2pdf.js for high-fidelity, infinite-resolution, selectable-text PDF document generation. |
| `lib/inter-rater/adjudication-calculations.ts` | Domain Library | Pure TypeScript calculation library for Cohen's Kappa, agreement formulas, and data extraction JSON comparisons (zero Next.js dependencies, standalone SPA ready). |

### State Management Hooks (`src/hooks/`)
| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `hooks/useAppSync.ts` | Custom Hook | Manages global `BroadcastChannel` synchronization subscriptions using the Mutable Ref Pattern (`useRef`) to prevent stale closures. |
| `hooks/useIngestion.ts` | Custom Hook | Manages the multi-step CSV ingestion workflow, file parsing buffers, CSV source database selection, dynamic column mapping state, and import transactions. |
| `hooks/usePapers.ts` | Custom Hook | Encapsulates paper database queries, calibration pool filtering, server-side pagination (LIMIT/OFFSET), column sorting, search filtering, and CRUD operations. |
| `hooks/useProjectForm.ts` | Custom Hook | Handles form state, input validation, and submission logic for creating and updating literature review projects. |
| `hooks/useProjects.ts` | Custom Hook | Manages project listing retrieval, active project switching, and cloud provider (Google Drive / OneDrive) configuration state. |
| `hooks/usePipeline.ts` | Custom Hook | Manages sequential PDF acquisition/OCR batch pipeline state, Server-Sent Events logging, and cancel controllers. |
| `hooks/useCalibration.ts` | Custom Hook | Manages consensus screening pre-calibration pools, Kappa metrics calculation, and single-paper PDF cache/PDFish retrieval executions. |
| `hooks/useManualScreening.ts` | Custom Hook | State and business logic manager for the manual screening pipeline workspace, handling keyword/semantic filtering, single paper PDF acquisition stream handling, and CRUD updates. |
| `hooks/usePromptStaging.ts` | Custom Hook | State management hook orchestrating the 5-card prompt quest-line, consolidation audits, sandbox benchmark test runs, payload preview confirmation, and multi-turn Human-in-the-Loop prompt optimizations with mutable ref guards. |
| `hooks/useRollingBatch.ts` | Custom Hook | State manager handling rolling batch operations, status polling, and reviewer imports. |
| `hooks/useUmbrellanizer.ts` | Custom Hook | Custom React hook state manager handling papers, results, polling jobs and taxonomy executions. |
| `hooks/useMockupReview.ts` | Custom Hook | State management hook for multi-pool mockup review generation, handling reviewer ID generation, SSE live progress streaming, active prompt configuration metadata caching, manual paper selection, selective rerun execution, partial execution targeting failed reviews only, caching, redownload, and cache invalidation. |
| `hooks/useRollingBatchMockup.ts` | Custom Hook | State management hook for Rolling Batch Mockup Review Generator (Sequential QC), handling reviewer ID generation, SSE live progress streaming, Scientist/Miner prompt config caching, paper selection checklist, targeted partial execution, and multi-tab synchronization. |

### UI Components & Features (`src/components/`)
| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `components/features/pre-calibration/PoolMetricsPanel.tsx` | Presentation Component | Pre-calibration pool quota filling status panel showing target, filled, and progress for Pools A, B, and C. |
| `components/features/pre-calibration/BlindedAdjudicationPanel.tsx` | Presentation Component | Comprehensive blinded review adjudication component visualizing agreement metrics (Kappa, Observed Agreement, Expected Chance, Precision, Weighted Kappa, Schema Match) across Pools A, B, and C, paired with an interactive Pre-Calibration Adjudication Explorer featuring pool switching tabs, sub-tab toggles (Cohort & Discrepancies vs Calibration Audit Ledger), search/filtering, and modal inspection triggers. |
| `components/features/pre-calibration/AdjudicationInspectionModal.tsx` | Modal Component | Comprehensive dual-pane inspection modal supporting Pools A, B, C, and Rolling Batches, rendering bibliographic metadata, full abstracts, side-by-side Reviewer Alpha vs Beta vs Consensus comparisons, and cryptographic commit stamps with keyboard navigation. |
| `components/features/pre-calibration/StageComparisonPanel.tsx` | Presentation Component | Stage comparison cards benchmarking Gold Standard adjudicated decisions against AI screening models across Stages 1 to 4. |
| `components/features/pre-calibration/PromptStagingQuestPanel.tsx` | UI Container | Cyberpunk Quest-Line / Neon Glass HUD container orchestrating the 5-quest progression across Card 1 (Consolidation) and Cards 2–5 (Stage Benchmarks). |
| `components/features/pre-calibration/PromptConsolidationCard.tsx` | Presentation Component | Card 1 component visualizing prompt availability ($N/4$), semantic alignment, inter-stage chainability, and actionable recommendations. |
| `components/features/pre-calibration/StageBenchmarkCard.tsx` | Presentation Component | Cards 2–5 component for isolated stage benchmark execution, historical run comparisons, delta improvement metrics (Accuracy, Recall, Precision, F1, Kappa, Holdout), PRISMA gate evaluations, and paper discrepancy inspection via `trace-normalizer`. |
| `components/features/modals/PromptOptimizationDiffModal.tsx` | Modal Component | Diagnostic and prompt optimization modal featuring the Human-in-the-Loop PDF request approval drawer, editable side-by-side diff viewer, and Copy-on-Write template updates. |
| `components/features/modals/LlmPayloadConfirmationModal.tsx` | Modal Component | Transparent Human-in-the-Loop LLM payload confirmation modal displaying exact hydrated prompts, system instructions, generation configs, dataset partitions, and token/cost estimations before execution. |
| `components/Sidebar.tsx` | View Component | Renders the collapsible primary navigation sidebar, theme toggle selectors, and global settings trigger. |
| `components/SettingsModal.tsx` | View Component | Modal interface for configuring global application settings, Rclone paths, PDFish server connection, LLM PDF limits, Tesseract OCR toggles, and manual DOI proxy prefixes. |
| `components/features/settings/RcloneSettingsTab.tsx` | View Component | Cloud destination configuration panel and remote test buttons. |
| `components/features/settings/ScraperSettingsTab.tsx` | View Component | Standalone PDFish server settings, responsible-use notice, manual DOI institutional proxy prefix, fuzzy/size verification thresholds, Tesseract OCR, and global LLM PDF size/page limits. |
| `components/InterRaterDashboard.tsx` | View Component | Comprehensive dashboard for adjudicating blinded inter-rater reviews, comparing QA scores, and evaluating data extractions. |
| `components/features/DashboardView.tsx` | View Component | Executive project overview view displaying summary statistics, local PDF acquisition charts, and recent project activity logs. |
| `components/features/DuplicateReviewModal.tsx`| View Component | Human-in-the-loop modal interface for side-by-side comparison, scoring analysis, and adjudication of candidate duplicate pairs. |
| `components/features/GlobalLLMSettingsView.tsx` | View Component | Unified 4-tab LLM dashboard aggregating Vault Settings, Prompt templates + schema editors, Operations controls (with dedicated Default Stage Prompts & Schema Mapper control panel featuring dynamic schema key path dropdowns), and Audit trails. |
| `components/features/GlobalModals.tsx` | View Component | Unified container component wrapping all application modals to prevent inline rendering clutter within the main page structure. |
| `components/features/IngestionHubView.tsx` | View Component | Primary view interface for importing new literature databases, configuring CSV source database origins, reviewing CSV structures, and launching column mapping workflows. |
| `components/features/IngestionPanel.tsx` | View Component | Interactive sub-panel handling file drag-and-drop, initial CSV parsing, and preview rendering during ingestion. |
| `components/features/LLMConfigView.tsx` | View Component | View interface for configuring project-scoped LLM budget spend limits. |
| `components/features/PaperDatabaseView.tsx` | View Component | Central database view for exploring, filtering (including calibration pool assignment), searching, and managing imported literature review paper records, featuring pool badges, bulk override, and pipeline stage operations. |
| `components/features/PipelineExecutionView.tsx`| View Component | Interface for launching, monitoring, and controlling automated PDF acquisition, OCR indexing, and cloud sync batch pipelines. |
| `components/features/PreCalibrationView.tsx` | View Component | View interface for managing pre-calibration workflows, tagging specific screening cohorts, cohort tag filtering, and analyzing screening consistency. |
| `components/features/InsightExportView.tsx` | View Component | View interface hosting granular accounting reports, scientific rigor comparisons, final dataset cohort lists, and FAIR-compliant cloud exporting options. |
| `components/features/insight-export/AccountingPanel.tsx` | UI Component | Renders comprehensive LLM financial accounting, pipeline breakdown cards, auxiliary calibration operation cards, and interactive audit call tables with sorting and task filtering. |
| `components/features/insight-export/FinalCohortPanel.tsx` | UI Component | Renders the final cohort papers table with deep metadata, QA, and extraction filters. |
| `components/features/insight-export/CohortPaperDetailsModal.tsx` | Modal Component | Comprehensive fullscreen paper inspection modal with split-screen view: local sourced PDF preview (in IDE) or cloud PDF sync (in viewer) on the left, and RQs with taxonomy mappings, extraction reasoning, verbatim quotes, QA appraisal scores, and raw JSON on the right. |
| `components/features/insight-export/ScientificRigorPanel.tsx` | UI Component | Renders the scientific rigor panel with PRISMA flowchart, pre-calibration metrics, stage comparisons, rolling batch validation, and 1-click LLM context JSON export. |
| `components/features/insight-export/PrismaFlowDiagram.tsx` | UI Component | Interactive PRISMA 2020 Flow Diagram with PNG, pure vector SVG, and camera-ready vector PDF download support. |
| `components/features/insight-export/CloudGoldMinePanel.tsx` | UI Component | Restructures and uploads SYNCED cohort PDFs to cloud storage with NotebookLM theme organization, QA threshold filtering, dynamic preview, missing remote warning banner, and live progress streaming. |
| `components/features/manual-screening/ManualScreeningStatsHeader.tsx` | UI Component | Top bar summary calculations showing active manual stages and result metrics with fullscreen controls. |
| `components/features/manual-screening/ManualScreeningList.tsx` | UI Component | Left-hand panel matching list with keyword/semantic search, complete Paper Database filter popover, and sorting drop-downs. |
| `components/features/manual-screening/ManualScreeningDetailView.tsx` | Presentation Component | Right-hand dashboard displaying metadata, top-level tabbed full-text PDF viewer with proof highlighting, single-paper cache matcher and PDFish lookup with streaming console widget, and manual stage decision editors (QA and variables extraction). |
| `components/features/manual-screening/ManualScreeningView.tsx` | View Component | Main manual screening dashboard container providing fullscreen swap modes. |
| `components/features/ProjectManager.tsx` | View Component | Management interface for creating new literature review projects, defining research questions, and updating project metadata. |
| `components/features/PromptLibraryView.tsx` | View Component | Comprehensive data table interface for versioning, organizing, searching, cloning, and inline previewing reusable system prompt templates, structured JSON extraction schemas, and 1-click stage default prompt assignments. |
| `components/features/modals/ViewEditPaperModal.tsx` | Modal Component| Standalone modal composing view and edit layouts for paper metadata, decisions, single-paper cache matcher & PDFish retrieval with streaming terminal console, and live PDF preview with proof highlighting. |
| `components/features/modals/paper-details/PaperMetadataView.tsx` | Presentation Component| Read-only details presentation tab inside the paper modal with status and decision displays. |
| `components/features/modals/paper-details/PaperMetadataEdit.tsx` | Presentation Component| Edit details form layout inside the paper modal with status and stage fields. |
| `components/features/modals/paper-details/ParentPaperSelector.tsx` | UI Component | Autocomplete search selector for tracking chained parent paper references. |
| `components/features/modals/paper-details/PdfPreview.tsx` | UI Component | Inline iframe preview panel for reading cached/downloaded paper PDFs. |
| `components/features/modals/paper-details/ScreeningSummaryPanel.tsx` | Presentation Component | Reusable read-only panel displaying AI/Manual stage, decision, rationale, QA, and extraction variables. |
| `components/features/modals/CreateProjectModal.tsx` | Modal Component| Standalone dark glassmorphic modal with real-time auto slug generation, structured protocol sections, and smart defaults for new project scopes. |
| `components/features/modals/ProjectSettingsModal.tsx`| Modal Component| Expanded (max-w-4xl) dark glassmorphic tabbed modal for editing project metadata, calibration rules, Rclone cloud sync, and budget safety. |
| `components/features/modals/settings/ProjectMetadataSettings.tsx` | Presentation Tab | Tabbed settings sub-component with dynamic multi-database systematic search query manager, copy query buttons, syntax fonts, and dynamic Jinja2 RQ variable description mapper with RQ dropdown, quick-select chips, and multiline fulltext editor. |
| `components/features/modals/settings/ProjectCalibrationSettings.tsx` | Presentation Tab | Tabbed settings sub-component with pool switcher tabs, chip badges, EC rules, reasoning templates, fatal-flaw QA rules, and schema-driven Miner JSON extraction key dropdowns with batch populate. |
| `components/features/modals/settings/ProjectSyncSettings.tsx` | Presentation Tab | Tabbed settings sub-component with cloud provider cards, diagnostics connection testing badges, and Rclone setup guide. |
| `components/features/modals/AdjudicationWorkspaceModal.tsx` | Modal Component| Standalone conflict resolution split-pane workspace with integrated PDF viewer, rich metadata, and fallback downloader. |
| `components/features/modals/DeletePaperConfirmModal.tsx` | Modal Component| Standalone modal dialog for confirming permanent deletion of a single paper record (`DELETE /api/papers/[id]`). |
| `components/features/modals/DeleteProjectConfirmModal.tsx`| Modal Component| Standalone modal dialog for confirming deletion of a literature review project configuration (`DELETE /api/projects/[id]`). |
| `components/features/modals/DeleteAllPapersConfirmModal.tsx`| Modal Component| Standalone security dialog verifying active project name before executing bulk wipe of all project papers. |
| `components/features/modals/ArchiveProjectModal.tsx` | Modal Component | Standalone modal for offboarding projects with destination selection (.slr file / Rclone cloud), PDF zip retention toggle, confirmation phrase, and zero-trace DB purge. |
| `components/features/modals/ImportProjectModal.tsx` | Modal Component | Standalone modal for restoring `.slr` project archives with drag-and-drop file inspection, schema preflight verification, and automatic collision resolution. |
| `components/features/modals/CsvReviewModal.tsx` | Modal Component | Standalone modal component for reviewing mapped CSV structures and duplicate exclusions prior to importing. |
| `components/features/modals/ExportCsvModal.tsx` | Modal Component | Standalone modal component for exporting selected or full project papers with Ingestion Hub compatibility presets and granular column selection. |
| `components/features/modals/PrismaConfigModal.tsx` | Modal Component | Standalone modal component for customizing the PRISMA diagram layout, colors, typography, box styles, and export scale. |
| `components/features/modals/MockupReviewModal.tsx` | Modal Component | Standalone modal component for multi-pool mockup review generation (CTRL+M) with real-time prompt & model essential configuration inspection (model type, temperature, thinking budget, token limits, execution mode, delay, strict schema, and prompt preview), reviewer identity configuration, slot occupancy warnings, interactive paper selection checkboxes, bulk selection toolbars, targeted rerun execution, live progress ticker, partial execution for failed reviews, stream log filters, and cached download controls. |
| `components/features/modals/RollingBatchMockupModal.tsx` | Modal Component | Standalone modal component for Rolling Batch Mockup Review Generation (Sequential QC) (CTRL+M) with active batch targeting, Stage 3 & 4 prompt configuration HUD (Scientist QA Scoring + Miner Data Extraction), slot occupancy alerts, paper selection checklists, targeted rerun execution, partial retries, full-text PDF enforcement, and `.slr` export controls. |
| `components/features/modals/LlmContextBuilderModal.tsx` | UI Component | Interactive modal allowing dynamic selection of extracted data keys, paper metadata fields, cohort scope, baked ground-truth statistics (Hare-Hamilton 100.00% quota balanced), and strict LLM directives to export LLM-friendly JSON payloads for Gemini 3.1 Pro visualization and narration. |
| `components/features/modals/ScientificRigorLlmModal.tsx` | Modal Component | Interactive modal for configuring and exporting comprehensive scientific rigor JSON datasets across 8 dimensions (AI technical specs, PRISMA flow, systematic search strategies, pre-calibration, prompt optimization, stage comparisons, rolling batch QC, and LLM narrative directives). |
| `components/features/modals/VisualizerModal.tsx` | Modal Facade / Orchestrator | High-level modal shell wrapping `VisualizerProvider`, `VisualizerHeader`, and `VisualizerStudio` with support for `allCohortPapers`, `projectId`, and autonomous DB hydration. |
| `components/features/modals/visualizer/components/VisualizerStudio.tsx` | UI Container / Studio Workbench | Unified Live Scientific Visualization Studio workbench integrating Center Stage live multi-panel canvas, aspect-ratio frame, and 5-tab inspector dock (`Data & Fields`, `Layout & Type`, `Fine-Tuning`, `Style & Reviewer`, `Export & Proof`). |
| `components/features/modals/visualizer/types.ts` | Type Definitions | Domain interfaces for ChartType, LayoutMode, SlotId, SubfigureLabelStyle, SlotConfig, GlobalStyleConfig, ThemePreset (58 academic presets), ThemePalette (with tokens: accent, secondary, surface, gridLine, heatScale, isDark), FontFamily, MetricMode, SunburstLevelConfig, VisualizerPresetPayload, VisualizerModalProps, and BreakdownRow. |
| `components/features/modals/visualizer/constants/` | Constants | Modular constants for 19 scientific chart definitions (`chartTypes.ts`), multi-block layout definitions (`layoutPresets.ts`), 58 prestigious academic and domain palettes (`themePalettes.ts`), typography configs (`fontFamilies.ts`), and defaults (`defaultConfigs.ts`). |
| `components/features/modals/visualizer/constants/layoutPresets.ts` | Constants | Publication layout presets metadata (Single, Dual Side-by-Side, Dual Stacked, 3-Block, Quad 2x2), slot definitions, and subfigure label formatters (`(a)`, `(b)`, `(A)`, `(B)`, `Fig. 1a`). |
| `components/features/modals/visualizer/utils/` | Pure Utilities | Pure mathematical, formatting, and export utilities: Hare-Hamilton 100.00% quota balancer (`quotaBalancer.ts`), multi-stop gradient shaders & academic color token resolvers (`colorUtils.ts`), multi-value & taxonomy extraction (`dataExtractor.ts`), and high-DPI multi-panel composite canvas & SVG rendering (`exportUtils.ts`). |
| `components/features/modals/visualizer/generators/` | Chart Strategy Generators | 7 specialized chart-family strategy modules with deep per-chart academic palette integration across all 19 chart types, direction-aware linear gradients, haloed markers, crisp slice borders, continuous heat scales, and master `buildChartOption()` dispatcher. |
| `public/fonts/` | Asset Directory | Bundled local offline TrueType and WOFF2 fonts for Computer Modern / Latin Modern Roman / CMU Serif typography for instant, zero-latency canvas rendering in LaTeX and Elsevier journal figures. |
| `components/features/modals/visualizer/hooks/` | Custom Hooks | State management sub-hooks: `useVisualizerLayout`, `useVisualizerConfig`, `useVisualizerData`, `useVisualizerStyle`, `useVisualizerCamera`, `useVisualizerWorkspace`, `useVisualizerPresets`, and `useChartCanvas`. |
| `components/features/modals/visualizer/hooks/useVisualizerLayout.ts` | Custom Hook | Manages active layout mode, active slot focus, and slot list clamping. |
| `components/features/modals/visualizer/hooks/useVisualizerWorkspace.ts` | Custom Hook | Manages fullscreen window sizing, live preview split mode, Zen theater mode, canvas backdrops, subfigure inspection, cohort scope selection (`full` vs `filtered`), and keyboard ergonomics. |
| `components/features/modals/visualizer/context/` | React Context | `VisualizerContext` and `VisualizerProvider` unifying all state hooks, direct SQLite DB hydration (`/api/insight/final-cohort`), `SYNC_PAPERS` multi-tab sync, and chart option generation to eliminate prop drilling. |
| `components/features/modals/visualizer/components/` | Step & Sub-Components | Focused step components (`Step1ChartSelector`, `Step2DataMapping`, `UniversalFineTunePanel`, `Step4PreviewStage`, `VisualizerHeader`) and subcomponents (`LayoutTemplateSelector`, `SlotSwitcherBar`, `LiveSplitPreview`, `CustomGroupingManager`, `BreakdownTablePanel`, `SunburstLevelConfigPanel`, `HorizontalBarConfigPanel`, `CameraControlsOverlay`, `ExportPanel`). |
| `components/features/modals/visualizer/components/subcomponents/LayoutTemplateSelector.tsx` | Subcomponent | Visual layout preset selector with interactive wireframe cards for 1x1, 1x2, 2x1, 3-block, and 2x2 grid compositions. |
| `components/features/modals/visualizer/components/subcomponents/SlotSwitcherBar.tsx` | Subcomponent | Horizontal segmented slot tabs allowing instant focus switching between Subfigure (a), (b), (c), and (d). |
| `components/features/modals/visualizer/components/subcomponents/LiveSplitPreview.tsx` | Subcomponent | Real-time multi-panel composite preview stage with instant camera zoom/pan controls and SVG export triggers. |
| `components/features/modals/visualizer/components/subcomponents/CustomGroupingManager.tsx` | Subcomponent | Modal editor for custom taxonomy grouping, automated colon-delimited (':') macro-category prefix parsing, and sub-item aggregation with Hare-Hamilton quota preservation. |
| `components/features/modals/visualizer/components/subcomponents/BreakdownTablePanel.tsx` | Subcomponent | Interactive data breakdown table showing raw paper counts, percentage contributions, and active grouping mappings. |
| `components/features/modals/visualizer/components/subcomponents/SunburstLevelConfigPanel.tsx` | Subcomponent | Comprehensive fine-tuning panel for Sunburst and Hierarchical Ring charts featuring layout presets, color shading modes, auto-contrast text legibility, per-level typography, slice radius, borders, min angle thresholds, automatic overlap suppression, and dedicated chart legend placement controls. |
| `components/features/modals/visualizer/components/subcomponents/HorizontalBarScatterConfigPanel.tsx` | Subcomponent | 8-card dedicated publication fine-tuning suite for Dual-Axis Horizontal Bar & Scatter Overlay charts with unified series aesthetics, scatter markers, category sorting/overrides, categorical Y-axis layout & typography (width, word wrap on slashes, margin, anti-collision title gap), dual X-axes calibration, canvas grid collision clearance, and chart legend placement. |
| `components/features/modals/visualizer/components/subcomponents/ClusteredBarConfigPanel.tsx` | Subcomponent | Dedicated fine-tuning panel for Clustered / Comparative Bar Charts with controls for bar orientation, clustering gap, inner gap, value label typography, data labels toggle, and legend placement controls (`top`, `bottom`, `left`, `right`). |
| `components/features/modals/visualizer/components/subcomponents/StackedBarConfigPanel.tsx` | Subcomponent | Dedicated fine-tuning panel for Stacked Bar Charts providing layout switcher, 100% normalization, reversed stacking, segment sorting, segment data labels, total summit labels, per-series colors, target benchmark lines, and chart legend placement controls. |
| `components/features/modals/visualizer/components/subcomponents/UniversalFineTunePanel.tsx` | Subcomponent | Streamlined customization hub unifying a 58-preset Academic Color Palette selector with the active chart's dedicated configuration panel, suppressing redundant cartesian axis, legend, and margin duplicates for encapsulated chart types like Horizontal Bar Scatter. |
| `components/features/modals/visualizer/generators/categoricalBarGenerators.ts` | Chart Strategy Generator | Generates publication-grade ECharts options for Vertical Bar, Horizontal Bar, Stacked Bar, and Dual-Axis Horizontal Bar & Scatter charts with Hare-Hamilton 100.00% quota balancing, dynamic anti-collision clearance, percentage-to-pixel grid scaling, and synchronized decimal rounding. |
| `components/features/modals/visualizer/components/subcomponents/SankeyConfigPanel.tsx` | Subcomponent | Comprehensive fine-tuning panel for Sankey Flow Diagrams featuring layout presets, orientation, node geometry, link ribbons & curvature, padding clearance, typography, formatting, and per-level depth controls. |
| `components/features/modals/visualizer/components/subcomponents/ChartConfigPanels.tsx` | Subcomponents | Centralized collection and exports of self-contained fine-tuning parameter inspector panels across all scientific chart types (including `VerticalBarConfigPanel`, `PieDonutConfigPanel`, `LineConfigPanel`, `HeatmapConfigPanel`, `FunnelConfigPanel`, `TreemapConfigPanel`, `BoxplotConfigPanel`, `ScatterConfigPanel`, `BubbleConfigPanel`, `RadarConfigPanel`, `GraphConfigPanel`, `GaugeConfigPanel`, and `CalendarConfigPanel`). |
| `components/features/modals/visualizer/generators/clusteredBarGenerators.ts` | Chart Strategy Generator | Generates publication-grade ECharts options for Clustered / Comparative Bar Charts with per-series color bindings, dynamic label contrast, and custom text color resolution. |
| `components/features/modals/visualizer/components/subcomponents/FieldAutocomplete.tsx` | Subcomponent | Searchable glassmorphic autocomplete combobox with keyboard navigation, grouped optgroups, live prevalence badges ($n/N$), RQ badges, and zero-hit integrity warning alerts. |
| `components/features/modals/visualizer/generators/axisConfigHelper.ts` | Chart Strategy Helper | Centralized scientific ECharts axis configuration builder providing standardized title typography, dynamic anti-collision title gaps, tick density, word-wrapping with slash delimiter preservation, number formatting, baseline borders, and gridlines across all Cartesian charts. |
| `components/features/modals/visualizer/components/subcomponents/ScientificAxisConfigPanel.tsx` | Subcomponent | 4-tab publication-grade scientific axis customization panel (`Titles`, `Ticks & Angles`, `Units & Formats`, `Grid & Ticks`) providing granular controls for X/Y labels, font weights, rotation presets, and density intervals. |
| `components/features/modals/visualizer/components/subcomponents/CrossTabMatrixPanel.tsx` | Subcomponent | Interactive 2D Cross-Tabulation Matrix and Flattened Long Table component with instant TSV clipboard copy, CSV export, and modal expansion triggers. |
| `components/features/modals/visualizer/components/subcomponents/CrossTabMatrixModal.tsx` | Subcomponent Modal | Fullscreen-capable expanded modal dialog for viewing, analyzing, copying, and exporting large cross-tabulation matrices and long tables. |
| `components/features/modals/visualizer/components/subcomponents/RadarDataMappingPanel.tsx` | Subcomponent | Dedicated interactive multi-variable mapping panel for Radar charts supporting the Boundary Reporting Paradox ($n=N$), empirical prevalence badges, axis renaming, and target benchmark configuration. |
| `components/features/modals/visualizer/components/subcomponents/CameraControlsOverlay.tsx` | Subcomponent | Floating viewport controls for canvas zoom in/out, pan reset, theater mode toggle, and snapshot capture. |
| `components/features/modals/visualizer/components/subcomponents/ExportPanel.tsx` | Subcomponent | Multi-format export dialog supporting SVG, High-DPI PNG (1x, 2x, 4x, 8x), and journal publication presets (Nature, IEEE, Elsevier, ACM). |
| `components/features/modals/visualizer/components/subcomponents/CollapsibleToolbox.tsx` | Subcomponent | Professional collapsible toolbox container inspired by Adobe Premiere Pro's Effect Controls / Lumetri panels, featuring disclosure chevron toggles, themed category icons, active summary chips, toggle switches, and parameter reset triggers. |
| `components/features/modals/visualizer/components/subcomponents/ChartLibraryModal.tsx` | Subcomponent Modal | Centralized FAIR-compliant Chart Library modal interfacing with SQLite `saved_charts` table for project-scoped chart persistence, studio hydration, duplicate, delete, and legacy JSON preset migration. |
| `components/features/modals/visualizer/components/steps/Step1ChartSelector.tsx` | Step Component | Step 1 gallery of 17 publication-grade chart templates grouped by scientific analytical family with interactive hover cards and thumbnail previews. |
| `components/features/modals/visualizer/components/steps/Step2DataMapping.tsx` | Step Component | Step 2 variable mapping panel binding extracted data keys, paper metadata fields, and custom grouping categories to chart visual channels. |
| `components/features/modals/visualizer/components/steps/Step4PreviewStage.tsx` | Step Component | Step 4 final rendering stage with multi-panel layout assembler, subfigure labelling, high-DPI rasterization, and vector SVG exports. |
| `components/features/modals/visualizer/components/steps/VisualizerHeader.tsx` | Step Component | Top navigation header with step progression breadcrumbs, layout preset switcher, active slot indicator, preset save/load, and close controls. |
| `components/features/insight-export/CohortPaperDetailsModal.tsx` | Modal Component | Comprehensive fullscreen paper inspection modal featuring split-screen local PDF iframe viewer (in IDE) or synced cloud PDF button (in viewer) alongside RQ extraction taxonomy mappings, verbatim evidence quotes, QA appraisal breakdown, and raw JSON payload. |
| `components/features/insight-export/FinalCohortPanel.tsx` | View Component | Authoritative final cohort table view providing multi-column search, dynamic column resizing, stage-dominant extraction parsing, and launch triggers for the Fullscreen Inspection Modal, Visualizer Studio, and LLM Context Builder. |
| `components/features/modals/ExportDatasetModal.tsx` | Modal Component | Standalone modal component for exporting screening datasets in CSV, JSON, and RIS formats with customizable field inclusion. |
| `components/features/modals/BulkReviewerActionModal.tsx` | Modal Component | Standalone modal component for bulk reviewer assignment, decision reset, and reviewer data migration across calibration pools. |
| `components/features/modals/ResetCalibrationModal.tsx` | Modal Component | Standalone modal component for safely resetting calibration pool assignments and reviewer decision records with project confirmation guards. |
| `components/features/modals/UmbrellanizerModal.tsx` | Modal Component | Standalone modal component for configuring and executing hierarchical taxonomy induction and semantic clustering across literature corpora. |
| `components/features/modals/TaxonomyDiffModal.tsx` | Modal Component | Standalone modal component for reviewing and accepting proposed modifications to induced research question taxonomies. |
| `components/features/modals/RollingBatchModal.tsx` | Modal Component | Standalone modal component for managing multi-batch rolling consensus reviews with inter-batch agreement auditing. |
| `components/features/modals/ProjectArchiveModal.tsx` | Modal Component | Standalone modal component for managing project archiving, offboarding, and restoring `.slr` portable review packages. |
| `components/features/modals/BatchImportModal.tsx` | Modal Component | Standalone modal component for importing batch literature search results from multiple academic database exports. |
| `components/features/modals/ExtractionSchemaModal.tsx` | Modal Component | Standalone modal component for editing and validating structured JSON extraction schemas with real-time JSONSchema linting. |
| `components/features/modals/PromptTemplateModal.tsx` | Modal Component | Standalone modal component for creating and editing system prompt templates with live Jinja2/bracket variable highlighting. |
| `components/features/modals/StageDefaultPromptsModal.tsx` | Modal Component | Standalone modal component for assigning default prompt templates and extraction schemas across all 4 screening stages. |
| `components/features/modals/AuditLogModal.tsx` | Modal Component | Standalone modal component for searching, filtering, and exporting LLM interaction audit logs and API spend metrics. |
| `components/features/modals/VaultModal.tsx` | Modal Component | Standalone modal component for managing encrypted API keys and master password unlock states in the SQLite credential vault. |
| `components/features/modals/SemanticSearchModal.tsx` | Modal Component | Standalone modal component for executing vector similarity searches and semantic near-miss discovery across paper corpora. |
| `components/features/modals/CitationGraphModal.tsx` | Modal Component | Standalone modal component for visualizing backward and forward citation networks and co-citation clusters. |
| `components/features/modals/AuthorNetworkModal.tsx` | Modal Component | Standalone modal component for exploring co-authorship networks, institutional affiliations, and author productivity metrics. |
| `components/features/modals/KeywordCloudModal.tsx` | Modal Component | Standalone modal component for generating frequency-weighted keyword clouds and temporal keyword trend visualizations. |
| `components/features/modals/ProtocolSummaryModal.tsx` | Modal Component | Standalone modal component for generating formatted PRISMA-P systematic literature review protocol summary documents. |
| `components/features/modals/DataDictionaryModal.tsx` | Modal Component | Standalone modal component for viewing and exporting data dictionaries for all extracted variables and quality assessment criteria. |
| `components/features/modals/ConflictResolutionModal.tsx` | Modal Component | Standalone modal component for side-by-side adjudication of inter-rater screening conflicts and consensus decision recording. |
| `components/features/modals/ExportPrismaModal.tsx` | Modal Component | Standalone modal component for exporting high-resolution PRISMA 2020 flow diagrams in SVG, PNG, PDF, and interactive HTML formats. |
| `components/features/modals/CostEstimationModal.tsx` | Modal Component | Standalone modal component for pre-calculating estimated LLM API costs across model providers based on paper counts and token sizes. |
| `components/features/modals/HelpDocumentationModal.tsx` | Modal Component | Standalone modal component rendering searchable in-app documentation, user guides, and keyboard shortcut cheat sheets. |
| `components/features/modals/KeyboardShortcutsModal.tsx` | Modal Component | Standalone modal displaying a categorized quick reference guide for all global and view-specific keyboard shortcuts. |
| `components/features/modals/AboutModal.tsx` | Modal Component | Standalone modal displaying application version metadata, build timestamps, license details, and developer credits. |
| `components/features/modals/DebugConsoleModal.tsx` | Modal Component | Standalone modal rendering real-time application logs, Python subprocess stdout/stderr streams, and database query profilers. |
| `api/mockup/generate/route.ts` | REST Endpoint | Handles GET (status/cache download with failure metrics), POST (SSE live streaming mockup evaluation execution and partial retry for failed papers only), and DELETE (cache invalidation) for PRISMA-isolated blinded .slr mockup reviews. |
| `components/features/modals/VectorBuildModal.tsx` | Modal Component | Standalone progress and console log dialog for building and updating vector indices. |
| `components/features/modals/FullscreenAssignModal.tsx` | Modal Component| Standalone fullscreen modal composing pool stats header, paper list, and selection assign details view. |
| `components/features/modals/fullscreen-assign/PoolStatsHeader.tsx` | UI Component | Header statistics and tag breakdown popovers for Pools A, B, and C. |
| `components/features/modals/fullscreen-assign/PaperSelectionList.tsx` | UI Component | Left-hand paper search, pool filtering, and page checklist container. |
| `components/features/post-validation/PostValidationView.tsx` | View Component | Switcher panel hosting the Umbrellanizer and Rolling Batch engines. |
| `components/features/post-validation/UmbrellanizerView.tsx` | View Component | Main taxonomy normalization view, rendering paper tables and triggering wizards. |
| `components/features/post-validation/QuickOverviewModal.tsx` | UI Component | Modal displaying deduplicated category distributions (Taxonomy Trends Quick Overview) with NOT_STATED support, JSON download, and Print PDF report button. |
| `components/features/post-validation/ExportMappingsModal.tsx` | Modal Component | Standalone modal dialog for exporting Umbrellanizer taxonomy mappings and justifications in CSV/JSON formats with variable scoping. |
| `components/features/post-validation/TaxonomyTrendsPrintDocument.tsx` | UI Component | Dedicated standalone A4 printable document template component for Taxonomy Trends PDF generation with high-contrast progress bars and page-break protection. |

| `components/features/post-validation/UmbrellanizerWizard.tsx` | UI Component | Stepper modal orchestrating prompt variables loading, token dedup lists, LLM runs and mapping results. |
| `components/features/post-validation/TokenOccurrenceTable.tsx` | UI Component | Multi-value list counting unique token occurrences and listing source papers. |
| `components/features/post-validation/RollingBatchView.tsx` | View Component | Core post-validation panel rendering initialization controls, reviewer slots, and discrepancy tables. |
| `components/features/post-validation/BatchStatisticsCards.tsx` | UI Component | Renders Stage 3 and Stage 4 sequential validation metrics and exit statuses. |
| `components/features/post-validation/RollingBatchAdjudicationModal.tsx` | UI Component | Fullscreen workspace modal for resolving conflicts on rolling batch papers. |
| `components/features/post-validation/BatchImportSlot.tsx` | UI Component | Upload card for mapping and parsing completed .slr review files per slot. |

---

### Next.js Application Core (`src/app/`)
| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `app/globals.css` | Styling | Defines global CSS rules, Tailwind CSS utility layers, custom font styles, and design system color palette variables. |
| `app/layout.tsx` | Application Layout | Root Next.js layout structure wrapping all pages with standard HTML head elements, font definitions, and global structure. |
| `app/page.tsx` | Application Root | Main Single Page Application (SPA) entrypoint orchestrating active view tabs, sidebar context, and consolidated hook propagation. |

---

### Next.js Backend API Routes (`src/app/api/`)
| File Path | Architectural Layer | Function & Purpose |
| :--- | :--- | :--- |
| `api/adjudicate/route.ts` | REST Endpoint | Handles POST requests to commit calibration adjudication decisions, resolving inter-rater conflicts in `slr.db`. |
| `api/adjudicate/ledger/route.ts` | REST Endpoint | Handles GET requests to retrieve the immutable audit log of all calibration adjudication commits for a project. |
| `api/adjudicate/stats/route.ts` | REST Endpoint | Handles GET requests to calculate inter-rater agreement statistics, Cohen's Kappa, and calibration progress metrics. |
| `api/calibration/assign/route.ts` | REST Endpoint | Calibration pool assignment POST endpoint (handles cloning paper row to/from calibration_papers table). |
| `api/calibration/stage-audit/route.ts` | REST Endpoint | Pre-calibration consolidation audit endpoint testing 4-stage prompt suite against project scope and inter-stage continuity. |
| `api/calibration/benchmark/route.ts` | REST Endpoint | Pre-calibration sandbox benchmark execution endpoint evaluating prompts against adjudicated Pool A/B/C datasets. |
| `api/calibration/prompt-optimize/route.ts` | REST Endpoint | Multi-turn prompt optimization engine supporting failure diagnosis, HITL PDF approvals, and Copy-on-Write template updates. |
| `api/calibration/payload-preview/route.ts` | REST Endpoint | Dry-run prompt payload preview endpoint computing exact hydrated prompts, system rules, model configs, and estimated token/cost metrics. |
| `api/charts/route.ts` | REST Endpoint | Project-isolated REST endpoint for FAIR-compliant centralized database chart storage, supporting GET (list project charts), POST (create/update chart configurations with validation), and DELETE (scoped chart removal). |
| `api/config/route.ts` | REST Endpoint | Handles GET and PUT requests to retrieve and update key-value configuration settings in the SQLite `configs` table. |
| `api/config/backup/route.ts` | REST Endpoint | Handles POST requests to trigger manual database auto-backup to cloud storage remotes using Rclone. |
| `api/config/env/route.ts` | REST Endpoint | Handles GET requests to verify system environment variables and confirm the existence of required external executables (`rclone`, `tesseract`). |
| `api/config/test/route.ts` | REST Endpoint | Handles POST requests to test Rclone cloud storage connectivity (Google Drive / OneDrive) by listing remote root directories. |
| `api/duplicates/route.ts` | REST Endpoint | Handles GET requests to retrieve pending candidate duplicate paper pairs for the active project from `duplicate_pairs`. |
| `api/duplicates/ai-screen/route.ts` | REST Endpoint | Handles POST requests to run automated LLM screening on a duplicate pair, providing technical breakdown differences, verdict, and lineage recommendations. |
| `api/duplicates/resolve/route.ts`| REST Endpoint | Handles POST requests to adjudicate duplicate pairs (`KEEP_BOTH`, `CONFIRMED_DUPLICATE`), executing atomic merge transactions. |
| `api/duplicates/scan/route.ts` | REST Endpoint | Handles POST/GET requests to spawn the Python duplicate detection background process and stream live EventSource progress updates. |
| `api/export/route.ts` | REST Endpoint | Handles POST requests to export filtered paper databases and screening results to downloadable CSV files or Google Sheets. |
| `api/export/fair-data/route.ts` | REST Endpoint | Handles GET requests to generate complete database table JSON dumps for FAIR compliance. |
| `api/export/inter-rater/route.ts`| REST Endpoint | Handles POST requests to generate standalone blinded review export packages (`.slr` schema) for use in the offline `inter-rater` SPA. |
| `api/export/slr-viewer/route.ts` | REST Endpoint | Handles GET requests to generate pre-computed SLR Viewer snapshot dataset files (`.slr-viewer` format). |
| `api/export/csv-tabular/route.ts` | REST Endpoint | Handles GET requests to export the Final Cohort table in FAIR-compliant CSV format with all quality scores, evidence, and extracted variables. |
| `api/export/cloud-gold-mine/route.ts` | REST Endpoint | Handles GET (stream/status), POST (export execution with staging, QA score descending sorting, project rclone remote validation, system rclone executable/config settings, and rclone sync), and DELETE (cancel) for Cloud Gold Mine exports. |
| `api/export/cloud-gold-mine/keys/route.ts` | REST Endpoint | Handles GET requests to dynamically fetch available export grouping keys from both umbrellanizer_results and paper extracted data JSON payloads. |
| `api/export/cloud-gold-mine/preview/route.ts` | REST Endpoint | Handles GET requests to generate real-time dynamic directory structure tree previews with QA score descending sorting, missingRemoteConfig check, and category preview. |
| `api/import/route.ts` | REST Endpoint | Handles POST requests for CSV uploads, executing data parsing, duplicate DOI checks, and batch insertion into `papers`. |
| `api/import/inter-rater/route.ts`| REST Endpoint | Handles POST requests to ingest completed `.slr` review packages from external raters, inserting records into `reviewer_decisions`. |
| `api/insight/accounting/route.ts` | REST Endpoint | Calculates API usage and token cost metrics breakdown per task type for the active project. |
| `api/insight/final-cohort/route.ts` | REST Endpoint | Retrieves resolved final cohort papers matching inclusion criteria for the active project. |
| `api/insight/prisma/route.ts` | REST Endpoint | Calculates and aggregates study counts for the 20 boxes of the PRISMA 2020 flowchart. |
| `api/insight/scientific-rigor/route.ts` | REST Endpoint | Aggregates and exports comprehensive scientific rigor JSON datasets (PRISMA, systematic search strategies, pre-calibration, prompt optimization, gold standard comparisons, and rolling batch validation) for LLM narrative context. |
| `api/events/route.ts` | REST Endpoint | Handles GET requests to stream system-wide server-sent events (SSE) for pipeline notifications. |
| `api/llm/audit/route.ts` | REST Endpoint | Handles GET requests to retrieve project-isolated LLM audit log entries, structured JSON outputs, and token costs. |
| `api/llm/batch/route.ts` | REST Endpoint | Handles POST requests to launch bulk LLM screening and data extraction batches across project paper pools. |
| `api/llm/batch/status/route.ts` | REST Endpoint | Handles GET requests to stream real-time Server-Sent Events (SSE) detailing progress and token usage of active LLM batches. |
| `api/llm/count/route.ts` | REST Endpoint | Handles POST requests to calculate candidate paper counts eligible for LLM screening batches based on stage dominance rules. |
| `api/llm/jobs/route.ts` | REST Endpoint | Handles GET requests to retrieve the execution history and detailed status logs of background LLM screening jobs. |
| `api/llm/jobs/active/route.ts` | REST Endpoint | Handles GET requests to check for any currently active or running LLM screening operations to prevent concurrent collisions. |
| `api/llm/pricing/route.ts` | REST Endpoint | Handles GET requests to supply token cost rates and calculate financial budget estimations for LLM screening jobs. |
| `api/llm/pricing/refresh/route.ts` | REST Endpoint | Handles POST requests to refresh and synchronize official Google Gemini model pricing rates. |
| `api/llm/prompts/route.ts` | REST Endpoint | Handles GET, POST, PUT, DELETE requests for managing reusable system prompt templates and JSON extraction schemas. |
| `api/llm/screen/route.ts` | REST Endpoint | Handles POST requests to initiate a single-paper LLM screening or data extraction execution. |
| `api/llm/screen/logs/route.ts` | REST Endpoint | Handles GET requests to retrieve raw prompt payloads, LLM completions, and execution logs for a specific screening job. |
| `api/pipeline-lock/route.ts` | REST Endpoint | Handles GET and POST requests to acquire, inspect, or release project pipeline execution locks. |
| `api/vault/route.ts` | REST Endpoint | Handles GET and POST requests for encrypted API key vault management and credential storage. |
| `api/vault/login/route.ts` | REST Endpoint | Handles POST requests to authenticate the session master password for decrypting vault credentials. |
| `api/vault/logout/route.ts` | REST Endpoint | Handles POST requests to clear decrypted credentials and lock the session vault. |
| `api/vault/status/route.ts` | REST Endpoint | Handles GET requests to check whether the vault is locked, initialized, or decrypted. |
| `api/papers/route.ts` | REST Endpoint | Handles GET requests for querying, filtering, sorting, and server-side paginating paper records from `slr.db`. |
| `api/papers/manual-screening/route.ts` | REST Endpoint | Handles GET requests to filter (with full Paper Database filter parity), sort, search, and paginate manual screening papers workspace list. |
| `api/papers/[id]/route.ts` | REST Endpoint | Handles GET, PUT, DELETE requests for retrieving, updating, or permanently deleting a single paper record by its `Paper_ID`. |
| `api/papers/[id]/screening/route.ts` | REST Endpoint | Handles GET requests to retrieve verified, non-duplicate PRISMA LLM screening stage records for a specific paper. |
| `api/papers/purge-check/route.ts` | REST Endpoint | Handles POST requests to match current project database papers against an incoming CSV list and return candidate papers for deletion. |
| `api/papers/purge/route.ts` | REST Endpoint | Handles POST requests to execute bulk deletion of selected papers, their corresponding duplicate papers, and project-scoped PDF files. |
| `api/pdf/batch/route.ts` | REST Endpoint | Handles POST/GET requests to spawn the unified sequential PDF batch pipeline (Scan, Verify, Sync) and stream live NDJSON logs. |
| `api/pdf/batch/cancel/route.ts` | REST Endpoint | Handles POST requests to terminate active PDF batch child process trees (`taskkill` / `SIGKILL`) and set cancellation flags. |
| `api/pdf/delete/route.ts` | REST Endpoint | Handles DELETE requests to physically delete PDF files from all cache/repo locations and reset paper local PDF status. |
| `api/pdf/scan/route.ts` | REST Endpoint | Handles POST requests to execute a smart cache match scan (`match_cache.py`) for a single paper against local repositories. |
| `api/pdf/serve/route.ts` | REST Endpoint | Securely reads and streams local binary PDFs to the iframe previewer with on-demand self-healing PDF recovery. |
| `api/pdf/single/route.ts` | REST Endpoint | Handles POST requests to execute a single-paper PDF acquisition workflow (`match_cache` + standalone PDFish lookup/import). |
| `api/projects/route.ts` | REST Endpoint | Handles GET and POST requests to list all active literature review projects or create new project database records. |
| `api/projects/[id]/route.ts` | REST Endpoint | Handles GET, PUT, DELETE requests to retrieve, update, or permanently wipe a specific project configuration and its associated data. |
| `api/projects/activate/route.ts` | REST Endpoint | Handles POST requests to update the `ACTIVE_PROJECT_ID` value in the SQLite `configs` table, switching the active workspace context. |
| `api/projects/archive/route.ts` | REST Endpoint | Handles GET (download `.slr` JSON archive or `.zip` repository PDFs) and POST (cloud sync via Rclone, zero-trace 15-table database purge, and SQLite VACUUM optimization). |
| `api/projects/import/route.ts` | REST Endpoint | Handles POST requests to reimport `.slr` project archives with dynamic schema adaptation, collision resolution, and atomic transaction rollback. |
| `api/vectors/search/route.ts` | REST Endpoint | Handles POST requests to run semantic searches on paper/PDF cache vector indexes. |
| `api/vectors/status/route.ts` | REST Endpoint | Handles GET requests to check vector database index status parameters and count fields. |
| `api/vectors/build/route.ts` | REST Endpoint | Handles POST requests to spawn the incremental vector index build subprocess and stream progress. |
| `api/vectors/traps/route.ts` | REST Endpoint | Handles POST requests to trigger the semantic near-miss traps finder. |
| `api/umbrellanizer/route.ts` | REST Endpoint | Handles GET (querying results), POST (launching taxonomy induction jobs), and DELETE (dropping taxonomy mappings on specific keys with project isolation). |
| `api/umbrellanizer/papers/route.ts` | REST Endpoint | Handles GET requests to retrieve Miner-passed papers with stage-aware resolved data. |
| `api/umbrellanizer/export/route.ts` | REST Endpoint | Handles GET requests to export raw-to-umbrella category mappings and justifications in CSV or JSON format with multi-project isolation and occurrence metrics. |

| `api/rolling-batch/initialize/route.ts` | REST Endpoint | Handles POST requests to initialize a new rolling validation batch and snapshot papers. |
| `api/rolling-batch/status/route.ts` | REST Endpoint | Handles GET requests to retrieve active batch state, reviewed count, and timeline history. |
| `api/rolling-batch/export/route.ts` | REST Endpoint | Handles GET requests to export active batch papers as a blinded .slr template. |
| `api/rolling-batch/import/route.ts` | REST Endpoint | Handles POST requests to ingest completed reviewer .slr batch files. |
| `api/rolling-batch/adjudicate/route.ts` | REST Endpoint | Handles POST requests to commit consensus resolutions on batch discrepancies. |
| `api/rolling-batch/decisions/route.ts` | REST Endpoint | Handles GET requests to fetch paper details, reviewer inputs, and audit ledger for a batch. |
| `api/rolling-batch/stats/route.ts` | REST Endpoint | Handles GET requests to compute cumulative quality control metrics (Kappa, CI lower bounds, Critical Miss, Semantic Agreement). |
| `api/rolling-batch/mockup/route.ts` | REST Endpoint | Handles GET (status/cache download with failure metrics), POST (SSE live streaming mockup review evaluation and partial retry for failed papers only), and DELETE (cache invalidation) for Rolling Batch Sequential QC. |
| `api/mockup/generate/route.ts` | REST Endpoint | Handles GET (status/cache download), POST (SSE live streaming mockup evaluation execution), and DELETE (cache invalidation) for PRISMA-isolated blinded .slr mockup reviews. |
| `api/network-info/route.ts` | REST Endpoint | Handles GET (inspecting active host/port, LAN IPv4 addresses, access URLs) and POST (saving network configuration to `slr-magic.config.json`). |
| `lib/network-config.ts` | Library / Service | Universal TypeScript network configuration loader and local IPv4 network interface discovery engine. |
| `components/features/settings/NetworkSettingsTab.tsx` | View Component | Dedicated network and port configuration interface in SettingsModal featuring all-interfaces toggle (`0.0.0.0`), LAN URLs copy cards, port grid, and firewall tips. |
| `scripts/dev.mjs` | Launcher Script | Node.js development server launcher that resolves host/port from file-based configuration and starts Next.js dev server with Webpack as stable default (opt-in Turbopack via `--turbo`) and formatted LAN URLs. |
| `scripts/start.mjs` | Launcher Script | Node.js production server launcher that resolves host/port from file-based configuration and starts `next start`. |
| `scripts/test-network-config.mjs` | Test Script | Automated test suite verifying file-based configuration discovery, JSON parsing, `.env` fallback, and IPv4 interface detection. |
| `lib/services/cohort-data-source.ts` | Backend / Domain Service | Centralized authoritative source of truth for cohort variable discovery, universal prefix-agnostic data resolution across metadata/QA/taxonomy, and strict scientific data integrity validation with zero-hit typo suggestion engine. |
| `components/features/modals/visualizer/components/subcomponents/FieldAutocomplete.tsx` | UI Subcomponent | High-performance searchable autocomplete combobox component featuring real-time fuzzy keyword filtering, categorized domain optgroups, pre-selection cohort prevalence badges ($n/N$), and zero-hit integrity alerts. |
| `components/features/modals/visualizer/generators/trendLineGenerators.ts` | Chart Strategy Generator | Implements dual-paradigm Line Chart generation supporting empirical literature synthesis trends and theoretical Epistemic Simulation & Trajectory models with exponential drift baselines, discrete recursive estimators with subtle linear alpha gradients (≤0.08) to eliminate print overlap, physical radio transmission event peak markers (▲), and benchmark mark lines. |
| `components/features/modals/visualizer/constants/fontFamilies.ts` | Typography Constants | Publication-grade font family definitions and CSS font-stack resolver supporting Elsevier journals, LaTeX Computer Modern, Times New Roman, Helvetica, Calibri, Georgia, Garamond, Roboto, and standard academic typefaces. |
| `components/features/modals/visualizer/generators/correlationGenerators.ts` | Chart Strategy Generator | Implements 2D Categorical Cross-Tabulation Matrix Bubble Chart and continuous 3D scatter chart generators with dynamic safe collision margins and multi-series category legend chips. |
| `components/features/modals/visualizer/components/subcomponents/CustomGroupingModal.tsx` | Modal Component | Standalone encapsulated modal dialog for the Universal Custom Grouping Layer Manager with preset management, stats-assisted tail grouping, and keyboard ergonomics. |
| `components/features/modals/visualizer/components/subcomponents/UniversalFineTunePanel.tsx` | UI Container | Streamlined visualizer customization panel mounting UniversalPaletteFontPanel as Card 1 (Academic Palette & Global Typography) and routing to dedicated per-chart fine-tuning panels, Cartesian axes, universal legends, and canvas margins. |
| `components/features/modals/visualizer/components/subcomponents/UniversalPaletteFontPanel.tsx` | UI Subcomponent | Standalone Universal Palette & Global Typography panel organized into two sub-tabs (Palette & Typography, Figure Title & Caption), standardizing 10 academic font family stacks, base proportional sizing, 36 publication-grade theme palettes, and main figure title/caption typography. |
| `components/features/modals/visualizer/components/subcomponents/UniversalLayoutMarginPanel.tsx` | UI Subcomponent | Universal Layout Margins and Coordinate Clearance panel controlling top/bottom/left/right chart margins, smart auto-fit, container padding, print-safe boundary guides, composite subfigure gutter and borders, and aspect ratios. |
| `components/features/modals/visualizer/components/subcomponents/UniversalDataLabelPanel.tsx` | UI Subcomponent | Universal Data Label and Metric Formatter panel controlling master label toggle, multi-line format templates, auto-adaptive/outside placement, distance offset, word wrap & collision truncation, max label width, auto-contrast color modes, and threshold filters. |
| `components/features/modals/visualizer/components/subcomponents/UniversalLegendConfigPanel.tsx` | Presentation Component | Universal legend configurator organized into 4 cohesive sub-tabs (Placement, Typography, Frame & Spacing, and CDS Hierarchy & Sync), featuring an extensive publication-grade typography suite (font family selection with 10 academic stacks, weights 400–800, upright/italic styles, font size, line height, max width, word wrap/truncation modes, text color with quick swatches), box frame styling (background, border, corner radius, padding), item geometry, and merged CDS Studio hierarchy & metric synchronizer with real-time discrepancy detection. |
| `components/features/modals/visualizer/components/subcomponents/StudioDataTab.tsx` | Presentation Tab | Encapsulates Centralized Data Source (CDS) variable assignments, interactive colon segment extraction buttons, dynamic Parent Scope Filter UI with suggestion pills, omnipresent custom group triggers, scientific metric modes, and extraction normalization protocols. |
| `components/features/modals/visualizer/components/subcomponents/StudioChartTypeTab.tsx` | Presentation Tab | Encapsulates the 18 scientific chart cards grid, format filter pills, and composite figure layout templates. |
| `scripts/test-cds-colon-lineage.mjs` | Test Suite Script | Comprehensive unit test suite verifying dynamic colon depth discovery, arbitrary segment extraction, token path preservation, flow conservation, bottom-anchoring of omitted baselines, typography spacing sanitization, upstream ancestral filtering, universal CDS Studio scope filtering, and cross-RQ lineage inheritance. |
| `scripts/test-stacked-bar-cds-studio.mjs` | Test Suite Script | Comprehensive unit test suite verifying Stacked Bar CDS Studio Context Intelligence, parent layer scoping, parent taxonomy prefixing, tag share calculation, and segment label formatting synchronization. |
| `scripts/test-distinct-palette-expansion.mjs` | Test Suite Script | Comprehensive unit test suite verifying palette-aware distinct color expansion, 100% achromatic fidelity for Academic Grayscale, monochromatic hue family preservation, and multi-hue categorical harmonic tonal derivation. |
| `scripts/test-stacked-bar-data-sync.mjs` | Test Suite Script | Comprehensive unit test suite verifying Stacked Bar Data Source & Format Synchronization, in-chart flow layer share denominator calculation, cohort adoption prevalence mirroring, ratio_percent formatting, and bidirectional UI alignment. |
| `scripts/test-visualizer-axis-sync.mjs` | Test Suite Script | Automated test suite verifying visualizer categorical axis parameter synchronization (`barYAxisWidth` <-> `axisLabelWidthY`, `barYAxisOverflow` <-> `axisLabelOverflowY`), slash delimiter preservation in word wrap, dynamic anti-collision title gaps, and grid left margin scaling. |
| `components/features/modals/visualizer/generators/axisConfigHelper.ts` | Library / Generator Helper | Calculates publication-grade ECharts Cartesian axis configs, foolproof scientific/engineering auto-newline wrapping with atomic token protection (b/g/n, TCP/IP, km/h, w/o, etc.), empirical category label span estimation, dynamic anti-collision title gaps, and universal grid margin clearances with safe title clamping. |
| `components/features/modals/visualizer/generators/matrixGenerators.ts` | Chart Strategy Generator | Generates Heatmap and Calendar publication charts with dynamic color gradients, cell sizing, pan/zoom offsets (fitOffsetX, fitOffsetY), container padding, and continuous visualMap scales. |
| `components/features/modals/visualizer/generators/kpiNetworkGenerators.ts` | Chart Strategy Generator | Generates Radar, Funnel, Graph, and Gauge publication charts with dynamic layout scaling, edge repulsion, node styling, and pan/zoom offsets (fitOffsetX, fitOffsetY). |
| `components/features/modals/visualizer/components/subcomponents/HorizontalBarConfigPanel.tsx` | UI Subcomponent | Dedicated horizontal bar configuration panel with duplicate mini-legend removed, focusing on bar dimensions, spacing, sorting, data labels, and benchmark reference lines. |
| `components/features/modals/visualizer/components/subcomponents/ClusteredBarConfigPanel.tsx` | UI Subcomponent | Dedicated clustered bar configuration panel with duplicate mini-legend removed, focusing on clustered group dimensions, cluster gaps, sorting, orientation, and data labels. |
| `components/features/modals/visualizer/components/subcomponents/SunburstLevelConfigPanel.tsx` | UI Subcomponent | Dedicated radial hierarchy sunburst configuration panel with duplicate mini-legend removed, focusing on multi-level radii, label orientations, auto-contrast, and anti-collision suppression. |
| `components/features/modals/visualizer/components/subcomponents/ChartConfigPanels.tsx` | UI Subcomponents Collection | Modular per-chart configuration panels for Vertical Bar, Line, Pie/Donut, Treemap, Heatmap, Boxplot, Scatter, Bubble, Graph, Gauge, and Calendar, cleanly deduplicated of redundant mini-legends and margins. |
| `components/features/modals/visualizer/components/subcomponents/TreemapConfigPanel.tsx` | UI Subcomponent | Standalone publication-grade Treemap configuration panel with 5 academic presets, partitioning algorithms (squarified, sliceAndDice, binary) with dynamic square ratio synchronization, multi-level hierarchy depth, interactive zoom-to-node drill-down with 1-click root reset, roam pan/zoom, native breadcrumb navigation, tile spacing, borders, reactive global geometry sliders with automatic level override clearing, color dynamics (mapping by index/value/id, alpha/saturation range fading), upper header banners, data label typography with word-wrapping boundaries, dual cohort denominator selection (grouped tree sum vs global review papers cohort), extended tile value formatting, and per-level depth tabs. |
| `scripts/test-visualizer-deep-audit.mjs` | Test Suite Script | Comprehensive automated test suite validating all 19 chart option generators, universal grid clearance on horizontal charts, boxplot axis orientation, calendar/funnel pan offsets, and absence of NaNs. |
| `scripts/test-visualizer-treemap-finetune.mjs` | Test Suite Script | Comprehensive unit test suite verifying Treemap parameter defaults, 5 academic presets, formatting & auto-contrast engine, dynamic levels array construction, native breadcrumb navigation, algorithm square ratio synchronization, global slider override clearing, layout presets, auto-contrast upper labels, safe recursive node value computation, and grouped vs global cohort denominator resolution. |
| `components/features/modals/visualizer/hooks/useChartCanvas.ts` | React Hook / Canvas Controller | Manages chart canvas viewport zoom, pan, full-screen expansion, export, and interactive hierarchy drill-down resets (`resetSlotDrillDown`) via ECharts instance dispatch. |
| `components/features/modals/visualizer/components/subcomponents/RadarConfigPanel.tsx` | UI Subcomponent | Standalone publication-grade Radar/Spider chart configuration panel with 5 academic 1-click presets, polar geometry (radius, start angle, center X/Y, polygon vs circular shapes), concentric split rings, radial spoke lines, shaded band themes, numeric scale ring labels and radial ticks, vertex indicator badge styling, multi-series spline polygon curves, and baseline fill colors. |
| `scripts/test-visualizer-radar-finetune.mjs` | Test Suite Script | Comprehensive unit test suite verifying Radar/Spider parameter defaults, 5 academic presets, 100% round-trip JSON serialization/deserialization, and ECharts polar grid and smooth series generation. |
| `src/lib/services/reference-syncer-service.ts` | Backend / Domain Service | Core Reference Syncer engine: parses `db/references.bib`, builds dual in-memory lookup indexes (DOIs, titles, author-year), matches SLR Magic Paper_IDs via SQLite `slr.db`, flags suspicious/unformatted in-text citations, and generates synchronized LaTeX code. |
| `src/app/api/reference-syncer/scan/route.ts` | REST Endpoint | Handles POST (scanning uploaded multi-file .tex contents against `references.bib` & `slr.db`) and GET (sample .tex files one-click loader from `tmp/`). |
| `src/app/api/reference-syncer/export/route.ts` | REST Endpoint | Handles POST (exporting synchronized .tex files with accepted/overridden citations and generating Markdown execution summary report). |
| `src/hooks/useReferenceSyncer.ts` | Custom Hook | Manages Reference Syncer state: uploaded files, scanning state, filter modes, search query, per-file overrides, diff modal state, and sequential/single file downloads. |
| `src/components/features/ReferenceSyncerView.tsx` | Feature View Container | Top-level view for Reference Syncer featuring multi-file drag-and-drop/browse ingestion, sample files quick loader, executive statistics HUD, file tabs, and mode switching. |
| `src/components/features/reference-syncer/SyncerStatsHud.tsx` | Presentation Component | Executive HUD cards displaying Total Scanned, Auto-Resolved, Valid In .bib, Ambiguous, Missing In .bib, and Suspicious/Flagged citation metrics with interactive filtering. |
| `src/components/features/reference-syncer/CitationInspectionTable.tsx` | Presentation Component | Interactive inspection table showing citation commands, original keys, target replacement keys, match types/confidence, expandable line context snippets, inline candidate selectors, custom override inputs, and ignore toggles. |
| `src/components/features/reference-syncer/SuspiciousFindingsPanel.tsx` | Presentation Component | Detailed issue auditor displaying detected unformatted in-text plain text citations (parenthetical and bracketed author-year references outside LaTeX macros), empty keys, and missing references with actionable suggestions. |
| `src/components/features/reference-syncer/TexDiffModal.tsx` | Modal Component | Side-by-side and unified diff inspector comparing original .tex content against synchronized output before export, with one-click copy to clipboard. |
| `src/components/features/reference-syncer/ExecutionSummaryPanel.tsx` | Presentation Component | Renders multi-file execution summary matrix (citations, replacements, preserved, flagged), export report buttons, and dedicated individual download cards/links for each synchronized .tex file. |
| `scripts/test-reference-syncer.mjs` | Test Suite Script | Automated unit test suite verifying `references.bib` parsing, sample `tmp/*.tex` reading, citation replacement symmetry, suspicious plain-text pattern detection, and sidebar/page routing. |
| `scripts/test-reference-syncer-e2e.mjs` | Test Suite Script | End-to-end test suite verifying resolution across AuthorYear patterns, ambiguous candidates, exact BibTeX key matches, and DOI lookups. |
| `src/lib/services/reference-syncer-types.ts` | Pure Domain Types & Helpers | Pure TypeScript domain types and client-safe utilities (string cleaning, author et al. formatting, text normalization) for Reference Syncer with zero Node.js/DB dependencies. |
| `src/app/api/reference-syncer/bib/route.ts` | REST Endpoint | Handles GET (status of `db/references.bib`, entry count, file size, mtime, loaded timestamp, forced reload via `?reload=true`) and POST (direct upload and atomic replacement of `references.bib` with syntax validation and backup). |
| `scripts/test-screening-ledger.mjs` | Test Suite Script | Comprehensive automated test suite verifying full screened corpus database querying (1,803 papers), stage-aware decision resolution, multi-stage screening audit records, and schema validator backwards compatibility. |
| `src/app/api/charts/route.ts` | REST Endpoint | Handles GET (list project-saved charts from SQLite `saved_charts`), POST (create or overwrite saved chart with strict project isolation and payload validation), and DELETE (scoped chart removal). |
| `components/features/modals/visualizer/components/subcomponents/CollapsibleToolbox.tsx` | UI Subcomponent | Adobe Premiere Pro-inspired collapsible toolbox container featuring expand/collapse disclosure chevrons, themed category icons, active summary badges, quick toggle switches, and parameter reset triggers. |
| `components/features/modals/visualizer/components/subcomponents/ChartLibraryModal.tsx` | Modal Component | Centralized FAIR-compliant Project Chart Library modal supporting 1-click database save, studio hydration, duplicate, delete, and legacy JSON preset file import with cross-tab BroadcastChannel synchronization. |
| `components/features/modals/visualizer/components/subcomponents/UniversalPaletteFontPanel.tsx` | UI Subcomponent | Universal Academic Color Palette & Typography Studio featuring 76 prestigious presets, instant search filtering, domain categorization pills (All, Elite Universities, Top Journals, Sequential, Dark Mode), swatch cards with accent indicators, and publication-ready typography controls. |
| `components/features/modals/visualizer/constants/themePalettes.ts` | Design Token Constants | Master repository of 76 prestigious academic color palettes covering top universities, flagship journals, sequential degradation ramps, and high-contrast dark themes with complete semantic tokens (colors, bg, text, subtext, border, accent, secondary, surface, gridLine, heatScale, isDark). |
| `components/features/modals/visualizer/utils/colorUtils.ts` | Library / Shading Utilities | Advanced color manipulation and token resolution engine providing linear/radial gradients, harmonic contrast calculations, dynamic heat scale ramps, and safe resolution of palette accent, secondary, surface, and gridLine tokens. |
| `components/features/insight-export/CohortPaperDetailsModal.tsx` | Modal Component | Comprehensive fullscreen paper inspection modal with split-screen layout: left pane hosting local sourced PDF (/api/pdf/serve) in IDE or cloud synced PDF link in viewer alongside bibliographic details; right pane hosting deep RQ taxonomy mapping with reasoning rules/verbatim quotes, QA appraisal scores, and raw JSON. |
| `src/components/features/modals/EcosystemModal.tsx` | Modal Component | Centralized interactive ecosystem architecture modal displaying all SLR Magic sub-modules, ports, capabilities, cross-module workflow steps, standardized file formats, and network copy links. |
| `../scripts/build-standalone-dist.mjs` | Monorepo Build Automation Script | Centralized cross-platform standalone distribution builder: stages versioned single-file HTML bundles, performs font tree-shaking, checks Go toolchain, compiles native binaries, and generates cryptographic SHA256SUMS.txt for Zenodo/OSF publishing. |
| `../launcher/main.go` | Native Micro-Server Launcher | Statically-linked cross-platform Go micro-server launcher embedding SPA assets, dynamic loopback port binding (127.0.0.1:0), CLI argument/drag-and-drop snapshot loading, 60s background heartbeat auto-termination, and navigator.sendBeacon shutdown handling. |
| `vitest.config.ts` | Test Configuration | Configures Vitest unit testing for `slr-ide` with `@/` path alias resolution. |
| `src/app/api/pdfjs/worker/route.ts` | REST Endpoint | Serves local `pdfjs-dist/build/pdf.worker.mjs` for offline-capable PDF.js rendering without CDN dependencies. |
| `src/lib/pdf/quote-types.ts` | Pure Domain Types | Defines quote verification types (`QuoteMatchType`, `QuoteCriterionCode`, `QuoteCheckResult`) with zero Next.js dependencies. |
| `src/lib/pdf/quote-text-normalizer.ts` | Pure Domain Helper | Normalizes Unicode ligatures, hyphens, quotes, and word tokens for resilient quote matching. |
| `src/lib/pdf/quote-latex-normalizer.ts` | Pure Domain Helper | Strips LaTeX formatting and delimiters prior to quote verification. |
| `src/lib/pdf/quote-lcs.ts` | Pure Domain Helper | Computes word-level Longest Common Subsequence (LCS) similarity for fuzzy quote matching. |
| `src/lib/pdf/ellipsis-quote-matcher.ts` | Pure Domain Helper | Splits and matches ellipsis-separated (`...`) quote segments within bounding page/token gaps. |
| `src/lib/pdf/quote-compact-matcher.ts` | Pure Domain Helper | Performs whitespace/punctuation-insensitive compact and gap-tolerant quote matching with character offset mapping. |
| `src/lib/pdf/quote-table-matcher.ts` | Pure Domain Helper | Heuristic table-region detector and token-overlap matcher for quotes originating in PDF tables. |
| `src/lib/pdf/quote-verifier.ts` | Pure Domain Service | Multi-tier verbatim/fuzzy/LaTeX/compact/ellipsis quote verification engine returning page and character offsets. |
| `src/lib/pdf/pdf-geometry-join.ts` | Pure Geometry Helper | Reconstructs page text and per-item character offsets from PDF.js `TextContent` items. |
| `src/lib/pdf/pdf-viewport-rects.ts` | Pure Geometry Helper | Resolves quote character ranges (including multi-segment ellipsis spans) and projects PDF text matrices into rotated viewport rectangles. |
| `src/lib/pdf/quote-colors.ts` | Theme / Style Tokens | Maps exclusion (`EC-*`), quality appraisal (`QA*`), and coding/extraction (`RQ*`, `CODING`) codes to highlight colors. |
| `src/lib/pdf/paper-highlight-adapter.ts` | Pure Domain Adapter | Adapts `SLR-Magic` screening rationales, QA `exact_quote`, and extraction `evidence` payloads into `PdfHighlightSpan[]` via `trace-normalizer`. |
| `src/lib/pdf/__tests__/pdf-highlighting.test.ts` | Unit Test Suite | Verifies quote matching, ellipsis/LaTeX normalization, viewport geometry projection, and `SLR-Magic` payload adaptation. |
| `src/hooks/pdf-viewer/usePdfLoader.ts` | Custom Hook | Loads `pdfjs-dist` documents from local URLs or `Uint8Array` buffers with lifecycle cleanup. |
| `src/hooks/pdf-viewer/usePdfPageRenderer.ts` | Custom Hook | Renders HiDPI PDF.js canvas pages, official `TextLayer` spans, and viewport highlight rectangles. |
| `src/hooks/pdf-viewer/usePdfDocumentSearch.ts` | Custom Hook | Performs multi-page PDF text search with `Ctrl+F` next/previous navigation and match caching. |
| `src/hooks/pdf-viewer/useSyncedPdfNavigation.ts` | Custom Hook | Synchronizes controlled page changes and scroll ratios in the PDF canvas viewer. |
| `src/components/features/pdf-viewer/pdfjs-runtime.ts` | Client Runtime Helper | Dynamically loads `pdfjs-dist` and configures the local `/api/pdfjs/worker` source. |
| `src/components/features/pdf-viewer/pdf-viewer-types.ts` | Component Types | Defines `PdfCanvasViewerProps` and blind-mode highlight filtering contracts. |
| `src/components/features/pdf-viewer/pdf-viewer-geometry.ts` | Client Geometry Helper | Builds live DOM selection `Range` objects, merges collinear line rectangles, and scans up to 100 pages for quote relocation. |
| `src/components/features/pdf-viewer/PdfViewerToolbar.tsx` | UI Subcomponent | Renders page navigation, quote cycler (`Quote X of N`), zoom controls, `Ctrl+F` search bar, and native fallback toggle. |
| `src/components/features/pdf-viewer/PdfHighlightOverlay.tsx` | UI Subcomponent | Renders active highlight banners, copy-quote actions, fallback notices, and translucent page highlight rectangles. |
| `src/components/features/pdf-viewer/PdfCanvasViewer.tsx` | UI Component | Interactive `pdfjs-dist` canvas viewer with proof highlighting, blind-mode filtering, text selection, and native iframe fallback. |
| `src/lib/pdfish/pdfish-csv.ts` | Pure Domain Helper | Builds RFC 4180 CRLF queue CSVs for PDFish, normalizes DOIs/first authors, and validates folder IDs. |
| `src/lib/pdfish/pdfish-grouping.ts` | Pure Domain Helper | Validates PDFish base URLs, formats status/record chips, and classifies PDFish query results into import buckets. |
| `src/lib/services/pdfish-client.ts` | Backend Service | HTTP client for standalone PDFish REST endpoints with chunked queries, `%PDF-` magic header check, and SHA-256 verification. |
| `src/lib/services/pdfish-service.ts` | Backend Service | Project-isolated PDFish workflow service for queue CSV export/push, candidate querying, and atomic PDF import into `pdf_library/raw/`. |
| `src/app/api/pdfish/config/route.ts` | REST Endpoint | Handles GET and POST requests for global and per-project PDFish settings. |
| `src/app/api/pdfish/test/route.ts` | REST Endpoint | Tests HTTP connectivity to the configured standalone PDFish server. |
| `src/app/api/pdfish/export-csv/route.ts` | REST Endpoint | Streams RFC 4180 PDFish retrieval queue CSV for missing project PDFs. |
| `src/app/api/pdfish/push-queue/route.ts` | REST Endpoint | Pushes missing-PDF DOI queue to PDFish `/api/external/queue/import` and stores returned `batchId`. |
| `src/app/api/pdfish/query/route.ts` | REST Endpoint | Queries PDFish for project-scoped papers and classifies import readiness. |
| `src/app/api/pdfish/import/route.ts` | REST Endpoint | Streams NDJSON progress while downloading and verifying selected PDFs from PDFish. |
| `src/hooks/usePdfish.ts` | Custom Hook | Manages PDFish config, connection test, queue push, candidate query, streaming import, and BroadcastChannel sync. |
| `src/components/features/pdfish/PdfishConnectionBar.tsx` | UI Subcomponent | Displays PDFish connection chip, folder ID input, test connection button, and Open PDFish link. |
| `src/components/features/pdfish/PdfishCandidateList.tsx` | UI Subcomponent | Renders tabbed candidate lists (`Ready to Import`, `Already Local`, `Unavailable`) with multi-select controls. |
| `src/components/features/pdfish/PdfishImportDrawer.tsx` | Modal / Drawer Component | Modal drawer for reviewing PDFish matches, streaming import progress, and handling cancellation. |
| `src/components/features/pdfish/PdfishSyncPanel.tsx` | UI Component | Embedded Data Acquisition panel for pushing queues, downloading CSVs, and importing verified PDFs from PDFish. |
| `src/lib/pdfish/__tests__/pdfish.test.ts` | Unit Test Suite | Verifies PDFish URL/folder validation, CSV queue formatting, classification, chunked queries, `%PDF-` header, and SHA-256 checks. |
| `src/lib/services/pipeline/repo-stager.ts` | Backend Service | Pure Node.js non-destructive repository stager validating `%PDF-` magic headers and copying original PDFs verbatim into `pdf_library/repo/` before cloud sync. |
| `src/lib/pdf-optimization/pdf-optimization.ts` | Pure Domain Helper | Defines configurable PDF size/page limit resolvers, optimization target sizing, downsample ladder rungs, image classification, and wrong-file/page-cap checks. |
| `src/lib/pdf-optimization/pdf-structure-inspector.ts` | Domain Service | Extracts page counts, embedded font/descriptor signatures, and decoded content-stream SHA-256 hashes via `pdf-lib`. |
| `src/lib/pdf-optimization/pdf-resource-walker.ts` | Domain Helper | Walks page/Form XObject image resources and identifies protected font/content stream refs. |
| `src/lib/pdf-optimization/pdf-image-sampler.ts` | Domain Helper | Samples decoded raster pixels via `sharp` to classify `SKIP`, `LINE_ART`, `TEXT_OR_TABLE_RASTER`, or `PHOTO` objects. |
| `src/lib/pdf-optimization/pdf-image-optimizer.ts` | Domain Service | Executes lossless deflate/object-stream passes and selective image-only JPEG downsampling rungs without altering text or fonts. |
| `src/lib/pdf-optimization/pdf-geometry-join.mjs` | Node Worker Helper | Reconstructs per-page raw text lines from PDF.js `TextContent` items for derivative equivalence checks. |
| `src/lib/pdf-optimization/extract-worker.mjs` | Node Subprocess Worker | Isolated Node worker extracting per-page raw text via `pdfjs-dist/legacy/build/pdf.mjs` without bundler interference. |
| `src/lib/pdf-optimization/pdf-text-extractor.ts` | Backend Helper | Spawns `extract-worker.mjs` with timeout and buffer bounds to extract per-page text for derivative validation. |
| `src/lib/pdf-optimization/pdf-derivative-validator.ts` | Backend Service | Verifies all 4 structural equality gates (page count, fonts, decoded content streams, per-page text) and target byte ceiling on derived PDFs. |
| `src/lib/pdf-optimization/pdf-lossless-and-image-optimizer.ts` | Backend Service | Orchestrates lossless pass followed by validated downsample ladder rungs into temporary isolated files. |
| `src/lib/services/oversized-pdf-service.ts` | Backend Service | Project-isolated service managing `pdf_file_derivatives`, effective global/project PDF limits, derivative preparation, review decisions, and `resolvePdfForLlmSend`. |
| `python_engine/llm/pdf_limits.py` | Python Engine | Read-only SQLite/PDF guard enforcing global/project PDF limits, `%PDF-` headers, and approved derivative resolution prior to Gemini Files API uploads. |
| `src/app/api/pdf/oversized/route.ts` | REST Endpoint | Lists project PDFs exceeding configured limits or tracked in `pdf_file_derivatives` along with effective limits and pending counts. |
| `src/app/api/pdf/oversized/prepare/route.ts` | REST Endpoint | Generates and validates a non-destructive derivative PDF in `pdf_library/derived/<projectId>/` for human approval. |
| `src/app/api/pdf/oversized/[derivativeId]/decision/route.ts` | REST Endpoint | Handles `CONFIRM` or `REJECT` reviewer decisions for pending oversized-PDF derivatives. |
| `src/components/features/modals/OversizedPdfPrepModal.tsx` | Modal Component | Interactive modal for reviewing oversized PDFs, structural equality gates, and side-by-side Original vs. Derivative previews. |
| `src/lib/pdf-optimization/__tests__/pdf-optimization.test.ts` | Unit Test Suite | Verifies limit precedence, wrong-file evaluation, image classification, `%PDF-` header validation, and structural derivative validation gates. |
