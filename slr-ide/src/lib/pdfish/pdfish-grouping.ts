export type PdfishQueueSyncMode = 'replace_sought' | 'merge';

export type PdfishScope = 'stage1_included' | 'missing';

export interface PdfishRecordSummary {
  readonly recordId: string;
  readonly isValid: boolean;
  readonly validityReason?: string;
  readonly retrievalStatus?: string;
  readonly batchId?: string | null;
  readonly title?: string;
  readonly doi?: string;
  readonly fileSizeBytes?: number;
  readonly pageCount?: number;
  readonly titleMatchScore?: number | null;
  readonly verificationNote?: string | null;
  readonly isCompressed?: boolean;
  readonly sha256?: string;
  readonly downloadUrl?: string;
}

export interface PdfishConnectionTestOutcome {
  readonly ok: boolean;
  readonly message: string;
}

export interface PdfishRecordLookupOutcome {
  readonly status: 'FOUND' | 'NOT_FOUND' | 'ERROR';
  readonly record: PdfishRecordSummary | null;
  readonly reason: string;
  readonly httpStatus?: number;
}

export interface PdfishBulkQueryOutcome {
  readonly status: 'SUCCESS' | 'ERROR';
  readonly records: Readonly<Record<string, PdfishRecordSummary>>;
  readonly reason?: string;
  readonly httpStatus?: number;
}

export interface PdfishQueuePushOutcome {
  readonly status: 'SUCCESS' | 'ERROR';
  readonly batchId?: string;
  readonly uniqueFolderId?: string;
  readonly totalRecords?: number;
  readonly batchUrl?: string;
  readonly summary?: {
    readonly receivedRows: number;
    readonly insertedCount: number;
    readonly updatedCount: number;
    readonly preservedExistingPdfCount: number;
    readonly prunedStaleSoughtCount: number;
    readonly skippedInvalidDoiCount: number;
    readonly soughtReadyCount: number;
    readonly alreadyVerifiedOnDiskCount: number;
  };
  readonly reason?: string;
  readonly httpStatus?: number;
}

export interface PdfishCandidatePaperInput {
  readonly paperId: string;
  readonly title: string;
  readonly doi?: string | null;
  readonly hasLocalPdf: boolean;
}

export interface PdfishClassificationItem {
  readonly recordId: string;
  readonly shortId: string;
  readonly recordTitle: string;
  readonly recordDoi?: string | null;
  readonly pdfishStatus?: string;
  readonly pdfishIsValid?: boolean;
  readonly titleMatchScore?: number | null;
  readonly pageCount?: number;
  readonly fileSizeBytes?: number;
  readonly sha256?: string;
  readonly reason?: string;
}

export interface PdfishClassificationResult {
  readonly readyToImport: ReadonlyArray<PdfishClassificationItem>;
  readonly alreadyLocal: ReadonlyArray<PdfishClassificationItem>;
  readonly unavailableInPdfish: ReadonlyArray<PdfishClassificationItem>;
}

/**
 * Validates and normalizes the configured PDFish HTTP/HTTPS base URL.
 */
export function validatePdfishBaseUrl(
  rawUrl: string | null | undefined
): { ok: true; url: string } | { ok: false; error: string } {
  if (!rawUrl || !rawUrl.trim()) {
    return { ok: false, error: 'PDFish Base URL or IP is required.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return { ok: false, error: "PDFish URL must begin with 'http://' or 'https://'." };
  }
  try {
    const parsed = new URL(trimmed);
    const clean = `${parsed.protocol}//${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '')}`;
    return { ok: true, url: clean };
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
}

export function formatPdfishStatusChip(enabled: boolean, baseUrl?: string | null): string {
  if (!enabled) {
    return 'PDFish: off';
  }
  const trimmed = baseUrl?.trim();
  if (!trimmed) {
    return 'PDFish: on · not configured';
  }
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `http://${trimmed}`);
    return `PDFish: on · ${parsed.host}`;
  } catch {
    return `PDFish: on · ${trimmed}`;
  }
}

export function formatPdfishRecordChip(record: {
  readonly isValid: boolean;
  readonly retrievalStatus?: string;
}): { label: string; variant: 'success' | 'warning' | 'error' } {
  const raw = (record.retrievalStatus ?? (record.isValid ? 'VERIFIED' : 'UNAVAILABLE')).toUpperCase();
  const label =
    raw === 'VERIFIED'
      ? 'Verified'
      : raw === 'DOWNLOADED'
        ? 'Downloaded'
        : raw === 'NEEDS_REVIEW'
          ? 'Needs Review'
          : raw === 'FAILED'
            ? 'Failed'
            : raw === 'CORRUPT'
              ? 'Corrupt'
              : raw === 'NOT_FOUND'
                ? 'Not Found'
                : raw;

  const variant: 'success' | 'warning' | 'error' =
    raw === 'NEEDS_REVIEW'
      ? 'warning'
      : record.isValid
        ? 'success'
        : 'error';

  return { label, variant };
}

/**
 * Groups project papers against PDFish bulk query results into actionable import buckets.
 */
export function classifyPdfishQueryResults(params: {
  readonly papers: ReadonlyArray<PdfishCandidatePaperInput>;
  readonly pdfishRecords: Readonly<Record<string, PdfishRecordSummary>>;
}): PdfishClassificationResult {
  const readyToImport: PdfishClassificationItem[] = [];
  const alreadyLocal: PdfishClassificationItem[] = [];
  const unavailableInPdfish: PdfishClassificationItem[] = [];

  for (const paper of params.papers) {
    const pdfish = params.pdfishRecords[paper.paperId];
    const shortId = paper.paperId.slice(-8);

    if (paper.hasLocalPdf) {
      alreadyLocal.push({
        recordId: paper.paperId,
        shortId,
        recordTitle: paper.title,
        recordDoi: paper.doi,
        pdfishStatus: pdfish?.retrievalStatus,
        pdfishIsValid: pdfish?.isValid,
        titleMatchScore: pdfish?.titleMatchScore,
        pageCount: pdfish?.pageCount,
        fileSizeBytes: pdfish?.fileSizeBytes,
        sha256: pdfish?.sha256,
        reason: 'Record already has a verified local PDF in SLR-IDE',
      });
      continue;
    }

    if (!pdfish || pdfish.retrievalStatus === 'NOT_FOUND') {
      unavailableInPdfish.push({
        recordId: paper.paperId,
        shortId,
        recordTitle: paper.title,
        recordDoi: paper.doi,
        pdfishStatus: pdfish?.retrievalStatus,
        pdfishIsValid: false,
        reason: 'Not found in PDFish database',
      });
      continue;
    }

    if (!pdfish.isValid) {
      unavailableInPdfish.push({
        recordId: paper.paperId,
        shortId,
        recordTitle: paper.title,
        recordDoi: paper.doi,
        pdfishStatus: pdfish.retrievalStatus,
        pdfishIsValid: false,
        reason:
          pdfish.validityReason ||
          `Status '${pdfish.retrievalStatus ?? 'UNKNOWN'}' not eligible for valid PDF retrieval`,
      });
      continue;
    }

    readyToImport.push({
      recordId: paper.paperId,
      shortId,
      recordTitle: paper.title,
      recordDoi: paper.doi,
      pdfishStatus: pdfish.retrievalStatus,
      pdfishIsValid: true,
      titleMatchScore: pdfish.titleMatchScore,
      pageCount: pdfish.pageCount,
      fileSizeBytes: pdfish.fileSizeBytes,
      sha256: pdfish.sha256,
      reason: pdfish.validityReason,
    });
  }

  return {
    readyToImport,
    alreadyLocal,
    unavailableInPdfish,
  };
}
