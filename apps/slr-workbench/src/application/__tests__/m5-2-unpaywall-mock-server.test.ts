import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { CachingUnpaywallClient } from '@/infra/unpaywall/unpaywall-client';
import { createProject } from '../use-cases/project-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  batchLookupUnpaywall,
  lookupUnpaywallForRecord,
} from '../use-cases/fulltext-unpaywall';
import { updateUnpaywallConfig } from '../use-cases/fulltext-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';

describe('M5.2.1 Unpaywall local mock HTTP server tests', () => {
  let server: http.Server;
  let serverBaseUrl: string;
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let validPdfBytes: Buffer;

  beforeAll(async () => {
    validPdfBytes = await createSimpleTestPdf(
      'OA Test Paper',
      'DOI: 10.1000/oa-success. Page 1 text content for OA paper.'
    );

    await new Promise<void>((resolve) => {
      server = http.createServer((req, res) => {
        const url = new URL(req.url ?? '/', `http://127.0.0.1`);
        if (url.pathname.includes('/v2/10.1000%2Foa-success')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            is_oa: true,
            best_oa_location: { url_for_pdf: `${serverBaseUrl}/download/oa-success.pdf` },
          }));
        } else if (url.pathname === '/download/oa-success.pdf') {
          res.writeHead(200, { 'Content-Type': 'application/pdf' });
          res.end(validPdfBytes);
        } else if (url.pathname.includes('/v2/10.1000%2Fdl-fail')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            is_oa: true,
            best_oa_location: { url_for_pdf: `${serverBaseUrl}/download/dl-fail.pdf` },
          }));
        } else if (url.pathname === '/download/dl-fail.pdf') {
          res.writeHead(500);
          res.end('Internal Server Error');
        } else if (url.pathname.includes('/v2/10.1000%2Fnot-a-pdf')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            is_oa: true,
            best_oa_location: { url_for_pdf: `${serverBaseUrl}/download/not-a-pdf.html` },
          }));
        } else if (url.pathname === '/download/not-a-pdf.html') {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end('<html>Not a PDF</html>');
        } else if (url.pathname.includes('/v2/10.1000%2Fnot-found')) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'DOI not found' }));
        } else if (url.pathname.includes('/v2/10.1000%2Fpaywalled')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ is_oa: false, best_oa_location: null }));
        } else if (url.pathname.includes('/v2/10.1000%2Frate-limited')) {
          res.writeHead(429, { 'Content-Type': 'text/plain' });
          res.end('Too Many Requests');
        } else if (url.pathname.includes('/v2/10.1000%2Fserver-err')) {
          res.writeHead(500, { 'Content-Type': 'text/plain' });
          res.end('Server Error');
        } else {
          res.writeHead(404);
          res.end('Not Found');
        }
      });
      server.listen(0, '127.0.0.1', () => {
        const address = server.address() as { port: number };
        serverBaseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m52-oa-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfLibraryDir: path.join(tempDir, 'pdf_library'),
    });
    // Replace unpaywallClient with client pointing to local mock server
    (container as unknown as { unpaywallClient: unknown }).unpaywallClient =
      new CachingUnpaywallClient(container.sqlite, serverBaseUrl);

    updateUnpaywallConfig(container, {
      enabled: true,
      contactEmail: 'researcher@example.org',
    });

    const proj = createProject(container, { name: 'OA Mock Test Project' });
    if (!proj.ok) throw new Error(proj.error);
    projectId = proj.value.id;

    seedProtocolFromDocs(container, projectId);
    freezeProtocol(container, projectId, 'Initial protocol');
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  function makeRecord(title: string, doi: string) {
    const res = createManualRecord(container, projectId, {
      title,
      doi,
      authors: 'Alice Smith',
      year: '2024',
    });
    if (!res.ok || !res.value.recordId) throw new Error(res.ok ? 'Missing recordId' : res.error);
    const record = container.identification.findRecordById(projectId, res.value.recordId);
    if (!record) throw new Error('Record not found after creation');

    // Include record in Stage 1 screening so it counts as sought
    container.screening.insertHumanDecision(projectId, {
      id: `hd-${record.id}`,
      projectId,
      recordId: record.id,
      stage: 'STAGE_1',
      mode: 'STANDARD',
      decision: 'INCLUDE',
      sampleId: null,
      primaryCode: 'NONE',
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: '',
      createdAt: new Date().toISOString(),
    });
    return record;
  }

  it('1: downloads real PDF, stores under pdfs/<projectId>/, extracts text, writes SUCCESS event', async () => {
    const rec = makeRecord('Real OA Paper', '10.1000/oa-success');
    const res = await lookupUnpaywallForRecord(container, projectId, { recordId: rec.id });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.retrieved).toBe(true);

    const files = container.fulltexts.listFiles(projectId);
    expect(files.length).toBe(1);
    expect(files[0]!.recordId).toBe(rec.id);
    expect(files[0]!.relativePath).toMatch(new RegExp(`^pdfs/${projectId}/`));

    // Verify text extracted from real PDF
    const pages = container.fulltexts.listFileTextsByFile(projectId, files[0]!.id);
    expect(pages.length).toBeGreaterThan(0);
    expect(pages[0]!.textRaw).toContain('Page 1 text content');

    // Verify retrieval event has outcome SUCCESS
    const events = container.fulltexts.listRetrievalEvents(projectId);
    const ev = events.find((e) => e.recordId === rec.id && e.status === 'RETRIEVED');
    expect(ev).toBeDefined();
    expect(ev?.detailJson).toContain('"outcome":"SUCCESS"');

    // Verify cache has is_oa = 1
    const cacheRow = container.sqlite.prepare('SELECT is_oa FROM unpaywall_cache WHERE doi = ?').get('10.1000/oa-success') as { is_oa: number };
    expect(cacheRow.is_oa).toBe(1);
  });

  it('2: handles download failure and non-PDF bytes without storing files', async () => {
    const recFail = makeRecord('Download Fail Paper', '10.1000/dl-fail');
    const resFail = await lookupUnpaywallForRecord(container, projectId, { recordId: recFail.id });
    expect(resFail.ok).toBe(true);
    if (!resFail.ok) return;
    expect(resFail.value.retrieved).toBe(false);

    // Stored files must be 0
    expect(container.fulltexts.listFiles(projectId).length).toBe(0);

    // Attempt event logged with outcome ERROR
    const events1 = container.fulltexts.listRetrievalEvents(projectId);
    const ev1 = events1.find((e) => e.recordId === recFail.id);
    expect(ev1?.detailJson).toContain('"outcome":"ERROR"');

    // Test non-PDF bytes
    const recHtml = makeRecord('HTML Paper', '10.1000/not-a-pdf');
    const resHtml = await lookupUnpaywallForRecord(container, projectId, { recordId: recHtml.id });
    expect(resHtml.ok).toBe(true);
    if (!resHtml.ok) return;
    expect(resHtml.value.retrieved).toBe(false);

    // Stored files still 0
    expect(container.fulltexts.listFiles(projectId).length).toBe(0);

    const events2 = container.fulltexts.listRetrievalEvents(projectId);
    const ev2 = events2.find((e) => e.recordId === recHtml.id);
    expect(ev2?.detailJson).toContain('"outcome":"ERROR"');
  });

  it('3: caches 404 NOT_FOUND, but rejects 429 and 500 without cache poisoning', async () => {
    const rec404 = makeRecord('Not Found Paper', '10.1000/not-found');
    const res404 = await lookupUnpaywallForRecord(container, projectId, { recordId: rec404.id });
    expect(res404.ok).toBe(true);
    if (!res404.ok) return;
    expect(res404.value.retrieved).toBe(false);

    // 404 is cached as is_oa = 0
    const row404 = container.sqlite.prepare('SELECT is_oa FROM unpaywall_cache WHERE doi = ?').get('10.1000/not-found') as { is_oa: number };
    expect(row404).toBeDefined();
    expect(row404.is_oa).toBe(0);

    // 429 and 500 must NOT poison cache
    const rec429 = makeRecord('Rate Limited Paper', '10.1000/rate-limited');
    await lookupUnpaywallForRecord(container, projectId, { recordId: rec429.id });
    const row429 = container.sqlite.prepare('SELECT * FROM unpaywall_cache WHERE doi = ?').get('10.1000/rate-limited');
    expect(row429).toBeUndefined();

    const rec500 = makeRecord('Server Error Paper', '10.1000/server-err');
    await lookupUnpaywallForRecord(container, projectId, { recordId: rec500.id });
    const row500 = container.sqlite.prepare('SELECT * FROM unpaywall_cache WHERE doi = ?').get('10.1000/server-err');
    expect(row500).toBeUndefined();
  });

  it('4: batchLookupUnpaywall runs sequentially, skips cached, respects AbortSignal, and returns summary', async () => {
    makeRecord('OA Paper', '10.1000/oa-success');
    makeRecord('Paywalled Paper', '10.1000/paywalled');
    makeRecord('Not Found Paper', '10.1000/not-found');
    makeRecord('Server Err Paper', '10.1000/server-err');

    let progressCount = 0;
    const batchRes = await batchLookupUnpaywall(
      container,
      projectId,
      { delayMs: 1 },
      { onProgress: () => { progressCount += 1; } }
    );

    expect(batchRes.ok).toBe(true);
    if (!batchRes.ok) return;
    expect(batchRes.value.success).toBe(1);
    expect(batchRes.value.paywalled).toBe(1);
    expect(batchRes.value.notFound).toBe(1);
    expect(batchRes.value.error).toBe(1);
    expect(progressCount).toBe(4);

    // Resumability: running again skips cached not-found, paywalled, and retrieved OA paper
    const resumeRes = await batchLookupUnpaywall(container, projectId, { delayMs: 1 });
    expect(resumeRes.ok).toBe(true);
    if (!resumeRes.ok) return;
    expect(resumeRes.value.alreadyRetrieved).toBe(1);
    expect(resumeRes.value.alreadyCached).toBe(2);

    // AbortSignal cancellation
    const ac = new AbortController();
    ac.abort();
    const abortRes = await batchLookupUnpaywall(container, projectId, { delayMs: 1 }, { signal: ac.signal });
    expect(abortRes.ok).toBe(true);
    if (!abortRes.ok) return;
    expect(abortRes.value.processed).toBe(0);
  });
});
