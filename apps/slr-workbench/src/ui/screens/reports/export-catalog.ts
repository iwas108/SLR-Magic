import type { ExportCountEntry } from '@/domain/reporting/types';
import type { ReportingExportType } from './reporting-workbench-types';
import { MANUSCRIPT_AND_STAGE_EXPORT_CATALOG } from './export-catalog-manuscript';

export interface ExportCatalogItem {
  readonly id: string;
  readonly name: string;
  readonly fileName: string;
  readonly format: string;
  readonly description: string;
  readonly buttonText: string;
  readonly exportType?: ReportingExportType;
  readonly specialAction?: 'svg' | 'pdf' | 'verification_pack' | 'zotero_zip' | 'review_explorer';
}

export const EXPORT_CATALOG: ReadonlyArray<ExportCatalogItem> = [
  {
    id: 'search_and_import_log',
    name: 'Search & import log',
    fileName: 'search_and_import_log.csv',
    format: 'CSV',
    exportType: 'search_and_import_log',
    buttonText: 'Export CSV',
    description: 'One row per import batch across all searches (databases, Google Scholar, citation chasing) with search strings, hits reported, and pre-import removals.',
  },
  {
    id: 'deduplication_log',
    name: 'Deduplication log',
    fileName: 'deduplication_log.csv',
    format: 'CSV',
    exportType: 'deduplication_log',
    buttonText: 'Export CSV',
    description: 'All duplicate matches (import-time DOI/title-year/fuzzy and post-import manual merges) across both identification arms.',
  },
  {
    id: 'stage1_decisions',
    name: 'Stage 1 screening decisions (A8)',
    fileName: 'stage1_decisions.csv',
    format: 'CSV',
    exportType: 'stage1_decisions',
    buttonText: 'Export CSV',
    description: 'Full Stage 1 export across Databases and Other methods, criterion statuses, verbatim quotes, model/human decisions, and run telemetry.',
  },
  {
    id: 'screening_decisions',
    name: 'Screening decisions (long)',
    fileName: 'screening_long.csv',
    format: 'CSV',
    exportType: 'screening_long',
    buttonText: 'Export CSV',
    description: 'Canonical records across both identification arms with Stage 1, retrieval, Stage 2, Stage 3 QA band, and final status.',
  },
  {
    id: 'fulltext_exclusions',
    name: 'Full-text exclusions (PRISMA 16b)',
    fileName: 'fulltext_exclusions.csv',
    format: 'CSV',
    exportType: 'fulltext_exclusions',
    buttonText: 'Export CSV',
    description: 'One row per Stage 2 excluded report across both arms with primary exclusion reason, all violated codes, effective source, and human rationale.',
  },
  {
    id: 'retrieval_log',
    name: 'Full-text retrieval log',
    fileName: 'retrieval_log.csv',
    format: 'CSV',
    exportType: 'retrieval_log',
    buttonText: 'Export CSV',
    description: 'One row per Stage 1 included report sought for retrieval across both arms with retrieval status, not-retrieved reason, source, and file SHA-256.',
  },
  {
    id: 'included_studies',
    name: 'Included studies & companion reports',
    fileName: 'included_studies.csv',
    format: 'CSV',
    exportType: 'included_studies',
    buttonText: 'Export CSV',
    description: 'One row per included report (primary and companion) with identification arm, report role, primary study link, QA band, and Stage 4 coding status.',
  },
  {
    id: 'zotero_zip',
    name: 'Zotero library (BibTeX + PDFs)',
    fileName: 'included.bib + pdfs/<Short_ID>.pdf + README.txt',
    format: 'ZIP',
    specialAction: 'zotero_zip',
    buttonText: 'Export for Zotero (.zip)',
    description: 'Zotero-ready ZIP with UTF-8 LaTeX-escaped BibTeX, original full-text PDFs for included reports (primary and companion), and import instructions. Licensed PDFs are for personal library use only.',
  },
  {
    id: 'evidence_quotes',
    name: 'Evidence quotes',
    fileName: 'evidence_quotes.csv',
    format: 'CSV',
    exportType: 'evidence_quotes',
    buttonText: 'Export CSV',
    description: 'One row per verbatim quote across active-protocol Stage 1–3 screening and Stage 4 coding (repeat runs excluded; D38 blind-locked records withheld).',
  },
  {
    id: 'quality_appraisal',
    name: 'Quality appraisal (QA)',
    fileName: 'quality_appraisal.csv',
    format: 'CSV',
    exportType: 'quality_appraisal',
    buttonText: 'Export CSV',
    description: 'Stage 3 methodological quality appraisal scores across QA-1 to QA-8, composite QA bands, and identification arm for included studies.',
  },
  {
    id: 'coding',
    name: 'Data extraction / coding (wide)',
    fileName: 'coding_wide.csv',
    format: 'CSV',
    exportType: 'coding_wide',
    buttonText: 'Export CSV',
    description: 'Single- and multi-choice codes, trial duration (value, unit, verbatim), and derived statuses/flags per coded primary study; item lists (hardware, models, runtime measurements) are in the long coding export.',
  },
  {
    id: 'coding_long',
    name: 'Data extraction / coding (long)',
    fileName: 'coding_long.csv',
    format: 'CSV',
    exportType: 'coding_long',
    buttonText: 'Export CSV',
    description: 'Long-format Stage 4 table with one row per coded choice, measurement (trial duration), or item-list entry with all schema subfields (hardware units, models, runtime measurements with R/M/N item status and reason codes, resource budget, physical footprint, protocols, and verbatim quotes).',
  },
  {
    id: 'evidence_supplement',
    name: 'Stage 4 evidence supplement',
    fileName: 'evidence_supplement.csv',
    format: 'CSV',
    exportType: 'evidence_supplement',
    buttonText: 'Export CSV',
    description: 'Verbatim quotes and locations for single-choice, multi-choice, and measurement (trial duration) Stage 4 fields; item-list quotes (hardware, models, runtime measurements) are in the long coding export.',
  },
  {
    id: 'rmn_table',
    name: 'R/M/N synthesis table',
    fileName: 'rmn_synthesis.csv',
    format: 'CSV',
    exportType: 'rmn_synthesis',
    buttonText: 'Export CSV',
    description: 'Reporting status (R/M/N) across the 6 runtime dimensions, lowest edge tier, and HIL flag per coded primary study (D38 blind-locked records withheld).',
  },
  {
    id: 'validation_results',
    name: 'Validation results',
    fileName: 'validation_results.csv',
    format: 'CSV',
    exportType: 'validation_results',
    buttonText: 'Export CSV',
    description: 'Summary rows for benchmark recall, Stage 1/2 exclusion audits, repeat-run agreement, v1 pilot concordance, Stage 4 pilot consistency, and D38 core check.',
  },
  {
    id: 'coding_agreement',
    name: 'Stage 4 pilot consistency',
    fileName: 'stage4_pilot_agreement.csv',
    format: 'CSV',
    exportType: 'coding_agreement',
    buttonText: 'Export CSV',
    description: 'Per-field AI-assisted consistency (not κ) on the Stage 3/4 pilot sample comparing AI and human Stage 4 codings.',
  },
  {
    id: 'independent_core_agreement',
    name: 'D38 independent core (detail)',
    fileName: 'd38_independent_core_agreement.csv',
    format: 'CSV',
    exportType: 'independent_core_agreement',
    buttonText: 'Export CSV',
    description: 'Per-paper atomic and pooled R/M/N comparison for the active D38 independent core-field check (blind-locked until independent codings complete).',
  },
  {
    id: 'independent_core_summary',
    name: 'D38 independent core (summary)',
    fileName: 'd38_independent_core_summary.csv',
    format: 'CSV',
    exportType: 'independent_core_summary',
    buttonText: 'Export CSV',
    description: 'Metric-level observed agreement (not κ) and provenance metadata for the active D38 independent core-field check.',
  },
  {
    id: 'prisma_counts_csv',
    name: 'PRISMA counts table',
    fileName: 'prisma_counts.csv',
    format: 'CSV',
    exportType: 'prisma_counts_csv',
    buttonText: 'Export CSV',
    description: 'Structured PRISMA 2020 counts across Identification, Stage 1, Retrieval, Stage 2, Inclusion, QA bands, 6-dim R/M/N, and reconciliation diffs.',
  },
  {
    id: 'prisma_counts_json',
    name: 'PRISMA counts (JSON)',
    fileName: 'prisma_counts.json',
    format: 'JSON',
    exportType: 'prisma_counts_json',
    buttonText: 'Export JSON',
    description: 'Machine-readable PRISMA 2020 flow counts, stage sources, and reconciliation status for the selected protocol version.',
  },
  {
    id: 'prisma_flow',
    name: 'PRISMA 2020 Flow Diagram',
    fileName: 'prisma_2020_flow.svg',
    format: 'SVG',
    specialAction: 'svg',
    buttonText: 'Export SVG',
    description: 'Vector publication diagram adhering to the PRISMA 2020 two-arm template.',
  },
  {
    id: 'prisma_flow_pdf',
    name: 'PRISMA 2020 Flow Diagram (PDF)',
    fileName: 'prisma_2020_flow.pdf',
    format: 'PDF',
    specialAction: 'pdf',
    buttonText: 'Export PDF',
    description: 'Vector PDF generated from the PRISMA 2020 SVG diagram with embedded fonts.',
  },
  {
    id: 'methods_log',
    name: 'Methods log & run telemetry',
    fileName: 'methods_log.json',
    format: 'JSON',
    exportType: 'methods_log',
    buttonText: 'Export JSON',
    description: 'Model IDs, service tiers, thinking levels, token counts, cost telemetry, remediation audit, D38 audit, and PRISMA summary.',
  },
  {
    id: 'decisions_log',
    name: 'Methodological decisions log',
    fileName: 'decisions_log.md',
    format: 'MD',
    exportType: 'decisions_log',
    buttonText: 'Export MD',
    description: 'Compiled methodological decisions log from the project prompt, protocol, and codebook decision records.',
  },
  {
    id: 'protocol_files',
    name: 'Protocol prompts, schemas & codebook',
    fileName: 'protocol_files.json',
    format: 'JSON',
    exportType: 'protocol_files',
    buttonText: 'Export JSON',
    description: 'Active/selected protocol prompts, JSON schemas, rendered Stage 4 codebook, codebook JSON, and per-file SHA-256 hashes.',
  },
  {
    id: 'verification_pack',
    name: 'Verification pack (read-only)',
    fileName: 'exports/verification_<date>/ (includes, decisions_since, tiebreak_check)',
    format: 'JSON + CSV',
    specialAction: 'verification_pack',
    buttonText: 'Export verification pack',
    description: 'Read-only DB export of primary included studies, EC-4 to EC-9 statuses/quotes, Stage 4 runtime measurements, decision changes since date, and tiebreak check.',
  },
  {
    id: 'review_explorer',
    name: 'Read-Only SLR Workbench (Single HTML)',
    fileName: 'slr-workbench-<variant>.html',
    format: 'HTML',
    specialAction: 'review_explorer',
    buttonText: 'Export HTML',
    description: 'Self-contained offline read-only SLR Workbench (PRISMA, Record journey, Twin anatomy, Protocol, Records, Review, Coding) with gzipped sanitized archive DB, optional in-browser local PDF viewing, and zero API keys, embedded PDFs, or abstracts.',
  },
  ...MANUSCRIPT_AND_STAGE_EXPORT_CATALOG,
];

export function formatExportCountBadge(
  entry: ExportCountEntry | undefined,
  loading = false
): string {
  if (!entry) return loading ? 'counting…' : '—';
  if (!entry.available && entry.count === 0) return 'Not drawn';
  const singularMap: Readonly<Record<ExportCountEntry['unit'], string>> = {
    rows: 'row',
    reports: 'report',
    files: 'file',
    file: 'file',
    'primary studies': 'primary study',
  };
  const unitLabel = entry.count === 1 ? singularMap[entry.unit] : entry.unit;
  return entry.secondaryLabel
    ? `${entry.count} ${unitLabel} · ${entry.secondaryLabel}`
    : `${entry.count} ${unitLabel}`;
}
