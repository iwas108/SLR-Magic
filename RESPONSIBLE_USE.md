# Responsible, Ethical, and Lawful Use Guide

This document outlines the intended academic scope, built-in operational safeguards, known technical caveats, and operator responsibilities for **SLR Magic**—particularly its optional PDF retrieval, local-network delegation, cloud synchronization, and LLM-assisted screening features.

---

## 1. Purpose & Intended Scope

SLR Magic is an open-source research toolkit intended to support systematic literature reviews (SLRs) for scholarly, educational, and non-commercial research workflows. Its optional PDF retrieval features are designed strictly to assist researchers in organizing and retrieving full-text articles that they are **already lawfully entitled to access** (such as open-access publications or articles covered by an active institutional library subscription).

---

## 2. Recommended Full-Text Acquisition Hierarchy

When building a full-text corpus for systematic review, prefer the most conservative, publisher-sanctioned method available at each step:

1. **Reuse local files first (`match_cache.py`)**: Match PDFs already held in your local research library before making any external network requests.
2. **Open-access repositories & manual download**: Retrieve open-access preprints/articles from recognized repositories or download individual articles manually through your browser.
3. **Publisher-sanctioned TDM APIs & interlibrary loan**: For larger corpora, use official publisher Text and Data Mining (TDM) APIs or your institution's interlibrary loan service.
4. **Optional, user-supervised PDF Retrieval Assistant (`scrape_pdfs.py`)**: Use only as a sequential, single-session convenience aid for remaining authorized articles (for example, via an authenticated institutional library proxy).

---

## 3. Documented Retrieval Assistant Safeguards (Current Implementation)

In the current codebase (`slr-ide/python_engine/entrypoints/scrape_pdfs.py` and `slr-ide/python_engine/crawler/`), the optional PDF Retrieval Assistant includes the following operational behaviors:

- **Sequential, single-session execution**: Processes papers one at a time in a single browser session rather than firing high-concurrency bursts.
- **Interactive (headed) browser & manual proxy login**: Opens a visible Chrome window and pauses on `stdin` (`waiting_login`) until the researcher manually signs into a configured institutional proxy and explicitly resumes the run.
- **Configurable inter-request pacing**: Waits between sequential items using `SCRAPER_DELAY_SECONDS` (default: `20` seconds) plus randomized jitter `SCRAPER_JITTER_SECONDS` (default: `0`–`5` seconds).
- **Restricted-URL backtracking**: Backtracks away from URLs containing `login`, `sign-in`, `signin`, `purchase`, `subscribe`, `paywall`, `register`, `checkout`, `cart`, or `cookie-consent`.
- **Rate-limit detection**: Detects `"too many downloads"` text on a page and pauses execution for 30 minutes before attempting a single retry.

---

## 4. Transparent Technical Caveats

To support informed review by researchers and institutional IT/library administrators, note the following technical details of the current implementation:

- **Browser driver**: `slr-ide/python_engine/crawler/browser.py` and `slr-ide/python_engine/worker_server.py` currently import `undetected-chromedriver`.
- **Automated DOM helpers**: `slr-ide/python_engine/crawler/dom_parser.py` includes helpers that click visible cookie-consent buttons and terms/consent checkboxes (`check_and_click_checkboxes`).
- **Challenge handling**: `slr-ide/python_engine/crawler/navigator.py` (`_handle_ieee`) performs a single page refresh if `"challenge"` or `"attempts exceeded"` text is detected.
- **Configurable minimum delay**: The settings UI currently permits lowering `SCRAPER_DELAY_SECONDS` below conservative defaults.

Operators and institutional network administrators should review `slr-ide/python_engine/crawler/` before enabling browser-assisted retrieval on managed university or corporate networks.

---

## 5. Operator Responsibilities

Software controls alone cannot guarantee legal or policy compliance across all jurisdictions, institutional agreements, or publisher platforms. As the operator, you are responsible for:

- **Verifying legal & contractual permissions**: Confirm applicable copyright and Text and Data Mining (TDM) laws in your jurisdiction, your institutional library license agreements, publisher Terms of Service, and `robots.txt` directives prior to running automated retrieval.
- **Using authorized credentials only**: Authenticate solely with your own personal or institutional credentials. Never use this software to circumvent paywalls, Digital Rights Management (DRM), authentication barriers, or CAPTCHA / anti-bot challenges.
- **Maintaining conservative pacing**: Keep batch sizes small and inter-request delays conservative so shared campus proxies, library gateways, and publisher servers do not experience undue load or service disruption.
- **Stopping immediately on restriction**: Cancel the run immediately if you encounter a rate-limit notice, access restriction, CAPTCHA, or automated-traffic challenge, and retrieve any remaining articles manually.

---

## 6. Optional Companion Retrieval Nodes (LAN)

The optional companion node server (`slr-ide/python_engine/worker_server.py`) allows delegating sequential retrieval to another authorized computer on your local network (for example, a workstation connected to licensed campus network access):

- **Avoid concurrent load on a single target or proxy**: Do not dispatch parallel automated requests from multiple nodes toward the same publisher domain or shared institutional proxy, as concurrent traffic can degrade shared services or trigger institutional IP blocks.
- **Network binding**: Services default to `0.0.0.0` in configuration to support LAN discovery. Switch to `127.0.0.1` (localhost only) in Settings unless local-network collaboration on a trusted network is actively required.

---

## 7. Copyright, Cloud Sync & FAIR Dataset Sharing

- **Metadata & variables vs. copyrighted PDFs**: Exported `.csv` tables, JSON artifacts, and `.slr-viewer` snapshots are intended for FAIR open-science archiving of bibliographic metadata, screening decisions, quality scores, and extracted synthesis variables—**not** copyrighted full-text PDFs.
- **Cloud synchronization (`rclone`)**: When syncing local PDF folders to Google Drive or OneDrive, do **not** generate or publish public shareable links (`rclone link`) to folders containing copyrighted publisher manuscripts without explicit permission from the rights holder.

---

## 8. LLM-Assisted Screening Limitations & Data Governance

- **Probabilistic outputs**: Large Language Model (LLM) outputs are probabilistic decision aids subject to classification error, model drift, and hallucination. They do not replace human scholarly judgment.
- **Human oversight & reporting**: Calibrate prompts against independently annotated human samples, enforce human decision precedence, inspect audit logs, and report model versions, prompts, parameters, and human verification procedures transparently (e.g., alongside PRISMA 2020 reporting).
- **Third-party API terms**: Before transmitting copyrighted full-text PDFs or unpublished manuscripts to external LLM providers (such as the Google Gemini API), review the provider's data-handling terms alongside your institutional ethics, privacy, and publisher license agreements.

---

## 9. Disclaimer (No Legal Advice)

This document is provided for informational purposes only and does not constitute legal advice. SLR Magic is provided **"AS IS"** without warranty of any kind; users bear sole responsibility for ensuring that their use of the software complies with all applicable laws, institutional policies, and third-party agreements.
