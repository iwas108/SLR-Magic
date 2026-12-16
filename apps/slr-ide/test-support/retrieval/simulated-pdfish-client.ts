import crypto from 'node:crypto';
import type {
  PdfishBulkQueryOutcome,
  PdfishClientPort,
  PdfishConnectionTestOutcome,
  PdfishQueuePushOutcome,
  PdfishQueueSyncMode,
  PdfishRecordLookupOutcome,
  PdfishRecordMetadata,
} from '@/application/ports';

const VALID_PDF_SAMPLE = Buffer.from(
  `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj\n4 0 obj\n<< /Length 50 >>\nstream\nBT /F1 12 Tf 100 700 Td (Simulated PDFish Document Content) Tj ET\nendstream\nendobj\nxref\n0 5\n0000000000 65535 f\n0000000009 00000 n\n0000000058 00000 n\n0000000115 00000 n\n0000000189 00000 n\ntrailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n290\n%%EOF`
);

export class SimulatedPdfishClient implements PdfishClientPort {
  private readonly customRecords = new Map<string, PdfishRecordMetadata>();
  private readonly customDownloads = new Map<string, Buffer | Error>();
  private simulatedConnectionOk = true;
  private customPushOutcome: PdfishQueuePushOutcome | null = null;

  setConnectionStatus(ok: boolean): void {
    this.simulatedConnectionOk = ok;
  }

  setCustomPushOutcome(outcome: PdfishQueuePushOutcome | null): void {
    this.customPushOutcome = outcome;
  }

  setCustomRecord(recordId: string, record: PdfishRecordMetadata): void {
    this.customRecords.set(recordId, record);
  }

  setCustomDownload(recordId: string, payload: Buffer | Error): void {
    this.customDownloads.set(recordId, payload);
  }

  async testConnection(baseUrl: string): Promise<PdfishConnectionTestOutcome> {
    if (!this.simulatedConnectionOk || baseUrl.includes('offline')) {
      return { ok: false, message: `Failed to connect to ${baseUrl}` };
    }
    return { ok: true, message: `Connected to PDFish at ${baseUrl}` };
  }

  async getRecord(params: {
    readonly baseUrl: string;
    readonly recordId: string;
    readonly batchId?: string | null;
  }): Promise<PdfishRecordLookupOutcome> {
    if (this.customRecords.has(params.recordId)) {
      const rec = this.customRecords.get(params.recordId)!;
      return { status: 'FOUND', record: rec, reason: 'Custom simulated record found' };
    }
    if (params.recordId.includes('notfound') || params.recordId.includes('missing')) {
      return { status: 'NOT_FOUND', record: null, reason: 'Record not found in simulated PDFish' };
    }
    if (params.recordId.includes('error')) {
      return { status: 'ERROR', record: null, reason: 'Simulated internal server error' };
    }

    const sha = crypto.createHash('sha256').update(VALID_PDF_SAMPLE).digest('hex');
    const rec: PdfishRecordMetadata = {
      recordId: params.recordId,
      isValid: true,
      validityReason: 'Valid simulated PDF file',
      retrievalStatus: params.recordId.includes('downloaded') ? 'DOWNLOADED' : 'VERIFIED',
      batchId: params.batchId,
      title: 'Simulated Title for ' + params.recordId,
      doi: '10.1145/' + params.recordId,
      fileSizeBytes: VALID_PDF_SAMPLE.length,
      pageCount: 1,
      titleMatchScore: 95.0,
      sha256: sha,
      downloadUrl: `/api/external/pdfs/${params.recordId}/download`,
    };
    return { status: 'FOUND', record: rec, reason: 'Simulated record found' };
  }

  async queryRecords(params: {
    readonly baseUrl: string;
    readonly recordIds: readonly string[];
    readonly batchId?: string | null;
  }): Promise<PdfishBulkQueryOutcome> {
    if (params.baseUrl.includes('error')) {
      return { status: 'ERROR', records: {}, reason: 'Simulated query error' };
    }

    const records: Record<string, PdfishRecordMetadata> = {};
    const sha = crypto.createHash('sha256').update(VALID_PDF_SAMPLE).digest('hex');

    for (const id of params.recordIds) {
      if (this.customRecords.has(id)) {
        records[id] = this.customRecords.get(id)!;
      } else if (id.includes('notfound') || id.includes('missing')) {
        // Not added to records map (simulating not found)
      } else if (id.includes('failed')) {
        records[id] = {
          recordId: id,
          isValid: false,
          validityReason: "Status 'FAILED' not eligible for valid PDF retrieval",
          retrievalStatus: 'FAILED',
          sha256: '',
        };
      } else {
        records[id] = {
          recordId: id,
          isValid: true,
          validityReason: 'Valid simulated PDF file',
          retrievalStatus: id.includes('downloaded') ? 'DOWNLOADED' : 'VERIFIED',
          batchId: params.batchId,
          title: 'Simulated Paper ' + id,
          doi: '10.1000/' + id,
          fileSizeBytes: VALID_PDF_SAMPLE.length,
          pageCount: 1,
          titleMatchScore: 92.0,
          sha256: sha,
          downloadUrl: `/api/external/pdfs/${id}/download`,
        };
      }
    }

    return { status: 'SUCCESS', records };
  }

  async downloadPdf(params: {
    readonly baseUrl: string;
    readonly recordId: string;
    readonly batchId?: string | null;
    readonly expectedSha256?: string | null;
  }): Promise<Buffer> {
    if (this.customDownloads.has(params.recordId)) {
      const res = this.customDownloads.get(params.recordId)!;
      if (res instanceof Error) throw res;
      return res;
    }
    if (params.recordId.includes('corrupt') || params.recordId.includes('invalid-header')) {
      return Buffer.from('NOT A VALID PDF');
    }
    if (params.recordId.includes('download-error')) {
      throw new Error(`Simulated download error for ${params.recordId}`);
    }
    return VALID_PDF_SAMPLE;
  }

  async pushQueueCsv(params: {
    readonly baseUrl: string;
    readonly csvContent: string;
    readonly fileName: string;
    readonly uniqueFolderId: string;
    readonly syncMode: PdfishQueueSyncMode;
  }): Promise<PdfishQueuePushOutcome> {
    if (this.customPushOutcome) {
      return this.customPushOutcome;
    }
    if (!this.simulatedConnectionOk || params.baseUrl.includes('offline')) {
      return { status: 'ERROR', reason: `Failed to connect to ${params.baseUrl}` };
    }
    if (params.uniqueFolderId.includes('conflict')) {
      return {
        status: 'ERROR',
        httpStatus: 409,
        reason: 'Acquisition worker is currently active for this batch. Stop it before importing a new queue.',
      };
    }
    const lines = params.csvContent.trim().split(/\r?\n/).filter(Boolean);
    const rowCount = Math.max(0, lines.length - 1);
    const batchId = `batch_${params.uniqueFolderId}`;
    return {
      status: 'SUCCESS',
      batchId,
      uniqueFolderId: params.uniqueFolderId,
      totalRecords: rowCount,
      batchUrl: `/?batch_id=${encodeURIComponent(batchId)}`,
      summary: {
        receivedRows: rowCount,
        insertedCount: rowCount,
        updatedCount: 0,
        preservedExistingPdfCount: 0,
        prunedStaleSoughtCount: 0,
        skippedInvalidDoiCount: 0,
        soughtReadyCount: rowCount,
        alreadyVerifiedOnDiskCount: 0,
      },
    };
  }
}
