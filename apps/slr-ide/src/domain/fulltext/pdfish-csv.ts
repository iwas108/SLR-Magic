import { extractFirstAuthor } from './doi-publisher';
import type { RetrievalStatus } from './fulltext-rules';
import { normalizeDoi } from '../identification/normalizer';

export const PDFISH_CSV_HEADERS = [
  'record_id',
  'doi',
  'doi_link',
  'title',
  'first_author',
  'year',
  'venue',
  'stage1_decision_date',
  'retrieval_status',
  'last_attempt',
] as const;

export const PDFISH_FOLDER_ID_RE = /^[A-Za-z0-9_-]+$/;

const PDFISH_DOI_FULL_RE = /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/i;

export interface PdfishQueueCandidate {
  readonly recordId: string;
  readonly retrievalStatus: RetrievalStatus;
  readonly doiNorm?: string | null;
  readonly doi?: string | null;
  readonly title: string;
  readonly authors?: string | null;
  readonly year?: number | null;
  readonly venue?: string | null;
  readonly stage1DecisionDate?: string | null;
}

export interface PdfishQueueCsvBuildResult {
  readonly csv: string;
  readonly exportableCount: number;
  readonly missingDoiPendingCount: number;
}

export function validatePdfishFolderId(
  raw: string | null | undefined
): { ok: true; folderId: string } | { ok: false; error: string } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return { ok: false, error: 'PDFish folder ID is required.' };
  }
  if (trimmed.length > 100 || !PDFISH_FOLDER_ID_RE.test(trimmed)) {
    return {
      ok: false,
      error: 'PDFish folder ID may contain only letters, numbers, hyphens, and underscores (max 100 chars).',
    };
  }
  return { ok: true, folderId: trimmed };
}

export function deriveDefaultPdfishFolderId(params: {
  readonly configuredBatchId?: string | null;
  readonly projectName?: string | null;
  readonly projectId: string;
}): string {
  const fromBatch = (params.configuredBatchId ?? '')
    .trim()
    .replace(/^batch_/i, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (fromBatch) return fromBatch.slice(0, 100);

  const fromName = (params.projectName ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  if (fromName) return fromName;

  const suffix = params.projectId.replace(/[^A-Za-z0-9_-]+/g, '').slice(-8).toLowerCase();
  return suffix ? `slr_${suffix}` : 'slr_queue';
}

export function extractPdfishDoi(
  doiNorm: string | null | undefined,
  rawDoi?: string | null | undefined
): string | null {
  for (const candidate of [doiNorm, rawDoi]) {
    const norm = normalizeDoi(candidate);
    if (norm && PDFISH_DOI_FULL_RE.test(norm)) {
      return norm;
    }
  }
  return null;
}

const LINE_SEPARATOR_RE = new RegExp(
  `[${String.fromCharCode(0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1c, 0x1d, 0x1e, 0x85, 0x2028, 0x2029)}]+`,
  'g'
);

export function sanitizePdfishCsvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(LINE_SEPARATOR_RE, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function escapePdfishCsvField(val: string | number | null | undefined): string {
  const clean = sanitizePdfishCsvCell(val);
  if (clean.includes('"') || clean.includes(',')) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export function isPdfishWorkableCandidate(candidate: PdfishQueueCandidate): boolean {
  return (
    candidate.retrievalStatus === 'SOUGHT' &&
    candidate.recordId.trim().length > 0 &&
    extractPdfishDoi(candidate.doiNorm, candidate.doi) !== null
  );
}

function yearSortKey(year: number | null | undefined): number {
  return typeof year === 'number' && Number.isFinite(year) ? year : -Infinity;
}

function comparePdfishCandidates(
  a: { readonly candidate: PdfishQueueCandidate },
  b: { readonly candidate: PdfishQueueCandidate }
): number {
  const yA = yearSortKey(a.candidate.year);
  const yB = yearSortKey(b.candidate.year);
  if (yB !== yA) return yB - yA;
  return a.candidate.recordId.localeCompare(b.candidate.recordId);
}

function formatCandidateRow(candidate: PdfishQueueCandidate, doi: string): string {
  const yearStr =
    typeof candidate.year === 'number' && Number.isFinite(candidate.year)
      ? String(candidate.year)
      : '';
  return [
    escapePdfishCsvField(candidate.recordId.trim()),
    escapePdfishCsvField(doi),
    escapePdfishCsvField(`https://doi.org/${doi}`),
    escapePdfishCsvField(candidate.title),
    escapePdfishCsvField(extractFirstAuthor(candidate.authors)),
    escapePdfishCsvField(yearStr),
    escapePdfishCsvField(candidate.venue ?? ''),
    escapePdfishCsvField(candidate.stage1DecisionDate ?? ''),
    escapePdfishCsvField('SOUGHT'),
    escapePdfishCsvField(''),
  ].join(',');
}

export function buildPdfishQueueCsv(
  candidates: readonly PdfishQueueCandidate[]
): PdfishQueueCsvBuildResult {
  const workable: Array<{ readonly candidate: PdfishQueueCandidate; readonly doi: string }> = [];
  let missingDoiPendingCount = 0;

  for (const candidate of candidates) {
    if (candidate.retrievalStatus !== 'SOUGHT' || candidate.recordId.trim().length === 0) {
      continue;
    }
    const doi = extractPdfishDoi(candidate.doiNorm, candidate.doi);
    if (!doi) {
      missingDoiPendingCount += 1;
      continue;
    }
    workable.push({ candidate, doi });
  }

  workable.sort(comparePdfishCandidates);
  const rows = [
    PDFISH_CSV_HEADERS.join(','),
    ...workable.map(({ candidate, doi }) => formatCandidateRow(candidate, doi)),
  ];

  return {
    csv: rows.join('\r\n') + '\r\n',
    exportableCount: workable.length,
    missingDoiPendingCount,
  };
}
