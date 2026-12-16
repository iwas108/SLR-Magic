export interface PdfishRecordSummary {
  readonly recordId: string;
  readonly isValid: boolean;
  readonly validityReason?: string;
  readonly retrievalStatus?: string;
  readonly title?: string;
  readonly doi?: string;
  readonly fileSizeBytes?: number;
  readonly pageCount?: number;
  readonly titleMatchScore?: number | null;
  readonly verificationNote?: string | null;
  readonly sha256?: string;
  readonly downloadUrl?: string;
}

export interface PdfishSoughtRecordInput {
  readonly id: string;
  readonly title: string;
  readonly doi?: string | null;
}

export interface PdfishRecordStateInput {
  readonly status: 'SOUGHT' | 'RETRIEVED' | 'NOT_RETRIEVED';
  readonly notRetrievedReason?: string | null;
  readonly activeFile?: {
    readonly id: string;
    readonly fileName: string;
    readonly fileSha256?: string;
    readonly isMissingOnDisk?: boolean;
    readonly checksPassed?: boolean;
  } | null;
}

export interface PdfishClassificationItem {
  readonly recordId: string;
  readonly shortId: string;
  readonly recordTitle: string;
  readonly recordDoi?: string | null;
  readonly pdfishStatus?: string;
  readonly titleMatchScore?: number | null;
  readonly pageCount?: number;
  readonly fileSizeBytes?: number;
  readonly sha256?: string;
  readonly reason?: string;
}

export interface PdfishClassificationResult {
  readonly readyToAttach: ReadonlyArray<PdfishClassificationItem>;
  readonly alreadyVerifiedOnDisk: ReadonlyArray<PdfishClassificationItem>;
  readonly unavailableInPdfish: ReadonlyArray<PdfishClassificationItem>;
}

export function validatePdfishBaseUrl(rawUrl: string | null | undefined): { ok: true; url: string } | { ok: false; error: string } {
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
}): { label: string; badgeClass: 'success' | 'error' } {
  const raw = record.retrievalStatus ?? (record.isValid ? 'VERIFIED' : 'UNAVAILABLE');
  const formatted =
    raw === 'VERIFIED'
      ? 'Verified'
      : raw === 'DOWNLOADED'
        ? 'Downloaded'
        : raw === 'FAILED'
          ? 'Failed'
          : raw === 'CORRUPT'
            ? 'Corrupt'
            : raw;
  return {
    label: formatted,
    badgeClass: record.isValid ? 'success' : 'error',
  };
}

export function doesRecordNeedVerifiedFile(state: PdfishRecordStateInput | undefined): boolean {
  if (!state) return true;
  if (state.status !== 'RETRIEVED') return true;
  if (!state.activeFile) return true;
  if (state.activeFile.isMissingOnDisk) return true;
  if (state.activeFile.checksPassed === false) return true;
  return false;
}

export function classifyPdfishQueryResults(params: {
  readonly soughtRecords: ReadonlyArray<PdfishSoughtRecordInput>;
  readonly effectiveStates: ReadonlyMap<string, PdfishRecordStateInput>;
  readonly pdfishRecords: Readonly<Record<string, PdfishRecordSummary>>;
}): PdfishClassificationResult {
  const readyToAttach: PdfishClassificationItem[] = [];
  const alreadyVerifiedOnDisk: PdfishClassificationItem[] = [];
  const unavailableInPdfish: PdfishClassificationItem[] = [];

  for (const record of params.soughtRecords) {
    const state = params.effectiveStates.get(record.id);
    const pdfish = params.pdfishRecords[record.id];
    const shortId = record.id.slice(-8);

    const needsFile = doesRecordNeedVerifiedFile(state);

    if (!needsFile) {
      if (pdfish && pdfish.isValid) {
        alreadyVerifiedOnDisk.push({
          recordId: record.id,
          shortId,
          recordTitle: record.title,
          recordDoi: record.doi,
          pdfishStatus: pdfish.retrievalStatus,
          titleMatchScore: pdfish.titleMatchScore,
          pageCount: pdfish.pageCount,
          fileSizeBytes: pdfish.fileSizeBytes,
          sha256: pdfish.sha256,
          reason: 'Record already has a verified file in SLR Magic',
        });
      }
      continue;
    }

    if (!pdfish) {
      unavailableInPdfish.push({
        recordId: record.id,
        shortId,
        recordTitle: record.title,
        recordDoi: record.doi,
        reason: 'Not found in PDFish database',
      });
      continue;
    }

    if (!pdfish.isValid) {
      unavailableInPdfish.push({
        recordId: record.id,
        shortId,
        recordTitle: record.title,
        recordDoi: record.doi,
        pdfishStatus: pdfish.retrievalStatus,
        reason: pdfish.validityReason || `Status '${pdfish.retrievalStatus ?? 'UNKNOWN'}' not eligible for valid PDF retrieval`,
      });
      continue;
    }

    readyToAttach.push({
      recordId: record.id,
      shortId,
      recordTitle: record.title,
      recordDoi: record.doi,
      pdfishStatus: pdfish.retrievalStatus,
      titleMatchScore: pdfish.titleMatchScore,
      pageCount: pdfish.pageCount,
      fileSizeBytes: pdfish.fileSizeBytes,
      sha256: pdfish.sha256,
      reason: pdfish.validityReason,
    });
  }

  return {
    readyToAttach,
    alreadyVerifiedOnDisk,
    unavailableInPdfish,
  };
}
