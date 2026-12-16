import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { SimulatedPdfishClient } from '@/test-support/retrieval/simulated-pdfish-client';
import { createProject } from '@/application/use-cases/project-use-cases';
import { seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import {
  previewPdfishImport,
  importPdfishRecords,
  lookupPdfishForRecord,
} from '@/application/use-cases/fulltext-pdfish';
import { testPdfishConnection, updatePdfishConfig } from '@/application/use-cases/fulltext-pdfish-config';
import { acceptFolderMatchProposals, bulkMatchFullTextFolder } from '@/application/use-cases/fulltext-folder-match';

describe('Retrieval Branch Coverage Tests', () => {
  let tempDir: string;
  let container: AppContainer;
  let simulatedClient: SimulatedPdfishClient;
  let projectId: string;
  const rec1Id = '01JREC00000000000000000001';
  const rec2Id = '01JREC00000000000000000002';
  const SAMPLE_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<\n>>\nendobj\ntrailer\n<<\n>>\n%%EOF');

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-retrieval-cov-'));
    simulatedClient = new SimulatedPdfishClient();
    const libDir = path.join(tempDir, 'pdf_library');
    fs.mkdirSync(libDir, { recursive: true });
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfLibraryDir: libDir,
      pdfishClient: simulatedClient,
    });

    const proj = createProject(container, { name: 'Cov Project' });
    if (!proj.ok) throw new Error('Project creation failed');
    projectId = proj.value.id;
    updatePdfishConfig(container, { enabled: true });

    const now = new Date().toISOString();
    container.sqlite.prepare(`
      INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, doi_norm, created_at, updated_at)
      VALUES (?, ?, ?, ?, 2024, 'Author', 'Venue', '10.1000/1', '10.1000/1', ?, ?)
    `).run(rec1Id, projectId, 'Title 1', 'title 1', now, now);

    container.sqlite.prepare(`
      INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, doi_norm, created_at, updated_at)
      VALUES (?, ?, ?, ?, 2024, 'Author', 'Venue', '10.1000/2', '10.1000/2', ?, ?)
    `).run(rec2Id, projectId, 'Title 2', 'title 2', now, now);

    const seed = seedProtocolFromDocs(container, projectId);
    if (seed.ok) {
      container.screening.insertHumanDecision(projectId, {
        id: 'hd-1',
        projectId,
        recordId: rec1Id,
        stage: 'STAGE_1',
        mode: 'STANDARD',
        sampleId: null,
        decision: 'INCLUDE',
        primaryCode: null,
        allCodes: [],
        qaScoresJson: null,
        qaTotal: null,
        qaBand: null,
        rationale: 'Included',
        protocolVersionId: seed.value.id,
        createdAt: now,
      });
    }
  });

  afterAll(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch { /* ignore */ }
  });

  it('covers validation, error branches, and edge cases in preview, import, and lookup', async () => {
    // 1. Invalid project ID
    const notFoundPreview = await previewPdfishImport(container, 'non-existent-proj');
    expect(notFoundPreview.ok).toBe(false);

    const notFoundImport = await importPdfishRecords(container, 'non-existent-proj', { recordIds: [rec1Id] });
    expect(notFoundImport.ok).toBe(false);

    const notFoundLookup = await lookupPdfishForRecord(container, 'non-existent-proj', { recordId: rec1Id });
    expect(notFoundLookup.ok).toBe(false);

    // 2. Invalid Base URL
    const emptyTest = await testPdfishConnection(container, '   ');
    expect(emptyTest.ok).toBe(false);

    const ftpTest = await testPdfishConnection(container, 'ftp://invalid');
    expect(ftpTest.ok).toBe(false);

    const invalidUrlPreview = await previewPdfishImport(container, projectId, { baseUrl: 'not-a-valid-url' });
    expect(invalidUrlPreview.ok).toBe(false);

    const invalidUrlImport = await importPdfishRecords(container, projectId, { recordIds: [rec1Id], baseUrl: 'not-a-valid-url' });
    expect(invalidUrlImport.ok).toBe(false);

    const invalidUrlLookup = await lookupPdfishForRecord(container, projectId, { recordId: rec1Id, baseUrl: 'not-a-valid-url' });
    expect(invalidUrlLookup.ok).toBe(false);

    // 3. Record not found in project during lookup and import
    const unknownRecLookup = await lookupPdfishForRecord(container, projectId, { recordId: 'unknown-rec-id' });
    expect(unknownRecLookup.ok).toBe(false);

    const unknownRecImport = await importPdfishRecords(container, projectId, { recordIds: ['unknown-rec-id'] });
    expect(unknownRecImport.ok).toBe(true);
    if (unknownRecImport.ok) {
      expect(unknownRecImport.value.errors[0]?.reason).toContain('not found');
    }

    // 4. Missing pdfishClient in container
    const containerWithoutClient = { ...container, pdfishClient: null as unknown as SimulatedPdfishClient };
    const noClientPreview = await previewPdfishImport(containerWithoutClient, projectId);
    expect(noClientPreview.ok).toBe(false);

    const noClientImport = await importPdfishRecords(containerWithoutClient, projectId, { recordIds: [rec1Id] });
    expect(noClientImport.ok).toBe(false);

    const noClientLookup = await lookupPdfishForRecord(containerWithoutClient, projectId, { recordId: rec1Id });
    expect(noClientLookup.ok).toBe(false);

    // 5. Lookup returns NOT_FOUND status or throws
    simulatedClient.getRecord = async () => ({ status: 'NOT_FOUND', reason: 'Not in catalog', record: null });
    const notFoundStatusLookup = await lookupPdfishForRecord(container, projectId, { recordId: rec2Id });
    expect(notFoundStatusLookup.ok).toBe(true);
    if (notFoundStatusLookup.ok) {
      expect(notFoundStatusLookup.value.status).toBe('NOT_FOUND');
    }

    simulatedClient.getRecord = async () => { throw new Error('Simulated network timeout'); };
    const thrownLookup = await lookupPdfishForRecord(container, projectId, { recordId: rec1Id });
    expect(thrownLookup.ok).toBe(true);
    if (thrownLookup.ok) {
      expect(thrownLookup.value.status).toBe('ERROR');
    }

    // 6. Preview queryRecords returns ERROR status or throws
    simulatedClient.queryRecords = async () => ({ status: 'ERROR', reason: 'Service degraded', records: {} });
    const errorQueryPreview = await previewPdfishImport(container, projectId);
    expect(errorQueryPreview.ok).toBe(false);

    simulatedClient.queryRecords = async () => { throw new Error('Service crashed'); };
    const thrownQueryPreview = await previewPdfishImport(container, projectId);
    expect(thrownQueryPreview.ok).toBe(false);

    // 7. testPdfishConnection error branches
    const noClientTest = await testPdfishConnection(containerWithoutClient, 'http://127.0.0.1:5000');
    expect(noClientTest.ok).toBe(false);

    simulatedClient.testConnection = async () => { throw new Error('Port closed'); };
    const testError = await testPdfishConnection(container, 'http://127.0.0.1:5000');
    expect(testError.ok).toBe(true);
    if (testError.ok) {
      expect(testError.value.ok).toBe(false);
      expect(testError.value.message).toBe('Port closed');
    }

    simulatedClient.testConnection = async () => { throw 'String exception'; };
    const testStrError = await testPdfishConnection(container, 'http://127.0.0.1:5000');
    expect(testStrError.ok).toBe(true);
    if (testStrError.ok) {
      expect(testStrError.value.ok).toBe(false);
      expect(testStrError.value.message).toBe('Connection failed');
    }
  });

  it('covers candidate skipping and active file status resolution in preview', async () => {
    const now = new Date().toISOString();
    container.sqlite.prepare(`
      INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, doi_norm, created_at, updated_at)
      VALUES (?, ?, '', '', 2024, 'Author', 'Venue', null, null, ?, ?)
    `).run('rec-empty-title-doi', projectId, now, now);

    container.sqlite.prepare(`
      INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at)
      VALUES (?, ?, ?, 'pdfs/missing.pdf', 'missing.pdf', 'sha', 100, 1, 'MANUAL', ?)
    `).run('file-rec-1', projectId, rec1Id, now);

    container.sqlite.prepare(`
      INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at)
      VALUES (?, ?, ?, 'pdfs/second.pdf', 'second.pdf', 'sha2', 100, 1, 'MANUAL', ?)
    `).run('file-rec-2', projectId, rec1Id, now);

    container.sqlite.prepare(`
      INSERT INTO retrieval_events (id, project_id, record_id, status, source, detail_json, created_at)
      VALUES (?, ?, ?, 'SOUGHT', 'MANUAL', '{}', ?)
    `).run('evt-1', projectId, rec1Id, now);

    container.sqlite.prepare(`
      INSERT INTO retrieval_events (id, project_id, record_id, status, source, detail_json, created_at)
      VALUES (?, ?, ?, 'SOUGHT', 'MANUAL', '{}', ?)
    `).run('evt-2', projectId, rec1Id, now);

    container.sqlite.prepare(`
      INSERT INTO file_checks (id, project_id, file_id, status, reasons_json, checked_at, settings_hash)
      VALUES (?, ?, ?, 'OK', '[]', ?, 'hash')
    `).run('chk-1', projectId, 'file-rec-1', now);

    container.sqlite.prepare(`
      INSERT INTO file_check_decisions (id, project_id, file_id, action, note, actor, created_at)
      VALUES (?, ?, ?, 'CONFIRM', 'confirmed', 'HUMAN', ?)
    `).run('dec-1', projectId, 'file-rec-1', now);

    simulatedClient.queryRecords = async () => ({ status: 'SUCCESS', records: {} });
    const previewRes = await previewPdfishImport(container, projectId);
    expect(previewRes.ok).toBe(true);

    // Empty proposal file error branch in acceptFolderMatchProposals
    const emptyPath = path.join(tempDir, 'pdf_library', 'empty.pdf');
    fs.writeFileSync(emptyPath, 'some non-empty content to pass exists check');
    const origRoot = process.env.SLR_PDF_ROOT;
    delete process.env.SLR_PDF_ROOT;
    const failAccept = await acceptFolderMatchProposals(container, projectId, {
      proposals: [
        { fileName: 'empty.pdf', recordId: rec1Id, matchedBy: 'RECORD_ID_FILENAME' },
      ],
    });
    if (origRoot) process.env.SLR_PDF_ROOT = origRoot;
    expect(failAccept.ok).toBe(true);
    if (failAccept.ok) {
      expect(failAccept.value.failedChecksCount).toBe(1);
    }

    const folderMatch = await bulkMatchFullTextFolder(container, projectId);
    expect(folderMatch.ok).toBe(true);
  });

  it('covers onProgress and double-check failure tracking during import', async () => {
    simulatedClient.setCustomRecord(rec1Id, {
      recordId: rec1Id,
      isValid: true,
      retrievalStatus: 'VERIFIED',
      title: 'Title 1',
      doi: '10.1000/1',
      fileSizeBytes: SAMPLE_PDF.length,
      pageCount: 1,
      titleMatchScore: 95.0,
      sha256: crypto.createHash('sha256').update(SAMPLE_PDF).digest('hex'),
      validityReason: 'Valid on disk',
    });
    simulatedClient.setCustomDownload(rec1Id, SAMPLE_PDF);

    let progressReported = false;
    const importRes = await importPdfishRecords(
      container,
      projectId,
      { recordIds: [rec1Id] },
      {
        onProgress: (_cur, _tot, detail) => {
          progressReported = true;
          expect(detail?.attachedCount).toBe(1);
        },
      }
    );

    expect(progressReported).toBe(true);
    expect(importRes.ok).toBe(true);
    if (importRes.ok) {
      expect(importRes.value.attachedCount).toBe(1);
      expect(importRes.value.failedChecksCount).toBe(1);
    }

    // pdfish config branches
    const { updatePdfishConfig, testPdfishConnection: testConn } = await import('@/application/use-cases/fulltext-pdfish-config');
    updatePdfishConfig(container, { enabled: true });
    updatePdfishConfig(container, { baseUrl: 'http://127.0.0.1:5000' });
    updatePdfishConfig(container, { batchId: '' });
    updatePdfishConfig(container, { batchId: 'batch-1' });
    await testConn(container);

    // manual attach pageCount null fallback branch
    const { attachManualFullText } = await import('@/application/use-cases/fulltext-manual-attach');
    const containerNoPages = {
      ...container,
      pdfTextExtractor: {
        extractPagesFromContent: async () => ({ pageCount: null as unknown as number, metadataDoi: null, pages: [] }),
        scanLocalPdfFolder: async () => [],
      },
    };
    await attachManualFullText(containerNoPages, projectId, {
      recordId: rec1Id,
      fileName: 'manual-null-pages.pdf',
      rawContent: SAMPLE_PDF,
    });
  });
});
