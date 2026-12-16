# SLR-Magic v2.0: Scientific Methodology Blueprint

This document specifies the domain-agnostic systematic literature review (SLR) methodology enforced by **SLR-Magic v2.0**.

---

## 1. Frozen Protocol & Dynamic Codebook

1. **Arbitrary `ProtocolDefinition`**: Projects define research questions, inclusion/exclusion criteria, and a typed `CodebookDefinition` (`enum`, `multi_enum`, `number_with_unit`, `boolean`, `string`, `quote_anchored_text`) upfront for any scientific domain.
2. **Protocol Freezing & Amendments**: Authoritative screening and extraction require a `FROZEN` protocol snapshot (`contentSha256`). Post-freeze changes are recorded via append-only `protocol_amendments` rather than silent edits or post-hoc taxonomy rewriting (v1 Umbrellanizer and LaTeX syncer are removed to prevent epistemic and context drift).
3. **Propositional `consistencyRules` DSL**: Cross-field logical invariants are evaluated deterministically against extracted records.

---

## 2. Three-Tier Legal-Safe Acquisition Hierarchy

1. **Tier 1 — Open-Access APIs**: Polite metadata and OA full-text lookup (e.g., Unpaywall / OA endpoints) with SHA-256 deduplication.
2. **Tier 2 — User-Supplied Local PDFs**: Local library matching with configurable `maxPdfSizeMb` and zero destructive PDF compression (preserving original layout and byte integrity).
3. **Tier 3 — Opt-In External `PDFish` HTTP Connector**: Disabled by default; bounded by a 250 MB per-file / 2× total cap, `AbortController` timeouts, and `%PDF-` + SHA-256 verification.

---

## 3. Page-Tagged `[Page N]` Extraction, Local-First LLMs & Inter-Model Consistency

- **`[Page N]` v3 Extraction & Quote Grounding**: PDFs are parsed with 2-column and table-aware `[Page N]` page markers into `slr_texts.db`. Every AI-extracted quote is deterministically verified against the exact page text (`quote-grounding-v3.ts` / `quote-verifier.ts`).
- **Selective Opt-In Vision (Phase 3B)**: Disabled by default; renders up to `maxVisionPages = 6` selected pages at 1280 px JPEG via `sharp` for vision-capable models.
- **Local-First LLM Adapters**: Pure-`fetch` `OllamaAdapter` (`/api/chat`) and `LocalOpenAiAdapter` (`llama-server`, LM Studio, vLLM) run alongside cloud adapters with `<think>` stripping and 3-tier sharding.
- **Same-Class Inter-Model Consistency**: $K \ge 2$ same-class model runs compute Fleiss' kappa, Krippendorff's alpha, percent agreement, and quote-grounding rate.

---

## 4. Human-in-the-Loop (HITL) Governance

AI models emit non-authoritative `llm_proposals` (`authority: 'PROPOSAL'`) only. Static invariant rule 12 blocks any code path from writing `human_decisions` without human authority:

- **Track A ($H \ge 2$ Humans)**: Export blinded `.slr-review` v2.0 bundles to `apps/inter-rater`, compute multi-human inter-rater reliability, and import signed consensus bundles (`HUMAN_VERIFIED`).
- **Track B ($H = 1$ Human + $K \ge 2$ Models)**: Run blind human calibration + $K \ge 2$ same-class models with mandatory adjudication on disagreements (`HUMAN_VERIFIED` for direct human review, `HUMAN_SUPERVISED_UNANIMOUS` when unanimous model proposals pass supervised sign-off).

---

## 5. Evidence Synthesis & PRISMA 2020 Accounting

- **Unique Paper Prevalence vs. Hare-Hamilton Tag Share**: `packages/slr-visual` reports both the percentage of unique papers mentioning a tag and the largest-remainder Hare-Hamilton Tag Share Distribution (summing exactly to `100.0%` across all tag mentions).
- **13-Invariant PRISMA 2020 Flow**: `validatePrisma2020` and `renderPrisma2020Svg` enforce non-negativity and strict stage-to-stage count conservation (including snowballing additions) before rendering diagrams.

---

## 6. Calibration, Prompt Lab, Consistency & Rolling QC

- **Ground-Truth Datasets & Iterative Prompt Lab**: Researchers curate project-scoped ground-truth sets (CSV import, manual curation, or Track A/B human label sync), evaluate prompts on Recall, Precision, F1, and Cohen's kappa, inspect failures side-by-side with LCS diffs, and run a bounded Critic auto-loop (`1`–`5` iterations with recall-regression guard and explicit human promotion only).
- **Edge-Case Library & Trap Finder**: Pin borderline or disagreed papers and discover boundary traps via TF-IDF or hybrid embedding similarity.
- **Intra-/Inter-Model Consistency & Rolling QC**: Measure same-model $R$-run stability alongside $K$-model peer-class matrices, and draw deterministic seeded spot-check batches with Wilson 95% confidence intervals and Clopper-Pearson false-negative drift alerts.
