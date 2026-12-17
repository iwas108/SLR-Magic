# Stage 4 test candidates, round 3 (12 Nov 2026) — committed 12 Nov 2026 as codebook 2.3.0 / prompt v1.4.1 (D32)

| File | Replaces (in a test draft only) | SHA-256 |
|---|---|---|
| `codebook_v2_3_0_test.json` | codebook 2.2.0 | `39753abb8655c5597d1567e70ead63a4f6cdfc0d6bf31f46e0b7024543ccf363` |
| `stage4_system_v1.4.1_test.md` | Stage 4 system prompt v1.4.0 | `4c31dcb945b7556c3c9c9f3a8a4fb62c63f1c8702c48677e0247b4c3ce33ad1d` |
| `stage4_codebook_v2_3_0_rendered_preview.md` | preview only, for reading | — |

**Schema:** no change needed. Only rules and definitions changed; every field, item field and code is identical to 2.2.0 (checked by script). The app regenerates the Stage 4 `responseSchema` from the codebook anyway.

## What changed (all tagged D32 in the codebook)
- **models:** ON_TARGET only for the device that produced the accuracy value (P1); device not stated → OFF_TARGET_ONLY (P2); trait/feature models from images or signals → SUPPORTING + PERCEPTION when they feed a separate twin or dashboard; STATE_ESTIMATION definition tightened (P3).
- **optimisation:** edge-device models only; LIGHT_ARCH needs the authors' statement; NONE cites the model description (P4, P11).
- **barriers:** observed or expected problems only (failures handled by a fallback count); not untested aspects, generalisability, or constraints that were met; COMPUTE needs a reported problem; MODEL_DRIFT definition narrowed (P5).
- **runtime_measurements:** stated platform required (P6); ± goes to `metric_verbatim` (P7); model file size → TRAINING/HOST, MEM_STORAGE definition aligned (P9); configured intervals are not measurements (P10).
- **prompt:** future-work sentences are never evidence; supplement → `needs_review` (P8); four one-line pointers for P1–P3, P5, P9, P10.

## Round 2 additions (after test run 1)
- P3b: authors' "latent states" wording does not decide; trait extraction is always SUPPORTING + PERCEPTION (codebook + prompt).
- P4b: LIGHT_ARCH needs a hardware/resource reason, cited; statistical complexity reduction does not count.
- P5b: "may degrade if conditions differ from training data" is not MODEL_DRIFT (codebook + prompt).
- P8b: prompt step 4, search for supplementary notes before finishing.
- P12: host NR when the paper does not say where a model runs.
- P13: FPGA report values incl. memory bits are CU_FPGA_RES.
- P14: an external data-service outage rate is not a runtime measurement (can be a NETWORK barrier).

## Round 3 additions (after test run 2)
- P15: a device that runs only SUPPORTING models is NON_TWIN_COMPUTE and its measurements are HOST; topology NR if no twin host is stated (codebook + prompt).
- P16: the prediction model inside any model-based controller is one CONTROL item (codebook + prompt).

Round 2 results (Gemini 4 Argon): 1, 4, 5 passed; 2 failed P15 (Jetson TWIN_HOST); 3 failed P16 (NG-RC listed twice).
Round 1 results: samples 1 and 4 passed; 2 failed P3; 3 failed P8; 5 failed P5 (MODEL_DRIFT).

## How to test
1. Create a new protocol **draft** from v1.4.0. Do not freeze it.
2. Replace the codebook with `codebook_v2_3_0_test.json` and the Stage 4 system prompt with `stage4_system_v1.4.1_test.md`.
3. Use the same model as the pilot (Gemini 4 Argon) and the app's settings. Re-run Stage 4 on the five samples (1 and 4 as regression checks) and send me the JSON outputs. What I will check:

| Sample | Check |
|---|---|
| 1 Pandey (PV inverter) | sbRIO copy not ON_TARGET unless its run gave the accuracy; Table II convergence time not a runtime item; no THERMAL_ENV barrier |
| 2 Ojo (Crop DT) | Jetson trait model SUPPORTING + PERCEPTION; Jetson NON_TWIN_COMPUTE, its metrics HOST (not R); topology NR; MPM OFF_TARGET_ONLY, host NR |
| 3 Kent (FPGA chaos) | runtime_measurements `needs_review` naming Supplementary Note 7; ± split; "768 memory bits" CU_FPGA_RES; NG-RC one CONTROL item, no extra FORECAST item |
| 4 Kafi (greenhouse) | quantized model size TRAINING/HOST, not R; no COMPUTE barrier; no future-work evidence |
| 5 Processes 2026 (RPi greenhouse) | no MODEL_DRIFT from "may degrade if conditions differ"; NETWORK barrier for the 0.8% outage, but no outage-rate runtime item; "control interval 10 s" not LAT_CYCLE; NONE cites the model description; 18 ms worst case still R |

If all pass, I commit these as codebook 2.3.0 and prompt v1.4.1 (decision D32), then you build v1.4.1 and start the Stage 4 pilot.
