import http from 'node:http';
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpPdfishClient } from '@/infra/pdfish/pdfish-client';

const SAMPLE_VALID_PDF = Buffer.from(
  `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj\n4 0 obj\n<< /Length 120 >>\nstream\nBT /F1 12 Tf 100 700 Td (Autonomous Maintenance Robots in Industrial Computing) Tj ET\nendstream\nendobj\nxref\n0 5\n0000000000 65535 f\n0000000009 00000 n\n0000000058 00000 n\n0000000115 00000 n\n0000000189 00000 n\ntrailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n360\n%%EOF`
);

describe('HttpPdfishClient with Mock HTTP Server', () => {
  let server: http.Server;
  let serverUrl: string;

  beforeEach(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url || '', `http://${req.headers.host}`);

      if (url.pathname === '/api/external/pdfs' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, total: 42 }));
        return;
      }

      if (url.pathname === '/api/external/pdfs/query' && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => {
          const parsed = JSON.parse(body || '{}') as { record_ids?: string[] };
          const records: Record<string, unknown> = {};
          for (const id of parsed.record_ids ?? []) {
            records[id] = {
              record_id: id,
              is_valid: true,
              validity_reason: 'Valid PDF file verified on disk',
              retrieval_status: 'VERIFIED',
              title: 'Mock Title ' + id,
              doi: '10.1145/' + id,
              file_size_bytes: SAMPLE_VALID_PDF.length,
              page_count: 1,
              sha256: crypto.createHash('sha256').update(SAMPLE_VALID_PDF).digest('hex'),
              download_url: `/api/external/pdfs/${id}/download`,
            };
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, records }));
        });
        return;
      }

      if (url.pathname.endsWith('/download') && req.method === 'GET') {
        const sha = crypto.createHash('sha256').update(SAMPLE_VALID_PDF).digest('hex');
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'X-File-SHA256': sha,
          'Content-Length': String(SAMPLE_VALID_PDF.length),
        });
        res.end(SAMPLE_VALID_PDF);
        return;
      }

      if (url.pathname.startsWith('/api/external/pdfs/') && req.method === 'GET') {
        const recordId = url.pathname.split('/').pop()!;
        if (recordId === 'nonexistent') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Not found' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          record: {
            record_id: recordId,
            is_valid: true,
            validity_reason: 'Valid PDF',
            retrieval_status: 'VERIFIED',
            title: 'Mock Server Title',
            sha256: crypto.createHash('sha256').update(SAMPLE_VALID_PDF).digest('hex'),
          },
        }));
        return;
      }

      if (url.pathname === '/api/external/queue/import' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          if (raw.includes('conflict_folder')) {
            res.writeHead(409, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Worker active for batch' }));
            return;
          }
          if (raw.includes('bad_folder')) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Invalid folder ID' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            success: true,
            batch: { batch_id: 'batch_edge_dt', unique_folder_id: 'edge_dt', total_records: 2 },
            summary: {
              received_rows: 2, inserted_count: 2, updated_count: 0,
              preserved_existing_pdf_count: 0, pruned_stale_sought_count: 1,
              skipped_invalid_doi_count: 0, sought_ready_count: 2, already_verified_on_disk_count: 0,
            },
            batch_url: '/?batch_id=batch_edge_dt',
          }));
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        serverUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('connects, queries, and downloads over HTTP', async () => {
    const httpClient = new HttpPdfishClient();

    const conn = await httpClient.testConnection(serverUrl);
    expect(conn.ok).toBe(true);
    expect(conn.message).toContain('42 valid PDFs available');

    const query = await httpClient.queryRecords({
      baseUrl: serverUrl,
      recordIds: ['recA', 'recB'],
    });
    expect(query.status).toBe('SUCCESS');
    expect(Object.keys(query.records)).toEqual(['recA', 'recB']);
    expect(query.records['recA']?.isValid).toBe(true);

    const downloaded = await httpClient.downloadPdf({
      baseUrl: serverUrl,
      recordId: 'recA',
    });
    expect(downloaded.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });

  it('rejects PDF download when SHA-256 mismatch occurs', async () => {
    const httpClient = new HttpPdfishClient();
    await expect(
      httpClient.downloadPdf({
        baseUrl: serverUrl,
        recordId: 'recA',
        expectedSha256: '0000000000000000000000000000000000000000000000000000000000000000',
      })
    ).rejects.toThrow(/SHA-256 integrity check failed/);
  });

  it('pushes CSV queue to PDFish over multipart HTTP and handles 400/404/409', async () => {
    const httpClient = new HttpPdfishClient();
    const csv = 'record_id,doi,doi_link,title,first_author,year,venue,stage1_decision_date,retrieval_status,last_attempt\r\nR1,10.1/a,https://doi.org/10.1/a,T,A,2025,V,,SOUGHT,\r\n';

    const okRes = await httpClient.pushQueueCsv({
      baseUrl: serverUrl,
      csvContent: csv,
      fileName: 'queue.csv',
      uniqueFolderId: 'edge_dt',
      syncMode: 'replace_sought',
    });
    expect(okRes.status).toBe('SUCCESS');
    expect(okRes.batchId).toBe('batch_edge_dt');
    expect(okRes.summary?.soughtReadyCount).toBe(2);
    expect(okRes.summary?.prunedStaleSoughtCount).toBe(1);

    const conflictRes = await httpClient.pushQueueCsv({
      baseUrl: serverUrl,
      csvContent: csv,
      fileName: 'queue.csv',
      uniqueFolderId: 'conflict_folder',
      syncMode: 'replace_sought',
    });
    expect(conflictRes.status).toBe('ERROR');
    expect(conflictRes.httpStatus).toBe(409);
    expect(conflictRes.reason).toContain('Worker active');

    const badRes = await httpClient.pushQueueCsv({
      baseUrl: serverUrl,
      csvContent: csv,
      fileName: 'queue.csv',
      uniqueFolderId: 'bad_folder',
      syncMode: 'merge',
    });
    expect(badRes.status).toBe('ERROR');
    expect(badRes.httpStatus).toBe(400);

    const noUrlRes = await httpClient.pushQueueCsv({
      baseUrl: '   ',
      csvContent: csv,
      fileName: 'queue.csv',
      uniqueFolderId: 'edge_dt',
      syncMode: 'replace_sought',
    });
    expect(noUrlRes.status).toBe('ERROR');
  });
});
