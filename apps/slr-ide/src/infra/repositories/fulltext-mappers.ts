import type {
  FileMatchMethod,
  FilePageText,
  NotRetrievedReason,
  RetrievalEvent,
  RetrievalSource,
  RetrievalStatus,
  StoredFile,
} from '@/domain/fulltext/fulltext-rules';
import type {
  FileCheckDecisionAction,
  FileCheckDecisionRecord,
  FileCheckRecord,
  PdfCheckStatus,
} from '@/domain/fulltext/pdf-checks';
import type {
  fileCheckDecisionsTable,
  fileChecksTable,
  filesTable,
  retrievalEventsTable,
} from '../db/schema';
import { normalizeTextForQuoteMatch } from '@/domain/screening/quote-text-normalizer';
import { selectOaLocations } from '@/domain/fulltext/unpaywall-location-selection';
import type { UnpaywallCacheEntry } from '@/application/ports/fulltext-ports';

export function mapStoredFileRow(row: typeof filesTable.$inferSelect): StoredFile {
  return {
    id: row.id,
    projectId: row.projectId,
    recordId: row.recordId,
    relativePath: row.relativePath,
    fileName: row.fileName,
    fileSha256: row.fileSha256,
    sizeBytes: row.sizeBytes,
    pageCount: row.pageCount,
    matchedBy: row.matchedBy as FileMatchMethod,
    createdAt: row.createdAt,
    deletedAt: row.deletedAt ?? null,
  };
}

export interface FilePageTextDbRow {
  readonly id: string;
  readonly projectId: string;
  readonly fileId: string;
  readonly pageNumber: number;
  readonly textRaw: string;
  readonly textNorm?: string | null;
  readonly extractorVersion?: number | null;
  readonly createdAt: string;
}

export function mapFilePageTextRow(
  row: FilePageTextDbRow
): FilePageText {
  return {
    id: row.id,
    projectId: row.projectId,
    fileId: row.fileId,
    pageNumber: row.pageNumber,
    textRaw: row.textRaw,
    textNorm: normalizeTextForQuoteMatch(row.textRaw ?? ''),
    extractorVersion: row.extractorVersion ?? 1,
    createdAt: row.createdAt,
  };
}

export function mapRetrievalEventRow(
  row: typeof retrievalEventsTable.$inferSelect
): RetrievalEvent {
  return {
    id: row.id,
    projectId: row.projectId,
    recordId: row.recordId,
    status: row.status as RetrievalStatus,
    source: row.source as RetrievalSource,
    notRetrievedReason:
      (row.notRetrievedReason as NotRetrievedReason | null) ?? null,
    fileId: row.fileId,
    detailJson: row.detailJson,
    createdAt: row.createdAt,
  };
}

export function mapFileCheckRow(
  row: typeof fileChecksTable.$inferSelect
): FileCheckRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    fileId: row.fileId,
    status: row.status as PdfCheckStatus,
    reasonsJson: row.reasonsJson,
    titleSimilarity: row.titleSimilarity,
    matchedRule: row.matchedRule,
    settingsJson: row.settingsJson,
    settingsHash: row.settingsHash,
    checkedAt: row.checkedAt,
  };
}

export function mapFileCheckDecisionRow(
  row: typeof fileCheckDecisionsTable.$inferSelect
): FileCheckDecisionRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    fileId: row.fileId,
    action: row.action as FileCheckDecisionAction,
    note: row.note,
    actor: row.actor,
    createdAt: row.createdAt,
  };
}

export function mapUnpaywallCacheRow(row: {
  doi: string;
  isOa: number;
  oaUrl: string | null;
  responseJson: string | null;
}): UnpaywallCacheEntry {
  let oaStatus: 'OA_PDF' | 'OA_LANDING_ONLY' | 'CLOSED' | 'ERROR' = row.isOa ? 'OA_PDF' : 'CLOSED';
  let pdfUrl: string | null = row.oaUrl ?? null;
  let landingUrl: string | null = null;
  let title: string | null = null;
  if (row.responseJson) {
    try {
      const p = JSON.parse(row.responseJson);
      if (p.oa_locations && p.oa_locations.length > 0) {
        const sel = selectOaLocations(p);
        oaStatus = sel.oaStatus === 'OA_PDF' ? 'OA_PDF' : sel.oaStatus === 'OA_LANDING_ONLY' ? 'OA_LANDING_ONLY' : 'CLOSED';
        if (sel.chosenCandidate?.urlForPdf) pdfUrl = sel.chosenCandidate.urlForPdf;
        if (sel.landingUrl) landingUrl = sel.landingUrl;
      } else {
        if (p.oaStatus) oaStatus = p.oaStatus;
        else if (p.best_oa_location?.url_for_pdf) oaStatus = 'OA_PDF';
        else if (p.best_oa_location?.url_for_landing_page || p.best_oa_location?.url) oaStatus = 'OA_LANDING_ONLY';
        if (p.pdfUrl) pdfUrl = p.pdfUrl;
        else if (p.best_oa_location?.url_for_pdf) pdfUrl = p.best_oa_location.url_for_pdf;
        if (p.landingUrl) landingUrl = p.landingUrl;
        else if (p.best_oa_location?.url_for_landing_page) landingUrl = p.best_oa_location.url_for_landing_page;
        else if (p.best_oa_location?.url) landingUrl = p.best_oa_location.url;
      }
      if (p.title) title = p.title;
    } catch { /* ignore */ }
  }
  return { doi: row.doi, oaStatus, pdfUrl, landingUrl, title };
}
