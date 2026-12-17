import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { CachingUnpaywallClient } from '@/infra/unpaywall/unpaywall-client';
import { SimulatedUnpaywallClient } from '@/test-support/retrieval/simulated-unpaywall-client';
import { createProject } from '../use-cases/project-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  batchLookupUnpaywall,
  lookupUnpaywallForRecord,
} from '../use-cases/fulltext-unpaywall';
import {
  attachManualFullText,
  updateUnpaywallConfig,
} from '../use-cases/fulltext-use-cases';
import { recordFileCheckDecision } from '../use-cases/fulltext-ingest';
import { markFullTextNotRetrieved } from '../use-cases/fulltext-batch-and-oa-use-cases';
import { computeEffectiveRetrievalState, type RetrievalEvent } from '@/domain/fulltext/fulltext-rules';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';

describe('M5.2.2 fixes: A1–A6 and B7–B8 verification', () => {
  let server: http.Server;
  let serverBaseUrl: string;
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let validPdfBytes: Buffer;

  beforeAll(async () => {
    validPdfBytes = await createSimpleTestPdf(
      'M522 OA Paper',
      'DOI: 10.1000/m522-oa. Valid PDF page content.'
    );

    await new Promise<void>((resolve) => {
      server = http.createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname.includes('/v2/10.1000%2Fsuccess')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ is_oa: true, best_oa_location: { url_for_pdf: `${serverBaseUrl}/download/success.pdf` } }));
        } else if (url.pathname === '/download/success.pdf') {
          res.writeHead(200, { 'Content-Type': 'application/pdf' });
          res.end(validPdfBytes);
        } else if (url.pathname.includes('/v2/10.1000%2Fcorrupt-bytes')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ is_oa: true, best_oa_location: { url_for_pdf: `${serverBaseUrl}/download/corrupt.bin` } }));
        } else if (url.pathname === '/download/corrupt.bin') {
          res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
          res.end(Buffer.from('not-a-pdf-header-content'));
        } else if (url.pathname.includes('/v2/10.1000%2Fpaywalled')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ is_oa: false, best_oa_location: null }));
        } else if (url.pathname.includes('/v2/10.1000%2Fnot-found')) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'DOI not found' }));
        } else if (url.pathname.includes('/v2/10.1000%2Fserver-err')) {
          res.writeHead(500);
          res.end('Internal Server Error');
        } else if (url.pathname === '/download/oversized.pdf') {
          res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': String(105 * 1024 * 1024) });
          res.end(Buffer.alloc(100));
        } else {
          res.writeHead(404);
          res.end('Not Found');
        }
      });
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        serverBaseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m522-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfLibraryDir: path.join(tempDir, 'pdf_library'),
      unpaywallClient: new CachingUnpaywallClient(undefined, serverBaseUrl),
    });

    updateUnpaywallConfig(container, { enabled: true, contactEmail: 'researcher@example.org' });
    const proj = createProject(container, { name: 'M5.2.2 Fixes Project' });
    if (!proj.ok) throw new Error(proj.error);
    projectId = proj.value.id;
    seedProtocolFromDocs(container, projectId);
    freezeProtocol(container, projectId, 'Initial protocol');
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function makeRecord(title: string, doi: string): { id: string } {
    const res = createManualRecord(container, projectId, {
      title,
      authors: 'Author, T.',
      year: '2026',
      doi,
      venue: 'Venue',
      abstract: 'Abstract for test paper',
    });
    if (!res.ok || !res.value.recordId) throw new Error(res.ok ? 'Missing id' : res.error);
    container.screening.insertHumanDecision(projectId, {
      id: `hd-${res.value.recordId}`,
      projectId,
      recordId: res.value.recordId,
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
    return { id: res.value.recordId };
  }

  it('A2: lookupUnpaywallForRecord returns outcome enum and counts corrupt download as ERROR not PAYWALLED', async () => {
    const recCorrupt = makeRecord('Corrupt Bytes Paper', '10.1000/corrupt-bytes');
    const corruptRes = await lookupUnpaywallForRecord(container, projectId, { recordId: recCorrupt.id });
    expect(corruptRes.ok).toBe(true);
    if (!corruptRes.ok) return;
    expect(corruptRes.value.outcome).toBe('ERROR');
    expect(corruptRes.value.retrieved).toBe(false);

    const recPaywalled = makeRecord('Paywalled Paper', '10.1000/paywalled');
    const paywalledRes = await lookupUnpaywallForRecord(container, projectId, { recordId: recPaywalled.id });
    expect(paywalledRes.ok).toBe(true);
    if (!paywalledRes.ok) return;
    expect(paywalledRes.value.outcome).toBe('PAYWALLED');

    const recNotFound = makeRecord('Not Found Paper', '10.1000/not-found');
    const nfRes = await lookupUnpaywallForRecord(container, projectId, { recordId: recNotFound.id });
    expect(nfRes.ok).toBe(true);
    if (!nfRes.ok) return;
    expect(nfRes.value.outcome).toBe('NOT_FOUND');

    const recSuccess = makeRecord('Success Paper', '10.1000/success');
    const succRes = await lookupUnpaywallForRecord(container, projectId, { recordId: recSuccess.id });
    expect(succRes.ok).toBe(true);
    if (!succRes.ok) return;
    expect(succRes.value.outcome).toBe('SUCCESS');
    expect(succRes.value.retrieved).toBe(true);

    const events = container.fulltexts.listRetrievalEvents(projectId);
    const corruptEv = events.find((e) => e.recordId === recCorrupt.id);
    expect(corruptEv).toBeDefined();
    expect(corruptEv?.detailJson).toContain('Downloaded content is not a valid PDF (missing %PDF- header)');
  });

  it('A3: batchLookupUnpaywall supports limit chunking, excludeRecordIds, and returns processedRecordIds', async () => {
    const r1 = makeRecord('Paper 1', '10.1000/paywalled');
    const r2 = makeRecord('Paper 2', '10.1000/server-err');
    const r3 = makeRecord('Paper 3', '10.1000/success');

    // Chunk 1 with limit = 2
    const chunk1 = await batchLookupUnpaywall(container, projectId, { limit: 2, delayMs: 1 });
    expect(chunk1.ok).toBe(true);
    if (!chunk1.ok) return;
    expect(chunk1.value.processedRecordIds).toEqual([r1.id, r2.id]);

    // Chunk 2 with excludeRecordIds
    const chunk2 = await batchLookupUnpaywall(container, projectId, {
      limit: 2,
      delayMs: 1,
      excludeRecordIds: chunk1.value.processedRecordIds,
    });
    expect(chunk2.ok).toBe(true);
    if (!chunk2.ok) return;
    expect(chunk2.value.processed).toBe(1);
    expect(chunk2.value.processedRecordIds).toEqual([r3.id]);
    expect(chunk2.value.success).toBe(1);

    // AbortSignal cancels batch immediately
    const ac = new AbortController();
    ac.abort();
    const cancelled = await batchLookupUnpaywall(container, projectId, { delayMs: 1 }, { signal: ac.signal });
    expect(cancelled.ok).toBe(true);
    if (cancelled.ok) {
      expect(cancelled.value.processed).toBe(0);
    }
  });

  it('A4: downloadOpenAccessPdf rejects downloads exceeding 100 MB limit', async () => {
    const client = new CachingUnpaywallClient(undefined, serverBaseUrl);
    await expect(
      client.downloadOpenAccessPdf(`${serverBaseUrl}/download/oversized.pdf`)
    ).rejects.toThrow(/100 MB/);
  });

  it('A5: batch skips NOT_RETRIEVED records, does not skip rejected files, and SOUGHT event preserves mark', async () => {
    const rec1 = makeRecord('Paper To Mark Not Retrieved', '10.1000/paywalled');
    const rec2 = makeRecord('Paper With Rejected File', '10.1000/paywalled-2');

    // Mark rec1 as NOT_RETRIEVED
    markFullTextNotRetrieved(container, projectId, { recordId: rec1.id, reason: 'NO_ACCESS' });

    // Attach file to rec2, then reject it
    const attachRes = await attachManualFullText(container, projectId, {
      recordId: rec2.id,
      fileName: 'rec2.pdf',
      rawContent: validPdfBytes,
    });
    expect(attachRes.ok).toBe(true);
    if (!attachRes.ok) return;
    recordFileCheckDecision(container, projectId, { fileId: attachRes.value.file.id, action: 'REJECT' });

    // Verify batch selection: rec1 is skipped because it's NOT_RETRIEVED; rec2 is NOT skipped because its file was rejected!
    const batchRes = await batchLookupUnpaywall(container, projectId, { delayMs: 1 });
    expect(batchRes.ok).toBe(true);
    if (!batchRes.ok) return;
    expect(batchRes.value.processedRecordIds).toContain(rec2.id);
    expect(batchRes.value.processedRecordIds).not.toContain(rec1.id);

    // Verify SOUGHT event written after NOT_RETRIEVED does not clear mark
    const soughtEv: RetrievalEvent = {
      id: 'ev-sought', projectId, recordId: rec1.id, status: 'SOUGHT',
      source: 'UNPAYWALL', notRetrievedReason: null, fileId: null,
      detailJson: '{}', createdAt: new Date(Date.now() + 1000).toISOString(),
    };
    const notRetEv: RetrievalEvent = {
      id: 'ev-not-ret', projectId, recordId: rec1.id, status: 'NOT_RETRIEVED',
      source: 'MANUAL', notRetrievedReason: 'NO_ACCESS', fileId: null,
      detailJson: '{}', createdAt: new Date().toISOString(),
    };
    const state = computeEffectiveRetrievalState({
      recordId: rec1.id, events: [notRetEv, soughtEv], files: [], pages: [],
    });
    expect(state.status).toBe('NOT_RETRIEVED');
    expect(state.notRetrievedReason).toBe('NO_ACCESS');
  });

  it('A6 & B7: isDoiCachedAsClosed is on port and SimulatedUnpaywallClient simulates closed/open correctly', async () => {
    const simClient = new SimulatedUnpaywallClient();
    expect(typeof simClient.isDoiCachedAsClosed).toBe('function');
    expect(simClient.isDoiCachedAsClosed('10.1000/closed-test')).toBe(false);

    const closedRes = await simClient.lookupOpenAccessByDoi({
      doi: '10.1000/closed-access-doc',
      contactEmail: 'user@test.org',
    });
    expect(closedRes.isOpenAccess).toBe(false);
    expect(simClient.isDoiCachedAsClosed('10.1000/closed-access-doc')).toBe(true);

    const openRes = await simClient.lookupOpenAccessByDoi({
      doi: '10.1000/open-doc',
      contactEmail: 'user@test.org',
    });
    expect(openRes.isOpenAccess).toBe(true);
    expect(simClient.isDoiCachedAsClosed('10.1000/open-doc')).toBe(false);
  });
});
