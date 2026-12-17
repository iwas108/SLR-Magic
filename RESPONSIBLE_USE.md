# Responsible, Ethical, and Lawful Use Guide

This document outlines the intended academic scope, built-in operational safeguards, known technical caveats, and operator responsibilities for **SLR Magic**—particularly its optional PDF retrieval, local-network delegation, cloud synchronization, and LLM-assisted screening features.

---

## 1. Purpose & Intended Scope

SLR Magic is an open-source research toolkit intended to support systematic literature reviews (SLRs) for scholarly, educational, and non-commercial research workflows. Its optional PDF retrieval features are designed strictly to assist researchers in organizing and retrieving full-text articles that they are **already lawfully entitled to access** (such as open-access publications or articles covered by an active institutional library subscription).

---

## 2. Recommended Full-Text Acquisition Hierarchy

When building a full-text corpus for systematic review, prefer the most conservative, publisher-sanctioned method available at each step:

1. **Reuse local files first**: Match PDFs already held in your local research library (`LocalPdfLibraryDrawer`, configurable `maxPdfSizeMb`) before making any external network requests.
2. **Open-access repositories & manual download**: Retrieve open-access preprints/articles from recognized repositories or download individual articles manually through your browser.
3. **Publisher-sanctioned TDM APIs & interlibrary loan**: For larger corpora, use official publisher Text and Data Mining (TDM) APIs or your institution's interlibrary loan service.
4. **Optional standalone PDFish retrieval server**: For remaining open-access or institutionally licensed full texts, push a curated missing-PDF queue (`/api/external/queue/import` or manual RFC 4180 CSV export) to a separately operated standalone **PDFish** server (`http://localhost:5000` by default; disabled by default in v2.0) and import `%PDF-` and SHA-256 verified files (250 MB per-file / 2x total cap) back into `SLR Workbench`.

---

## 3. Standalone PDFish Integration & Removed Legacy Scraper

`SLR-Magic` no longer ships or executes the legacy built-in Selenium/`undetected-chromedriver` crawler (`scrape_pdfs.py`, `crawler/`) or the companion LAN worker script (`worker_server.py`). Instead, `SLR Workbench` communicates with an optional, independently operated **PDFish** HTTP REST server:

- **Explicit researcher-triggered actions**: Queue pushes, CSV exports, bulk status queries, and PDF imports occur only when initiated by the user in Data Acquisition (`PdfishSyncPanel`) or single-paper lookup (`/api/pdf/single`).
- **Mandatory integrity checks**: Imported binaries are validated for the 5-byte `%PDF-` magic header and verified against `expectedSha256` / `x-file-sha256` digests before atomic storage in `pdf_library/raw/`.
- **Non-destructive handling & configurable limits**: Blanket Ghostscript compression has been removed so original PDFs remain intact. Files exceeding configurable LLM upload limits (default `50 MB` / `1000 pages`, with optional per-project overrides) require an explicitly approved, structurally validated non-destructive derivative (`pdf_library/derived/`) before LLM transmission.

---

## 4. Transparent Technical Caveats

To support informed review by researchers and institutional IT/library administrators, note the following operational boundaries:

- **External server responsibility**: **PDFish** runs as an independent local or trusted-LAN process outside the `SLR-Magic` repository. Operators should inspect PDFish's own settings, keep request rates conservative, and verify compliance before running retrieval sessions.
- **No DRM or challenge bypass**: Neither `SLR Workbench`, `Inter-Rater`, nor `SLR-Viewer` attempts to bypass paywalls, DRM, authentication barriers, or CAPTCHA challenges.

Operators and institutional network administrators should review both `RESPONSIBLE_USE.md` and the standalone PDFish configuration before enabling networked retrieval on university or corporate networks.

---

## 5. Operator Responsibilities

Software controls alone cannot guarantee legal or policy compliance across all jurisdictions, institutional agreements, or publisher platforms. As the operator, you are responsible for:

- **Verifying legal & contractual permissions**: Confirm applicable copyright and Text and Data Mining (TDM) laws in your jurisdiction, your institutional library license agreements, publisher Terms of Service, and `robots.txt` directives prior to running automated retrieval.
- **Using authorized credentials only**: Authenticate solely with your own personal or institutional credentials. Never use this software to circumvent paywalls, Digital Rights Management (DRM), authentication barriers, or CAPTCHA / anti-bot challenges.
- **Maintaining conservative pacing**: Keep batch sizes small and inter-request delays conservative so shared campus proxies, library gateways, and publisher servers do not experience undue load or service disruption.
- **Stopping immediately on restriction**: Cancel the run immediately if you encounter a rate-limit notice, access restriction, CAPTCHA, or automated-traffic challenge, and retrieve any remaining articles manually.

---

## 6. Standalone Server Network Scope

When connecting `SLR Workbench` to a standalone **PDFish** server on your local machine or trusted local network:

- **Avoid concurrent load on a single target or proxy**: Do not dispatch parallel automated requests from multiple clients toward the same publisher domain or shared institutional proxy, as concurrent traffic can degrade shared services or trigger institutional IP blocks.
- **Network binding**: Services default to `127.0.0.1` (localhost loopback) in v2.0. Switching a project to `0.0.0.0` (LAN mode) requires explicit `lanWarningAcknowledged` confirmation and should only be used on a trusted local network.

---

## 7. Copyright, Cloud Sync & FAIR Dataset Sharing

- **Metadata & variables vs. copyrighted PDFs**: Exported `.csv` tables, JSON artifacts, and `.slr-viewer` snapshots are intended for FAIR open-science archiving of bibliographic metadata, screening decisions, quality scores, and extracted synthesis variables—**not** copyrighted full-text PDFs.
- **Cloud synchronization (`rclone`)**: When syncing local PDF folders to Google Drive or OneDrive, do **not** generate or publish public shareable links (`rclone link`) to folders containing copyrighted publisher manuscripts without explicit permission from the rights holder.

---

## 8. LLM-Assisted Screening Limitations & Data Governance

- **Probabilistic outputs**: Large Language Model (LLM) outputs are probabilistic decision aids subject to classification error, model drift, and hallucination. They do not replace human scholarly judgment.
- **Human oversight & reporting**: Calibrate prompts against independently annotated human samples, enforce human decision precedence, inspect audit logs, and report model versions, prompts, parameters, and human verification procedures transparently (e.g., alongside PRISMA 2020 reporting).
- **Third-party API terms**: Prefer local-first LLMs (Ollama, `llama-server`, LM Studio, vLLM) for sensitive or unpublished corpora. Before transmitting copyrighted full-text PDFs or unpublished manuscripts to external LLM providers (such as OpenAI, Anthropic, OpenRouter, or the Google Gemini API), review the provider's data-handling terms alongside your institutional ethics, privacy, and publisher license agreements.

---

## 9. Disclaimer (No Legal Advice)

This document is provided for informational purposes only and does not constitute legal advice. SLR Magic is provided **"AS IS"** without warranty of any kind; users bear sole responsibility for ensuring that their use of the software complies with all applicable laws, institutional policies, and third-party agreements.
