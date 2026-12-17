import crypto from 'node:crypto';
import {
  PDFISH_MAX_FILE_SIZE_MB,
  isPdfHeaderValid,
} from '@slr-magic/contracts';
import { readResponseBytesWithCap } from '../http/stream-byte-cap';
import type {
  PdfishBulkQueryOutcome,
  PdfishClientPort,
  PdfishConnectionTestOutcome,
  PdfishQueuePushOutcome,
  PdfishQueueSyncMode,
  PdfishRecordLookupOutcome,
  PdfishRecordMetadata,
} from '@/application/ports';

const DEFAULT_TIMEOUT_MS = 30_000;
const CONNECTION_TIMEOUT_MS = 5_000;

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

function mapRawPdfishRecord(raw: RawPdfishRecord): PdfishRecordMetadata {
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

interface RawPushQueueResponse {
  success?: boolean;
  error?: string;
  batch_url?: string;
  batch?: { batch_id?: string; unique_folder_id?: string; total_records?: number };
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

function mapPushQueueResponse(
  data: RawPushQueueResponse,
  fallbackFolderId: string
): PdfishQueuePushOutcome {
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

export interface HttpPdfishClientOptions {
  readonly fetchFn?: typeof fetch;
  readonly timeoutMs?: number;
  readonly maxFileSizeMb?: number;
}

export class HttpPdfishClient implements PdfishClientPort {
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxBytes: number;

  constructor(options?: HttpPdfishClientOptions) {
    this.fetchFn = options?.fetchFn ?? fetch;
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const clampedMb = Math.min(
      Math.max(1, options?.maxFileSizeMb ?? PDFISH_MAX_FILE_SIZE_MB),
      PDFISH_MAX_FILE_SIZE_MB
    );
    this.maxBytes = clampedMb * 1024 * 1024;
  }

  private async fetchAborted(
    url: string,
    init: RequestInit,
    timeoutMs: number = this.timeoutMs
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await this.fetchFn(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async testConnection(baseUrl: string): Promise<PdfishConnectionTestOutcome> {
    const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      return { ok: false, message: 'PDFish is not configured. Configure the PDFish host URL in Settings.' };
    }
    try {
      const res = await this.fetchAborted(
        `${cleanUrl}/api/external/pdfs?limit=1`,
        { headers: { Accept: 'application/json' } },
        CONNECTION_TIMEOUT_MS
      );
      if (!res.ok) return { ok: false, message: `PDFish returned HTTP ${res.status}: ${res.statusText}` };
      const data = (await res.json()) as { success?: boolean; total?: number };
      const total = typeof data.total === 'number' ? data.total : 0;
      return { ok: true, message: `Connected to PDFish (${total} valid PDF${total === 1 ? '' : 's'} available)` };
    } catch (err) {
      if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
        return { ok: false, message: `Connection timed out after 5s to ${cleanUrl}` };
      }
      return { ok: false, message: err instanceof Error ? err.message : 'Connection failed' };
    }
  }

  async getRecord(params: {
    readonly baseUrl: string;
    readonly recordId: string;
    readonly batchId?: string | null;
  }): Promise<PdfishRecordLookupOutcome> {
    const cleanUrl = params.baseUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      return { status: 'ERROR', record: null, reason: 'PDFish is not configured. Configure the PDFish host URL in Settings.' };
    }
    const query = params.batchId ? `?batch_id=${encodeURIComponent(params.batchId)}` : '';
    const url = `${cleanUrl}/api/external/pdfs/${encodeURIComponent(params.recordId)}${query}`;
    try {
      const res = await this.fetchAborted(url, { headers: { Accept: 'application/json' } });
      if (res.status === 404) {
        return { status: 'NOT_FOUND', record: null, reason: `Record '${params.recordId}' not found in PDFish`, httpStatus: 404 };
      }
      if (!res.ok) {
        return { status: 'ERROR', record: null, reason: `PDFish returned HTTP ${res.status}`, httpStatus: res.status };
      }
      const data = (await res.json()) as { success: boolean; record: RawPdfishRecord };
      if (!data.record) {
        return { status: 'NOT_FOUND', record: null, reason: 'Empty record in PDFish response', httpStatus: 200 };
      }
      return { status: 'FOUND', record: mapRawPdfishRecord(data.record), reason: 'Record found in PDFish', httpStatus: 200 };
    } catch (e) {
      return { status: 'ERROR', record: null, reason: e instanceof Error ? e.message : 'Network error' };
    }
  }

  async queryRecords(params: {
    readonly baseUrl: string;
    readonly recordIds: readonly string[];
    readonly batchId?: string | null;
  }): Promise<PdfishBulkQueryOutcome> {
    const cleanUrl = params.baseUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) throw new Error('PDFish is not configured. Configure the PDFish host URL in Settings.');
    const recordsMap: Record<string, PdfishRecordMetadata> = {};
    const CHUNK_SIZE = 500;

    for (let i = 0; i < params.recordIds.length; i += CHUNK_SIZE) {
      const payload: { record_ids: readonly string[]; batch_id?: string | null } = {
        record_ids: params.recordIds.slice(i, i + CHUNK_SIZE),
      };
      if (params.batchId) payload.batch_id = params.batchId;

      const res = await this.fetchAborted(`${cleanUrl}/api/external/pdfs/query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        return { status: 'ERROR', records: recordsMap, reason: `PDFish returned HTTP ${res.status}`, httpStatus: res.status };
      }
      const data = (await res.json()) as { success: boolean; records: Record<string, RawPdfishRecord> };
      for (const [id, r] of Object.entries(data.records ?? {})) {
        recordsMap[id] = mapRawPdfishRecord(r);
      }
    }
    return { status: 'SUCCESS', records: recordsMap };
  }

  async downloadPdf(params: {
    readonly baseUrl: string;
    readonly recordId: string;
    readonly batchId?: string | null;
    readonly expectedSha256?: string | null;
  }): Promise<Buffer> {
    const cleanUrl = params.baseUrl.replace(/\/+$/, '');
    const query = params.batchId ? `?batch_id=${encodeURIComponent(params.batchId)}` : '';
    const url = `${cleanUrl}/api/external/pdfs/${encodeURIComponent(params.recordId)}/download${query}`;
    const res = await this.fetchAborted(url, {}, Math.max(this.timeoutMs, 60_000));
    if (!res.ok) throw new Error(`Failed to download PDF for ${params.recordId}: HTTP ${res.status}`);

    const cl = res.headers.get('content-length');
    if (cl) {
      const declared = parseInt(cl, 10);
      if (!isNaN(declared) && declared > this.maxBytes) {
        throw new Error(`PDF exceeds ${this.maxBytes} B cap (${declared} bytes)`);
      }
    }
    const bytes = await readResponseBytesWithCap(res, this.maxBytes, 'PDF');
    if (!isPdfHeaderValid(bytes)) {
      throw new Error('Downloaded content is not a valid PDF (missing %PDF- header)');
    }
    const targetSha = params.expectedSha256 || res.headers.get('x-file-sha256');
    if (targetSha) {
      const actualSha = crypto.createHash('sha256').update(bytes).digest('hex');
      if (actualSha.toLowerCase() !== targetSha.toLowerCase()) {
        throw new Error(`SHA-256 integrity check failed (expected ${targetSha}, got ${actualSha})`);
      }
    }
    return bytes;
  }

  async pushQueueCsv(params: {
    readonly baseUrl: string;
    readonly csvContent: string;
    readonly fileName: string;
    readonly uniqueFolderId: string;
    readonly syncMode: PdfishQueueSyncMode;
  }): Promise<PdfishQueuePushOutcome> {
    const cleanUrl = params.baseUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) return { status: 'ERROR', reason: 'PDFish is not configured. Configure the PDFish host URL in Settings.' };
    const formData = new FormData();
    formData.append('csv_file', new Blob([params.csvContent], { type: 'text/csv; charset=utf-8' }), params.fileName);
    formData.append('unique_folder_id', params.uniqueFolderId);
    formData.append('sync_mode', params.syncMode);
    try {
      const res = await this.fetchAborted(`${cleanUrl}/api/external/queue/import`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as RawPushQueueResponse;
      if (res.status === 404) {
        return { status: 'ERROR', httpStatus: 404, reason: 'PDFish server does not support /api/external/queue/import yet. Update PDFish or export the CSV file manually.' };
      }
      if (!res.ok) {
        return { status: 'ERROR', httpStatus: res.status, reason: data.error || `PDFish returned HTTP ${res.status}: ${res.statusText}` };
      }
      return mapPushQueueResponse(data, params.uniqueFolderId);
    } catch (err) {
      if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
        return { status: 'ERROR', reason: `Queue push timed out after ${Math.round(this.timeoutMs / 1000)}s to ${cleanUrl}` };
      }
      return { status: 'ERROR', reason: err instanceof Error ? err.message : 'Queue push failed' };
    }
  }
}
