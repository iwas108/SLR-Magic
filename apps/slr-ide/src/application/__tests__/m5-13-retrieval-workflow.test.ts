import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { SimulatedUnpaywallClient } from '@/test-support/retrieval/simulated-unpaywall-client';
import { getRetrievalProgress } from '../use-cases/fulltext-progress-use-cases';
import { exportRetrievalQueueCsv } from '../use-cases/fulltext-export-use-cases';
import { bulkMatchFullTextFolder, rescanFolderForRecord } from '../use-cases/fulltext-folder-match';
import { getFullTextWorkbench } from '../use-cases/fulltext-use-cases';
import { markFullTextNotRetrieved } from '../use-cases/fulltext-batch-and-oa-use-cases';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import type { UnpaywallClientPort } from '@/application/ports';
import { batchLookupUnpaywall } from '../use-cases/fulltext-unpaywall';
import { getResolvedPdfRoot } from '../use-cases/pdf-storage-config';
import { setupM513WorkflowFixture } from './helpers/m5-13-test-setup.test';

describe('M5.13 Retrieval Workflow Integration Tests', () => {
  let tempDir: string;
  let container: AppContainer;
  const projectId = 'proj-m513-workflow';
  const recMissingId = '01M5EY8ESFGC4H1FH8JPFRQ4N5';
  const recReadyId = '01M5READY00000000000000001';
  const recOaId = '01M5OA000000000000000000002';
  const recLandingId = '01M5LANDING000000000000003';
  const recClosedId = '01M5CLOSED00000000000000004';
  let libraryDir: string;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m513-test-'));
    libraryDir = path.join(tempDir, 'pdf_library');
    fs.mkdirSync(libraryDir, { recursive: true });

    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfLibraryDir: libraryDir,
      unpaywallClient: new SimulatedUnpaywallClient(),
    });

    await setupM513WorkflowFixture({
      container,
      projectId,
      recMissingId,
      recReadyId,
      recOaId,
      recLandingId,
      recClosedId,
    });
  });

  afterAll(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
      fs.rmSync(path.resolve(getResolvedPdfRoot(), 'pdfs', projectId), { recursive: true, force: true });
    } catch { /* ignore */ }
  });

  it('Section 1 & 6: computes retrieval progress, detects missing on disk, and repairs via rescan', async () => {
    const progRes = getRetrievalProgress(container, projectId);
    expect(progRes.ok).toBe(true);
    if (!progRes.ok) return;

    const report = progRes.value;
    expect(report.reportsSought).toBe(5);
    expect(report.retrievedCount).toBe(2);
    expect(report.fileMissingOnDiskCount).toBe(1);
    expect(report.missingOnDiskFiles[0]?.recordId).toBe(recMissingId);
    expect(report.readyForStage2Count).toBe(1);

    const dummyPdf = path.join(libraryDir, `${recMissingId}.pdf`);
    fs.writeFileSync(dummyPdf, '%PDF-1.4 repaired pdf content with crop disease detection text');

    const rescanRes = await rescanFolderForRecord(container, projectId, {
      recordId: recMissingId,
      folderPath: libraryDir,
    });
    expect(rescanRes.ok).toBe(true);
    if (!rescanRes.ok) return;
    expect(rescanRes.value.found).toBe(true);

    const progRes2 = getRetrievalProgress(container, projectId);
    expect(progRes2.ok).toBe(true);
    if (!progRes2.ok) return;
    expect(progRes2.value.fileMissingOnDiskCount).toBe(0);
  });

  it('Section 2: searches by last 8 chars, DOI, title words, author, and returns selectedItem', () => {
    const resShort = getFullTextWorkbench(container, projectId, { query: 'PFRQ4N5', selectedRecordId: recMissingId });
    expect(resShort.ok).toBe(true);
    if (!resShort.ok) return;
    expect(resShort.value.items.some((i) => i.record.id === recMissingId)).toBe(true);
    expect(resShort.value.selectedItem?.record.id).toBe(recMissingId);

    const resDoi = getFullTextWorkbench(container, projectId, { query: '10.1109/access' });
    expect(resDoi.ok).toBe(true);
    if (!resDoi.ok) return;
    expect(resDoi.value.items.some((i) => i.record.id === recReadyId)).toBe(true);

    const resTitle = getFullTextWorkbench(container, projectId, { query: 'crop disease' });
    expect(resTitle.ok).toBe(true);
    if (!resTitle.ok) return;
    expect(resTitle.value.items.some((i) => i.record.id === recMissingId)).toBe(true);

    const resAuthor = getFullTextWorkbench(container, projectId, { query: 'Kevin' });
    expect(resAuthor.ok).toBe(true);
    if (!resAuthor.ok) return;
    expect(resAuthor.value.items.some((i) => i.record.id === recReadyId)).toBe(true);
  });

  it('Section 3: exports PDFish queue CSV without BOM, with 10 columns, and parity with pdfishExportableCount', () => {
    const csv = exportRetrievalQueueCsv(container, projectId);
    expect(csv.startsWith('\uFEFF')).toBe(false);
    expect(csv).not.toContain('# UNPAYWALL ERRORS');
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('record_id,doi,doi_link,title,first_author,year,venue,stage1_decision_date,retrieval_status,last_attempt');
    expect(csv).not.toContain('"Crop Disease Detection with ""Quotes"" and, Comma"');
    const progRes = getRetrievalProgress(container, projectId);
    if (progRes.ok) expect(lines.length - 1).toBe(progRes.value.pdfishExportableCount);
    for (const row of lines.slice(1)) expect(row.endsWith(',SOUGHT,')).toBe(true);
  });

  it('Section 4: folder match links exact ID, rejects unknown ID, flags second file, and evaluates checks', async () => {
    const scanDir = path.join(libraryDir, 'subscan');
    fs.mkdirSync(scanDir, { recursive: true });

    fs.writeFileSync(path.join(scanDir, `${recOaId}.pdf`), '%PDF-1.4 open access harvest scheduling content');
    fs.writeFileSync(path.join(scanDir, `${recOaId}_extra.pdf`), '%PDF-1.4 extra file for oa record');
    fs.writeFileSync(path.join(scanDir, '01UNKNOWN00000000000000000.pdf'), '%PDF-1.4 unknown content');
    fs.writeFileSync(path.join(scanDir, `${recReadyId}_second.pdf`), '%PDF-1.4 second file for ready study');

    const matchRes = await bulkMatchFullTextFolder(container, projectId, scanDir);
    expect(matchRes.ok).toBe(true);
    if (!matchRes.ok) return;

    const summary = matchRes.value;
    expect(summary.matches.some((m) => m.recordId === recOaId && m.matchedBy === 'RECORD_ID_FILENAME')).toBe(true);
    expect(summary.unmatchedFiles).toContain('01UNKNOWN00000000000000000.pdf');
    expect(summary.secondFiles?.some((s) => s.recordId === recReadyId)).toBe(true);
    expect(summary.secondFiles?.some((s) => s.recordId === recOaId)).toBe(true);
  });

  it('Section 5: bulk unpaywall pass runs polite lookup and reports 4 buckets', async () => {
    const batchRes = await batchLookupUnpaywall(container, projectId, {
      contactEmail: 'researcher@example.org',
    });
    expect(batchRes.ok).toBe(true);
    if (!batchRes.ok) return;

    const s = batchRes.value;
    expect(s.foundAndAttached).toBeDefined();
    expect(s.oaLandingOnly).toBeDefined();
    expect(s.closed).toBeDefined();
    expect(s.errors).toBeDefined();
    expect(s.oaLandingOnly).toBeGreaterThanOrEqual(1);
    expect(s.closed).toBeGreaterThanOrEqual(1);
  });

  it('rescanFolderForRecord edge cases: invalid project, bad path, missing candidate, fallback dir', async () => {
    const badProj = await rescanFolderForRecord(container, 'non-existent-proj', { recordId: recReadyId });
    expect(badProj.ok).toBe(false);

    const badPath = await rescanFolderForRecord(container, projectId, {
      recordId: recReadyId,
      folderPath: 'C:\\forbidden\\not_allowed',
    });
    expect(badPath.ok).toBe(false);

    const notFoundRes = await rescanFolderForRecord(container, projectId, {
      recordId: '01NOTFOUND0000000000000000',
      folderPath: libraryDir,
    });
    expect(notFoundRes.ok).toBe(true);
    if (notFoundRes.ok) expect(notFoundRes.value.found).toBe(false);

    // Test fallback search in project pdfs dir when folderPath is undefined
    const projectPdfsDir = path.resolve(container.pdfLibraryDir ? path.dirname(container.pdfLibraryDir) : '.', 'pdfs', projectId);
    fs.mkdirSync(projectPdfsDir, { recursive: true });
    fs.writeFileSync(path.join(projectPdfsDir, `${recLandingId}.pdf`), '%PDF-1.4 fallback landing pdf');

    const fallbackRes = await rescanFolderForRecord(container, projectId, {
      recordId: recLandingId,
    });
    expect(fallbackRes.ok).toBe(true);
  });

  it('bulkMatchFullTextFolder edge cases: invalid project, bad path, direct duplicate file', async () => {
    const badProj = await bulkMatchFullTextFolder(container, 'non-existent-proj');
    expect(badProj.ok).toBe(false);

    const badPath = await bulkMatchFullTextFolder(container, projectId, 'C:\\forbidden\\not_allowed');
    expect(badPath.ok).toBe(false);

    // Direct duplicate: file with same SHA256 as currently active file
    const dupDir = path.join(libraryDir, 'dup_scan');
    fs.mkdirSync(dupDir, { recursive: true });
    // recOaId was attached in Section 4 with this exact content
    const oaContent = '%PDF-1.4 open access harvest scheduling content';
    fs.writeFileSync(path.join(dupDir, `${recOaId}_dup.pdf`), oaContent);

    const dupRes = await bulkMatchFullTextFolder(container, projectId, dupDir);
    expect(dupRes.ok).toBe(true);
    if (dupRes.ok) {
      expect(dupRes.value.duplicateCount).toBeGreaterThanOrEqual(1);
    }
  });

  it('getRetrievalProgress edge cases: invalid project, cached DOI, legacy events', () => {
    const badProj = getRetrievalProgress(container, 'non-existent-proj');
    expect(badProj.ok).toBe(false);

    // Insert legacy retrieval events with various outcome structures to cover fallbacks
    container.fulltexts.insertRetrievalEvent(projectId, {
      id: '01EVTLEGACY000000000000001',
      projectId,
      recordId: recLandingId,
      status: 'SOUGHT',
      source: 'UNPAYWALL',
      notRetrievedReason: null,
      fileId: null,
      detailJson: JSON.stringify({ outcome: 'PAYWALLED' }),
      createdAt: '2026-11-01T10:00:00.000Z',
    });

    container.fulltexts.insertRetrievalEvent(projectId, {
      id: '01EVTLEGACY000000000000002',
      projectId,
      recordId: recLandingId,
      status: 'SOUGHT',
      source: 'UNPAYWALL',
      notRetrievedReason: null,
      fileId: null,
      detailJson: 'INVALID JSON',
      createdAt: '2026-11-01T10:00:01.000Z',
    });

    // Populate unpaywall cache for a DOI
    container.unpaywallClient.isDoiCachedAsClosed?.('10.1234/test-cached-doi');

    const prog = getRetrievalProgress(container, projectId);
    expect(prog.ok).toBe(true);
  });

  it('Headline counts equal PRISMA "Reports sought", "Reports not retrieved", and reason breakdown', () => {
    const markRes = markFullTextNotRetrieved(container, projectId, { recordId: recClosedId, reason: 'NO_ACCESS', notes: 'Publisher demands $45' });
    expect(markRes.ok).toBe(true);

    const progRes = getRetrievalProgress(container, projectId);
    const prismaRes = getPrismaFlowDiagram(container, projectId);
    expect(progRes.ok && prismaRes.ok).toBe(true);
    if (!progRes.ok || !prismaRes.ok) return;
    const progress = progRes.value;
    const prisma = prismaRes.value.metrics;

    expect(progress.reportsSought).toBe(prisma.fulltextReportsSought);
    expect(progress.notRetrievedCount).toBe(prisma.fulltextReportsNotRetrieved);
    const prismaPaywalled = prisma.fulltextNotRetrievedReasons.find((r) => r.reason === 'Paywalled')?.count;
    expect(progress.notRetrievedByReason['NO_ACCESS']).toBe(prismaPaywalled);
  });

  it('Bulk Unpaywall: stops requesting from a host after 3 consecutive errors and reports it in summary', async () => {
    let callCount = 0;
    const failingClient: UnpaywallClientPort = {
      async lookupOpenAccessByDoi() {
        callCount++;
        return { status: 'ERROR', isOpenAccess: false, oaStatus: 'CLOSED', oaUrl: null, reason: '500 Server Error from api.unpaywall.org' };
      },
    };

    const circuitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-circuit-test-'));
    try {
      const circuitContainer = await createContainer({
        dbPath: path.join(circuitDir, 'test.db'), backupDir: path.join(circuitDir, 'backups'),
        pdfLibraryDir: path.join(circuitDir, 'pdf_library'), unpaywallClient: failingClient,
      });
      await setupM513WorkflowFixture({
        container: circuitContainer, projectId: 'proj-circuit',
        recMissingId: '01M5ERR0000000000000000001', recReadyId: '01M5ERR0000000000000000002',
        recOaId: '01M5ERR0000000000000000003', recLandingId: '01M5ERR0000000000000000004', recClosedId: '01M5ERR0000000000000000005',
      });

      const res = await batchLookupUnpaywall(circuitContainer, 'proj-circuit', { contactEmail: 'test@example.com', delayMs: 1 });
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      expect(res.value.error).toBe(3);
      expect(res.value.errors).toBe(3);
      expect(callCount).toBe(3);
      expect(res.value.haltedHosts).toContain('api.unpaywall.org');
      expect(res.value.message).toContain('api.unpaywall.org');
    } finally {
      try { fs.rmSync(circuitDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  });
});
