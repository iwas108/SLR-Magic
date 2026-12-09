import crypto from 'node:crypto';
import type {
  PdfishBulkQueryOutcome,
  PdfishConnectionTestOutcome,
  PdfishQueuePushOutcome,
  PdfishQueueSyncMode,
  PdfishRecordLookupOutcome,
  PdfishRecordSummary,
} from '@/lib/pdfish/pdfish-grouping';

export const DEFAULT_MAX_PDF_DOWNLOAD_BYTES = 250 * 1024 * 1024; // 250 MB (matches PDFish app limit)
const DOWNLOAD_TIMEOUT_MS = 60_000;
const CONNECTION_TIMEOUT_MS = 5_000;
const RECORD_TIMEOUT_MS = 15_000;
const QUERY_TIMEOUT_MS = 30_000;
const PUSH_QUEUE_TIMEOUT_MS = 30_000;

interface RawPdfishRecord {
  record_id: string;
  is_valid: boolean;
  validity_reason?: string;
  retrieval_status?: string;
  batch_id?: string | null;
  title?: string;
  doi?: string;
  file_size_bytes?: number;
  page_count?: number;
  title_match_score?: number | null;
  verification_note?: string | null;
  is_compressed?: boolean;
  sha256?: string;
  download_url?: string;
}

interface RawPushQueueResponse {
  success?: boolean;
  error?: string;
  batch_url?: string;
  batch?: {
    batch_id?: string;
    unique_folder_id?: string;
    total_records?: number;
  };
  summary?: {
    received_rows?: number;
    inserted_count?: number;
    updated_count?: number;
    preserved_existing_pdf_count?: number;
    pruned_stale_sought_count?: number;
    skipped_invalid_doi_count?: number;
    sought_ready_count?: number;
    already_verified_on_disk_count?: number;
  };
}

function mapRawPdfishRecord(raw: RawPdfishRecord): PdfishRecordSummary {
  return {
    recordId: raw.record_id,
    isValid: Boolean(raw.is_valid),
    validityReason: raw.validity_reason,
    retrievalStatus: raw.retrieval_status,
    batchId: raw.batch_id,
    title: raw.title,
    doi: raw.doi,
    fileSizeBytes: raw.file_size_bytes,
    pageCount: raw.page_count,
    titleMatchScore: raw.title_match_score,
    verificationNote: raw.verification_note,
    isCompressed: raw.is_compressed,
    sha256: raw.sha256,
    downloadUrl: raw.download_url,
  };
}

function mapPushQueueResponse(data: RawPushQueueResponse, fallbackFolderId: string): PdfishQueuePushOutcome {
  const uniqueFolderId = data.batch?.unique_folder_id ?? fallbackFolderId;
  const batchId = data.batch?.batch_id ?? `batch_${uniqueFolderId}`;
  const s = data.summary ?? {};
  return {
    status: 'SUCCESS',
    batchId,
    uniqueFolderId,
    totalRecords: data.batch?.total_records ?? s.sought_ready_count ?? 0,
    batchUrl: data.batch_url ?? `/?batch_id=${encodeURIComponent(batchId)}`,
    summary: {
      receivedRows: s.received_rows ?? 0,
      insertedCount: s.inserted_count ?? 0,
      updatedCount: s.updated_count ?? 0,
      preservedExistingPdfCount: s.preserved_existing_pdf_count ?? 0,
      prunedStaleSoughtCount: s.pruned_stale_sought_count ?? 0,
      skippedInvalidDoiCount: s.skipped_invalid_doi_count ?? 0,
      soughtReadyCount: s.sought_ready_count ?? 0,
      alreadyVerifiedOnDiskCount: s.already_verified_on_disk_count ?? 0,
    },
  };
}

export type FetchLike = typeof fetch;

/**
 * HTTP client for communicating with a standalone PDFish server instance.
 */
export class HttpPdfishClient {
  private readonly fetchImpl: FetchLike;

  constructor(fetchImpl: FetchLike = globalThis.fetch) {
    this.fetchImpl = fetchImpl;
  }

  async testConnection(baseUrl: string): Promise<PdfishConnectionTestOutcome> {
    const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      return { ok: false, message: 'PDFish is not configured. Configure the PDFish host URL in Settings.' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CONNECTION_TIMEOUT_MS);
    try {
      const res = await this.fetchImpl(`${cleanUrl}/api/external/pdfs?limit=1`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        return { ok: false, message: `PDFish returned HTTP ${res.status}: ${res.statusText}` };
      }
      const data = (await res.json()) as { success?: boolean; total?: number };
      const total = typeof data.total === 'number' ? data.total : 0;
      return {
        ok: true,
        message: `Connected to PDFish (${total} valid PDF${total === 1 ? '' : 's'} available)`,
      };
    } catch (err) {
      if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
        return { ok: false, message: `Connection timed out after 5s to ${cleanUrl}` };
      }
      return { ok: false, message: err instanceof Error ? err.message : 'Connection failed' };
    } finally {
      clearTimeout(timer);
    }
  }

  async getRecord(params: {
    readonly baseUrl: string;
    readonly recordId: string;
    readonly batchId?: string | null;
  }): Promise<PdfishRecordLookupOutcome> {
    const cleanUrl = params.baseUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      return {
        status: 'ERROR',
        record: null,
        reason: 'PDFish is not configured. Configure the PDFish host URL in Settings.',
      };
    }
    const query = params.batchId ? `?batch_id=${encodeURIComponent(params.batchId)}` : '';
    const url = `${cleanUrl}/api/external/pdfs/${encodeURIComponent(params.recordId)}${query}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RECORD_TIMEOUT_MS);
    try {
      const res = await this.fetchImpl(url, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.status === 404) {
        return {
          status: 'NOT_FOUND',
          record: null,
          reason: `Record '${params.recordId}' not found in PDFish`,
          httpStatus: 404,
        };
      }
      if (!res.ok) {
        return {
          status: 'ERROR',
          record: null,
          reason: `PDFish returned HTTP ${res.status}`,
          httpStatus: res.status,
        };
      }
      const data = (await res.json()) as { success: boolean; record?: RawPdfishRecord };
      if (!data.record) {
        return { status: 'NOT_FOUND', record: null, reason: 'Empty record in PDFish response', httpStatus: 200 };
      }
      return {
        status: 'FOUND',
        record: mapRawPdfishRecord(data.record),
        reason: 'Record found in PDFish',
        httpStatus: 200,
      };
    } catch (e) {
      if (e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError')) {
        return { status: 'ERROR', record: null, reason: `PDFish record lookup timed out after 15s (${cleanUrl})` };
      }
      return { status: 'ERROR', record: null, reason: e instanceof Error ? e.message : 'Network error' };
    } finally {
      clearTimeout(timer);
    }
  }

  async queryRecords(params: {
    readonly baseUrl: string;
    readonly recordIds: readonly string[];
    readonly batchId?: string | null;
  }): Promise<PdfishBulkQueryOutcome> {
    const cleanUrl = params.baseUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      return {
        status: 'ERROR',
        records: {},
        reason: 'PDFish is not configured. Configure the PDFish host URL in Settings.',
      };
    }
    const recordsMap: Record<string, PdfishRecordSummary> = {};
    const CHUNK_SIZE = 500;

    for (let i = 0; i < params.recordIds.length; i += CHUNK_SIZE) {
      const chunk = params.recordIds.slice(i, i + CHUNK_SIZE);
      const payload: { record_ids: readonly string[]; batch_id?: string | null } = {
        record_ids: chunk,
      };
      if (params.batchId) payload.batch_id = params.batchId;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), QUERY_TIMEOUT_MS);
      try {
        const res = await this.fetchImpl(`${cleanUrl}/api/external/pdfs/query`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (!res.ok) {
          return {
            status: 'ERROR',
            records: recordsMap,
            reason: `PDFish returned HTTP ${res.status}`,
            httpStatus: res.status,
          };
        }

        const data = (await res.json()) as { success: boolean; records?: Record<string, RawPdfishRecord> };
        if (data.records) {
          for (const [id, r] of Object.entries(data.records)) {
            recordsMap[id] = mapRawPdfishRecord(r);
          }
        }
      } catch (e) {
        if (e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError')) {
          return {
            status: 'ERROR',
            records: recordsMap,
            reason: `PDFish query timed out after 30s (${cleanUrl})`,
          };
        }
        return {
          status: 'ERROR',
          records: recordsMap,
          reason: e instanceof Error ? e.message : 'PDFish query network error',
        };
      } finally {
        clearTimeout(timer);
      }
    }

    return { status: 'SUCCESS', records: recordsMap };
  }

  async downloadPdf(params: {
    readonly baseUrl: string;
    readonly recordId: string;
    readonly batchId?: string | null;
    readonly expectedSha256?: string | null;
    readonly maxDownloadBytes?: number;
  }): Promise<Buffer> {
    const cleanUrl = params.baseUrl.trim().replace(/\/+$/, '');
    const query = params.batchId ? `?batch_id=${encodeURIComponent(params.batchId)}` : '';
    const url = `${cleanUrl}/api/external/pdfs/${encodeURIComponent(params.recordId)}/download${query}`;
    const maxBytes =
      typeof params.maxDownloadBytes === 'number' && params.maxDownloadBytes > 0
        ? params.maxDownloadBytes
        : DEFAULT_MAX_PDF_DOWNLOAD_BYTES;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);

    try {
      const res = await this.fetchImpl(url, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`Failed to download PDF for ${params.recordId}: HTTP ${res.status}`);
      }

      const cl = res.headers.get('content-length');
      if (cl) {
        const declared = Number.parseInt(cl, 10);
        if (!Number.isNaN(declared) && declared > maxBytes) {
          throw new Error(`PDF exceeds download limit (${declared} bytes > ${maxBytes} bytes)`);
        }
      }

      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > maxBytes) {
        throw new Error(`PDF exceeds download limit (${bytes.length} bytes > ${maxBytes} bytes)`);
      }

      if (
        bytes.length < 5 ||
        bytes[0] !== 0x25 ||
        bytes[1] !== 0x50 ||
        bytes[2] !== 0x44 ||
        bytes[3] !== 0x46 ||
        bytes[4] !== 0x2d
      ) {
        throw new Error('Downloaded content is not a valid PDF (missing %PDF- header)');
      }

      const headerSha = res.headers.get('x-file-sha256');
      const targetSha = params.expectedSha256 || headerSha;
      if (targetSha) {
        const actualSha = crypto.createHash('sha256').update(bytes).digest('hex');
        if (actualSha.toLowerCase() !== targetSha.toLowerCase()) {
          throw new Error(`SHA-256 integrity check failed (expected ${targetSha}, got ${actualSha})`);
        }
      }

      return bytes;
    } finally {
      clearTimeout(timer);
    }
  }

  async pushQueueCsv(params: {
    readonly baseUrl: string;
    readonly csvContent: string;
    readonly fileName: string;
    readonly uniqueFolderId: string;
    readonly syncMode: PdfishQueueSyncMode;
  }): Promise<PdfishQueuePushOutcome> {
    const cleanUrl = params.baseUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      return { status: 'ERROR', reason: 'PDFish is not configured. Configure the PDFish host URL in Settings.' };
    }
    const formData = new FormData();
    formData.append('csv_file', new Blob([params.csvContent], { type: 'text/csv; charset=utf-8' }), params.fileName);
    formData.append('unique_folder_id', params.uniqueFolderId);
    formData.append('sync_mode', params.syncMode);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PUSH_QUEUE_TIMEOUT_MS);
    try {
      const res = await this.fetchImpl(`${cleanUrl}/api/external/queue/import`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: formData,
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as RawPushQueueResponse;
      if (res.status === 404) {
        return {
          status: 'ERROR',
          httpStatus: 404,
          reason: 'PDFish server does not support /api/external/queue/import yet. Update PDFish or export the CSV file manually.',
        };
      }
      if (!res.ok) {
        return {
          status: 'ERROR',
          httpStatus: res.status,
          reason: data.error || `PDFish returned HTTP ${res.status}: ${res.statusText}`,
        };
      }
      return mapPushQueueResponse(data, params.uniqueFolderId);
    } catch (err) {
      if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
        return { status: 'ERROR', reason: `Queue push timed out after 30s to ${cleanUrl}` };
      }
      return { status: 'ERROR', reason: err instanceof Error ? err.message : 'Queue push failed' };
    } finally {
      clearTimeout(timer);
    }
  }
}

export const pdfishClient = new HttpPdfishClient();
