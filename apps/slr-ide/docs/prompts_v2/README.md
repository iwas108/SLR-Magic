# Prompt pack v2: screening, appraisal and coding (draft, 14 Oct 2026)

Status: **v1.0.0 frozen 23 Oct 2026; v1.1.0 (Stage 1 amendment D9–D10, 23 Oct 2026) pending freeze.** Pilot it (§5), then freeze. Record the SHA-256 of every prompt and schema at freeze.

| Stage | Files | Unit |
|---|---|---|
| 1 Title/abstract screening | `stage1_system.md`, `stage1_user.md`, `stage1_schema.json` | record |
| 2 Full-text eligibility | `stage2_*` | full text |
| 3 Quality appraisal | `stage3_*` | included study |
| 4 Coding | `stage4_system.md`, `stage4_user.md`; schema and `{{codebook_rendered}}` generated from `codebook_v1.json` (`codebook_to_prompt.py` = reference implementation) | included study |

Models, service tier, thinking level and output limits are **not** part of the prompts. They are the project's stage settings (stored and versioned in the app); the frozen protocol keeps a snapshot of them, and every run records the settings it used.

Sampling: temperature 1.0 (Google's default and recommendation for Gemini 3 and later); `top_p` and `top_k` are not sent (v1 set top_p 0.9 / top_k 40). Log the effective settings. Do **not** call the pipeline deterministic. Reproducibility rests on frozen prompts, logged raw outputs, a repeat-run check (§5) and human verification.

## 1. What changed and why

| Problem in v1 | v2 change |
|---|---|
| Persona language ("Safe Metadata Firewall", "deterministic", "zero hallucination", "Silence equals exclusion") | Plain task instructions. No claims the model cannot guarantee. |
| The model outputs the final decision and skips later gates (fail-fast), so decisions can contradict gate statuses and only one reason is known | The model assesses **every** criterion. **Software** derives the decision and the primary reason (fixed order). All violated criteria are kept for the supplement; PRISMA uses the primary reason. |
| Stage 1 told to include whenever in doubt and to exclude only on "explicit confession" → weak filtering of 7,598 records | Exclude when the abstract **clearly shows** a violation; explicit violate/does-not-violate lists per criterion, built from the noise in this search (DT-network/MEC papers, conceptual frameworks, perception-only, dashboards). A `confidence = LOW` route sends hard cases to a human. |
| EC-3 had three different definitions (prompt vs PRISMA export vs manuscript) | One definition per criterion, used in prompts, protocol and paper (§2). |
| "Predictive" meant forecasting future states only; inconsistent handling of estimation and diagnosis | **Model-based twin**: forecasting, unmeasured-state estimation, model-based diagnosis/RUL, or model-based control. Perception-only and data mirrors excluded. (Decision D1.) |
| HIL studies sat between EC-5 pass and fail | EC-5 explicitly allows real asset, scaled testbed or real-time HIL plant emulator; dataset replay and SIL excluded; HIL flagged. (D2) |
| Search 2 records lack "digital twin" | Functional-twin rule in Stages 1, 2 and 4; `twin_label` recorded. |
| Stage 3 QA excluded studies (fatal flaws QA-2/QA-4 duplicated EC-6/EC-7; QA-5/QA-6 scored *features*: protocol named, closed loop) → selection bias against exactly what RQ2/RQ3 measure; the stage description even named different fatal items (QA-1/3/4/6) | QA v2 appraises **credibility and reproducibility** (platform description, validation against the physical counterpart, measurement method and repetition, comparison, test conditions, limitations, availability). **No exclusion by QA** (D3); totals and bands computed in software; used for a sensitivity analysis. |
| Free-token extraction + Umbrellanizer | Codebook-driven coding (see `docs/coding_engine_spec.md`). |
| Quotes joined with "[...]" or "‖", no locations | Separate verbatim quotes, each with a location (section, table or figure; no page numbers, D8); software verifies each quote against the full text and records the PDF page where it was found. |

## 2. Eligibility criteria v2 (copy into protocol and Methods Table 2)

| Code | Stage | Exclude if… |
|---|---|---|
| EC-1 | T/A, FT | Not a primary study (review, survey, mapping, bibliometric, editorial, position paper, erratum, retraction), or not in English. At full text also: only an abstract, poster or extended abstract without the study's methods and results, or a retracted paper (D6). |
| EC-2 | T/A | The twin does not represent a physical or biological asset in an engineering, agricultural or environmental setting (human health/body; twins of networks or computing systems; purely informational systems; visualisation-only BIM/VR/metaverse twins). |
| EC-3 | T/A | No model-based twin: concept without implemented evaluation, data mirror/dashboard, perception-only, or prediction of network/computing state. |
| EC-4 | FT | No executable model of the asset producing forecasts, unmeasured-state estimates, diagnoses or control decisions from operational data. |
| EC-5 | FT | Twin not connected at runtime to a physical counterpart (real asset, physical testbed, or real-time HIL plant emulator); pure simulation, SIL or dataset replay. |
| EC-6 | FT | No runtime metric (value + unit) measured on the edge hardware. |
| EC-7 | FT | Edge hardware that runs the twin not identified (model or specification), or only laptop/PC/workstation/server/cloud hardware runs it, including servers called "edge servers" (D7). |
| EC-8 | FT | No part of the twin model executes on edge hardware during operation. |
| EC-9 | FT | No implemented prototype, or the twin model is an undescribed closed commercial service. |

PRISMA counts: primary reason = first violated criterion in order EC-1→EC-3 (T/A) and EC-1, EC-4→EC-9 (FT). State this in Methods.

## 3. Decisions (D1–D5 confirmed 14 Oct 2026, D6–D8 22 Oct 2026, D9–D10 23 Oct 2026; prompts and codebook implement them)

- **D1 Twin definition** broadened from "forecasts future states" to "model-based" (forecast, estimation, diagnosis, model-based control). *Effect:* includes observer- and residual-based twins that v1 excluded at EC-3(b)/EC-4. *Alternative:* keep "forecasting only" by deleting "estimation/diagnosis" from EC-3/EC-4 and codebook. Recommended: broaden (it matches how the field uses "digital twin" and RQ3 already distinguishes model families).
- **D2 HIL** plant emulators count as a physical counterpart; flagged; sensitivity analysis without them. Dataset replay on edge hardware is excluded.
- **D3 QA does not exclude.** Report QA bands (high ≥ 6.0, moderate 4.0–5.5, low < 4.0) and run key findings with and without low-quality studies. If you prefer a quality threshold, set it now (before screening) and report it.
- **D4 Perception-only** systems (e.g. a disease or defect classifier on a Jetson) are excluded, even in agriculture.
- **D5 Digital-twin networks** (MEC/6G offloading, etc.) excluded at EC-2.
- **D6 EC-1 again at full text** (22 Oct 2026). Stage 2 also assesses EC-1, so a report found at full text to be a review, not in English, abstract/poster-only or retracted is excluded under EC-1, not under an unrelated criterion. Full-text order: EC-1, EC-4 … EC-9.
- **D7 Edge hardware** (22 Oct 2026). Laptops, desktop PCs, workstations, rack/tower/GPU servers and cloud instances are not edge hardware, even when called "edge servers" or placed on site; industrial PCs and industrial edge devices are. Consistent with EC-7 above and with the v1 cohort (no included study had a server as its lowest tier). In coding, the `EDGE_SERVER` tier remains for such devices when they run part of a twin that also runs on edge hardware.
- **D8 No page numbers from the model** (22 Oct 2026). Models count PDF pages unreliably. `location` gives section, table or figure only; the exact quote is the evidence, and software finds the page.
- **D9 Functional-twin rule for all records** (23 Oct 2026, after the v1.0.0 Stage 1 benchmark: 36/40). At Stage 1, any record without the words "digital twin" is a twin candidate when the abstract describes a model of the asset used with live data for prediction, estimation, diagnosis, RUL or control; previously this applied only to the CEA search. A missing term is never a reason to exclude.
- **D10 Stage 1 EC-3 (b)/(c) only when nothing else is reported** (23 Oct 2026, same benchmark). Exclude as data mirror or perception-only only when the abstract describes nothing beyond monitoring, display, remote operation or detection/classification; any forecasting, estimation, diagnosis, RUL, early warning or closed-loop/model-based control defers the decision to full text (EC-4). Open for Stage 2: whether a data-driven fault classifier counts as diagnosis or as perception-only.

## 4. What the software must do (sent to the coding agent separately: `docs/screening_engine_changes.md`)

Derive decisions and primary codes; store all criteria statuses; verify quotes; route `confidence = LOW` / `needs_human` to human review; compute QA totals and bands; log prompt hashes.

## 5. Pilot and freeze (≈ 1 day)

1. **Stage 1 pilot:** (a) the 40 benchmark studies the databases retrieved → all must be INCLUDE (any EXCLUDE = fix the prompt); (b) 200 random records screened by you blind first, then by the model → report recall, precision and κ. Target: recall ≥ 0.95 against you, 40/40 on the benchmark.
2. **Stage 2 pilot:** the 46 v1 included studies + 40 v1 full-text exclusions stratified by EC-4…EC-9. Every disagreement with v1 is checked by you and classed as *prompt error* or *intended change (D1–D5)*.
3. **Stage 3 pilot:** 10 studies appraised by you and the model → weighted κ per item.
4. **Stage 4 pilot:** 10 studies coded by you and the model → κ per field (coding engine §9); tighten codebook definitions where κ < 0.6; bump to `1.0.0` and freeze.
5. **Repeat-run check:** rerun a random 5% of Stage 1 and 10 Stage 2 papers; report run-to-run agreement (this replaces any determinism claim).
6. Freeze prompts + schemas + codebook (hashes into the search log); then the full run.

## 6. Methods text (adapt)

> "Screening and data coding were assisted by large language models (Gemini [exact model ids], accessed [dates]) using frozen prompts (Supplementary File S3). At each screening stage the model assessed every eligibility criterion and quoted the supporting text; inclusion decisions and primary exclusion reasons were derived from these assessments by fixed rules in software, and quotes were verified automatically against the source text. Records flagged as uncertain were screened by the first author. Prompts were piloted against [n] human-screened records and the [40] benchmark studies before the full run (recall [x], κ [x]); run-to-run agreement on a [5%] repeat sample was [x]. Data were coded against a predefined codebook (Supplementary Table S4); [10] studies were coded independently by [the first author] and agreement is reported per field."
