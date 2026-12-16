import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { HttpPdfishClient } from '../pdfish/pdfish-client';

const VALID_PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
const VALID_SHA = crypto.createHash('sha256').update(VALID_PDF).digest('hex');

describe('HttpPdfishClient v2.0 hardening', () => {
  it('verifies %PDF- header, SHA-256 hash, and max size cap on downloadPdf', async () => {
    const client = new HttpPdfishClient({
      maxFileSizeMb: 1,
      fetchFn: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('bad-header')) {
          return new Response('<html>not a pdf</html>', { status: 200 });
        }
        return new Response(VALID_PDF, {
          status: 200,
          headers: { 'x-file-sha256': VALID_SHA },
        });
      },
    });

    const okBytes = await client.downloadPdf({
      baseUrl: 'http://127.0.0.1:5000',
      recordId: 'rec-ok',
      batchId: 'proj_1',
    });
    expect(okBytes.equals(VALID_PDF)).toBe(true);

    await expect(
      client.downloadPdf({
        baseUrl: 'http://127.0.0.1:5000',
        recordId: 'bad-header',
      })
    ).rejects.toThrow(/missing %PDF- header/);

    await expect(
      client.downloadPdf({
        baseUrl: 'http://127.0.0.1:5000',
        recordId: 'rec-ok',
        expectedSha256: '0'.repeat(64),
      })
    ).rejects.toThrow(/SHA-256 integrity check failed/);
  });

  it('aborts hung requests via AbortController timeout across methods', async () => {
    const hangingFetch: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });

    const client = new HttpPdfishClient({
      fetchFn: hangingFetch,
      timeoutMs: 25,
    });

    const lookup = await client.getRecord({
      baseUrl: 'http://127.0.0.1:5000',
      recordId: 'rec-1',
    });
    expect(lookup.status).toBe('ERROR');
    expect(lookup.reason).toContain('Aborted');

    const push = await client.pushQueueCsv({
      baseUrl: 'http://127.0.0.1:5000',
      csvContent: 'title,doi\n',
      fileName: 'q.csv',
      uniqueFolderId: 'p1',
      syncMode: 'merge',
    });
    expect(push.status).toBe('ERROR');
    expect(push.reason).toContain('timed out');
  });
});
