import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  buildPdfishQueueCsv,
  deriveDefaultPdfishFolderId,
  extractPdfishDoi,
  validatePdfishFolderId,
} from '@/lib/pdfish/pdfish-csv';
import {
  classifyPdfishQueryResults,
  formatPdfishRecordChip,
  formatPdfishStatusChip,
  validatePdfishBaseUrl,
} from '@/lib/pdfish/pdfish-grouping';
import { HttpPdfishClient } from '@/lib/services/pdfish-client';

describe('pdfish-grouping & URL validation', () => {
  it('validates and normalizes HTTP/HTTPS PDFish URLs', () => {
    expect(validatePdfishBaseUrl('http://localhost:5000/')).toEqual({
      ok: true,
      url: 'http://localhost:5000',
    });
    expect(validatePdfishBaseUrl('https://pdfish.lab.edu/subpath///')).toEqual({
      ok: true,
      url: 'https://pdfish.lab.edu/subpath',
    });
    expect(validatePdfishBaseUrl('')).toEqual({
      ok: false,
      error: 'PDFish Base URL or IP is required.',
    });
    expect(validatePdfishBaseUrl('ftp://localhost:5000').ok).toBe(false);
    expect(validatePdfishBaseUrl('localhost:5000').ok).toBe(false);
  });

  it('formats status and record chips accurately', () => {
    expect(formatPdfishStatusChip(false, 'http://localhost:5000')).toBe('PDFish: off');
    expect(formatPdfishStatusChip(true, '')).toBe('PDFish: on · not configured');
    expect(formatPdfishStatusChip(true, 'http://localhost:5000')).toBe('PDFish: on · localhost:5000');

    expect(formatPdfishRecordChip({ isValid: true, retrievalStatus: 'VERIFIED' })).toEqual({
      label: 'Verified',
      variant: 'success',
    });
    expect(formatPdfishRecordChip({ isValid: true, retrievalStatus: 'NEEDS_REVIEW' })).toEqual({
      label: 'Needs Review',
      variant: 'warning',
    });
    expect(formatPdfishRecordChip({ isValid: false, retrievalStatus: 'FAILED' })).toEqual({
      label: 'Failed',
      variant: 'error',
    });
  });

  it('classifies query results into readyToImport, alreadyLocal, and unavailableInPdfish', () => {
    const result = classifyPdfishQueryResults({
      papers: [
        { paperId: 'P1', title: 'Ready Paper', doi: '10.1109/1', hasLocalPdf: false },
        { paperId: 'P2', title: 'Local Paper', doi: '10.1109/2', hasLocalPdf: true },
        { paperId: 'P3', title: 'Missing In Pdfish', doi: '10.1109/3', hasLocalPdf: false },
        { paperId: 'P4', title: 'Invalid In Pdfish', doi: '10.1109/4', hasLocalPdf: false },
      ],
      pdfishRecords: {
        P1: {
          recordId: 'P1',
          isValid: true,
          retrievalStatus: 'VERIFIED',
          pageCount: 12,
          fileSizeBytes: 102400,
          sha256: 'abc',
        },
        P2: {
          recordId: 'P2',
          isValid: true,
          retrievalStatus: 'VERIFIED',
        },
        P4: {
          recordId: 'P4',
          isValid: false,
          retrievalStatus: 'FAILED',
          validityReason: '403 Forbidden',
        },
      },
    });

    expect(result.readyToImport.map((r) => r.recordId)).toEqual(['P1']);
    expect(result.alreadyLocal.map((r) => r.recordId)).toEqual(['P2']);
    expect(result.unavailableInPdfish.map((r) => ({ id: r.recordId, reason: r.reason }))).toEqual([
      { id: 'P3', reason: 'Not found in PDFish database' },
      { id: 'P4', reason: '403 Forbidden' },
    ]);
  });
});

describe('pdfish-csv queue export', () => {
  it('validates folder IDs and derives defaults cleanly', () => {
    expect(validatePdfishFolderId('my_batch-01')).toEqual({ ok: true, folderId: 'my_batch-01' });
    expect(validatePdfishFolderId('bad/path').ok).toBe(false);
    expect(validatePdfishFolderId('a'.repeat(101)).ok).toBe(false);

    expect(
      deriveDefaultPdfishFolderId({
        configuredBatchId: 'batch_dt_study_01',
        projectName: 'Ignored Name',
        projectId: 'proj-123',
      })
    ).toBe('dt_study_01');
    expect(
      deriveDefaultPdfishFolderId({
        configuredBatchId: null,
        projectName: 'Resource-Constrained Predictive DT',
        projectId: 'proj-123',
      })
    ).toBe('resource-constrained_predictive_dt');
  });

  it('normalizes DOIs, escapes RFC 4180 CSV cells, maps Source->venue, and sorts descending by year', () => {
    expect(extractPdfishDoi(null, 'https://doi.org/10.1109/ACCESS.2024.12345')).toBe(
      '10.1109/access.2024.12345'
    );
    expect(extractPdfishDoi(null, 'doi:10.1016/j.future.2023.01.002.')).toBe(
      '10.1016/j.future.2023.01.002'
    );

    const built = buildPdfishQueueCsv([
      {
        recordId: 'P_2022',
        retrievalStatus: 'SOUGHT',
        doi: 'https://doi.org/10.1109/TEST.2022.1',
        title: 'Digital Twin, "Edge"\nSurvey',
        authors: 'Alice Smith; Bob Jones',
        year: 2022,
        venue: 'IEEE Access',
      },
      {
        recordId: 'P_2024',
        retrievalStatus: 'SOUGHT',
        doi: '10.1016/j.comp.2024.99',
        title: 'Predictive Maintenance',
        authors: '["Doe, Jane", "Lee, Tom"]',
        year: 2024,
        venue: 'Computers in Industry',
      },
      {
        recordId: 'P_LOCAL',
        retrievalStatus: 'RETRIEVED',
        doi: '10.1007/already.local',
        title: 'Already Retrieved',
        year: 2025,
      },
      {
        recordId: 'P_NODOI',
        retrievalStatus: 'SOUGHT',
        doi: 'invalid-doi',
        title: 'No DOI Paper',
        year: 2024,
      },
    ]);

    expect(built.exportableCount).toBe(2);
    expect(built.missingDoiPendingCount).toBe(1);

    const lines = built.csv.split('\r\n').filter(Boolean);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      'record_id,doi,doi_link,title,first_author,year,venue,stage1_decision_date,retrieval_status,last_attempt'
    );
    expect(lines[1]).toContain('P_2024,10.1016/j.comp.2024.99,https://doi.org/10.1016/j.comp.2024.99');
    expect(lines[1]).toContain('"Doe, Jane",2024,Computers in Industry,,SOUGHT,');
    expect(lines[2]).toContain('P_2022,10.1109/test.2022.1');
    expect(lines[2]).toContain('"Digital Twin, ""Edge"" Survey",Alice Smith,2022,IEEE Access,,SOUGHT,');
  });
});

describe('HttpPdfishClient', () => {
  it('chunks queryRecords requests into batches of 500 IDs', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { record_ids: string[] };
      const records: Record<string, unknown> = {};
      for (const id of parsed.record_ids) {
        records[id] = { record_id: id, is_valid: true, retrieval_status: 'VERIFIED' };
      }
      return new Response(JSON.stringify({ success: true, records }), { status: 200 });
    });

    const client = new HttpPdfishClient(fetchMock as unknown as typeof fetch);
    const ids = Array.from({ length: 501 }, (_, i) => `P_${i}`);
    const res = await client.queryRecords({
      baseUrl: 'http://localhost:5000/',
      recordIds: ids,
      batchId: 'batch_demo',
    });

    expect(res.status).toBe('SUCCESS');
    expect(Object.keys(res.records)).toHaveLength(501);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('verifies %PDF- magic header, SHA-256 checksum, and size cap on downloadPdf', async () => {
    const validPdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF', 'utf8');
    const validSha = crypto.createHash('sha256').update(validPdf).digest('hex');

    const okFetch = vi.fn(async () => {
      return new Response(validPdf, {
        status: 200,
        headers: {
          'content-length': String(validPdf.length),
          'x-file-sha256': validSha,
        },
      });
    });

    const clientOk = new HttpPdfishClient(okFetch as unknown as typeof fetch);
    const downloaded = await clientOk.downloadPdf({
      baseUrl: 'http://localhost:5000',
      recordId: 'P1',
      expectedSha256: validSha,
    });
    expect(downloaded.equals(validPdf)).toBe(true);

    // Rejects non-PDF bytes
    const htmlFetch = vi.fn(async () => new Response('<html>Error</html>', { status: 200 }));
    const clientHtml = new HttpPdfishClient(htmlFetch as unknown as typeof fetch);
    await expect(
      clientHtml.downloadPdf({ baseUrl: 'http://localhost:5000', recordId: 'P1' })
    ).rejects.toThrow('missing %PDF- header');

    // Rejects SHA-256 mismatch
    const clientBadSha = new HttpPdfishClient(okFetch as unknown as typeof fetch);
    await expect(
      clientBadSha.downloadPdf({
        baseUrl: 'http://localhost:5000',
        recordId: 'P1',
        expectedSha256: '0'.repeat(64),
      })
    ).rejects.toThrow('SHA-256 integrity check failed');

    // Rejects oversized payload
    const clientTooBig = new HttpPdfishClient(okFetch as unknown as typeof fetch);
    await expect(
      clientTooBig.downloadPdf({
        baseUrl: 'http://localhost:5000',
        recordId: 'P1',
        maxDownloadBytes: 5,
      })
    ).rejects.toThrow('exceeds download limit');
  });

  it('sends multipart queue CSV in pushQueueCsv and maps response summary', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.method).toBe('POST');
      expect(init?.body).toBeInstanceOf(FormData);
      const fd = init?.body as FormData;
      expect(fd.get('unique_folder_id')).toBe('demo_batch');
      expect(fd.get('sync_mode')).toBe('replace_sought');

      return new Response(
        JSON.stringify({
          success: true,
          batch: { batch_id: 'batch_demo_batch', unique_folder_id: 'demo_batch', total_records: 3 },
          batch_url: '/?batch_id=batch_demo_batch',
          summary: { received_rows: 3, inserted_count: 2, updated_count: 1, preserved_existing_pdf_count: 5 },
        }),
        { status: 200 }
      );
    });

    const client = new HttpPdfishClient(fetchMock as unknown as typeof fetch);
    const out = await client.pushQueueCsv({
      baseUrl: 'http://localhost:5000',
      csvContent: 'record_id,doi\r\nP1,10.1109/1\r\n',
      fileName: 'queue.csv',
      uniqueFolderId: 'demo_batch',
      syncMode: 'replace_sought',
    });

    expect(out.status).toBe('SUCCESS');
    expect(out.batchId).toBe('batch_demo_batch');
    expect(out.summary?.insertedCount).toBe(2);
    expect(out.summary?.preservedExistingPdfCount).toBe(5);
  });
});
