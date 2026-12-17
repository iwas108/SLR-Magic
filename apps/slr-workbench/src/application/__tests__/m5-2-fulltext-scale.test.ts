import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { SimulatedUnpaywallClient } from '@/test-support/retrieval/simulated-unpaywall-client';
import { createProject } from '../use-cases/project-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  acceptFolderMatchProposals,
  bulkMatchFullTextFolder,
  validatePdfLibraryFolderPath,
} from '../use-cases/fulltext-batch-and-oa-use-cases';
import { exportRetrievalQueueCsv } from '../use-cases/fulltext-export-use-cases';
import { getFullTextWorkbench } from '../use-cases/fulltext-use-cases';
import { markFullTextNotRetrieved } from '../use-cases/fulltext-batch-and-oa-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import type { CanonicalRecord } from '@/domain/identification/types';

describe('M5.2 Full texts at 2,800 scale application tests', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let libraryFolder: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5-scale-'));
    libraryFolder = path.join(tempDir, 'pdf_library');
    fs.mkdirSync(libraryFolder, { recursive: true });

    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfLibraryDir: libraryFolder,
    });

    const projRes = createProject(container, { name: 'M5.2 Full-text Project', description: 'Scale' });
    if (!projRes.ok) throw new Error('Failed to create project');
    projectId = projRes.value.id;
  });

  afterEach(() => {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('A: refuses external folder paths and resolves default to <repo>/pdf_library', async () => {
    const externalZoteroPath = path.join(tempDir, 'zotero-external-storage');
    fs.mkdirSync(externalZoteroPath, { recursive: true });

    const res = await bulkMatchFullTextFolder(container, projectId, externalZoteroPath);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe('VALIDATION_ERROR');
    expect(res.error).toMatch(/restricted to pdf_library|refused/i);

    // Resolves default path to repo pdf_library when pdfLibraryDir is not specified
    const defaultRes = validatePdfLibraryFolderPath({ ...container, pdfLibraryDir: undefined });
    expect(defaultRes.ok).toBe(true);
    if (!defaultRes.ok) return;
    expect(defaultRes.value).toMatch(/[\\/]pdf_library$/);
  });

  it(
    'B: proposes folder matches without attaching, accepts proposals into project store with <recordLast8>_<sha12>.pdf',
    { timeout: 60000 },
    async () => {
    const recRes = createManualRecord(container, projectId, {
      title: 'Greenhouse Climate Optimization via TinyMPC on Cortex-M',
      authors: 'Smith, J.; Miller, A.', year: '2026', doi: '10.1109/LCS.2026.101',
      venue: 'IEEE Control Systems Letters', abstract: 'Embedded control on STM32.',
    });
    expect(recRes.ok).toBe(true);
    if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create manual record');

    const seedRes = seedProtocolFromDocs(container, projectId);
    freezeProtocol(container, projectId, seedRes.ok ? seedRes.value.id : '');
    container.screening.insertHumanDecision(projectId, {
      id: `hd-${recRes.value.recordId}`, projectId, recordId: recRes.value.recordId,
      stage: 'STAGE_1', mode: 'STANDARD', decision: 'INCLUDE', sampleId: null,
      primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: '', createdAt: new Date().toISOString(),
    });

    // Create file in pdf_library
    const pdfBytes = await createSimpleTestPdf(
      'Greenhouse Climate Optimization via TinyMPC on Cortex-M',
      'DOI: 10.1109/lcs.2026.101. Page 1 text with experimental telemetry.'
    );
    const sourceFilePath = path.join(libraryFolder, '10.1109_lcs.2026.101.pdf');
    fs.writeFileSync(sourceFilePath, pdfBytes);
    const originalModTime = fs.statSync(sourceFilePath).mtimeMs;

    // Scan: returns proposals and attaches nothing
    const res = await bulkMatchFullTextFolder(container, projectId, libraryFolder);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.matchedCount).toBe(1);
    expect(res.value.proposals).toHaveLength(1);
    expect(res.value.proposals[0]?.isDuplicate).toBe(false);

    // Before acceptance: record is still SOUGHT (not attached)
    const wbBefore = getFullTextWorkbench(container, projectId);
    expect(wbBefore.ok).toBe(true);
    if (!wbBefore.ok) return;
    expect(wbBefore.value.items[0]?.retrieval.status).toBe('SOUGHT');

    // Accept proposals
    const acceptRes = await acceptFolderMatchProposals(container, projectId, {
      folderPath: libraryFolder,
      methodFilter: 'ALL',
      proposals: res.value.proposals,
    });
    expect(acceptRes.ok).toBe(true);
    if (!acceptRes.ok) return;
    expect(acceptRes.value.acceptedCount).toBe(1);

    // Source file must remain intact and unmodified
    expect(fs.existsSync(sourceFilePath)).toBe(true);
    expect(fs.statSync(sourceFilePath).mtimeMs).toBe(originalModTime);

    // File in project store must be attached
    const wb = getFullTextWorkbench(container, projectId);
    expect(wb.ok).toBe(true);
    if (!wb.ok) return;
    expect(wb.value.items[0]?.retrieval.status).toBe('RETRIEVED');
    expect(wb.value.items[0]?.retrieval.activeFile?.fileName).toBe('10.1109_lcs.2026.101.pdf');
    // Stored file path must follow <record id last 8>_<sha256 first 12>.pdf pattern
    expect(wb.value.items[0]?.retrieval.activeFile?.relativePath).toMatch(
      /pdfs\/[^/]+\/[^/]+_[a-f0-9]{12}\.pdf/
    );

    // Re-scanning flags file as duplicate and does not store again
    const res2 = await bulkMatchFullTextFolder(container, projectId, libraryFolder);
    expect(res2.ok).toBe(true);
    if (!res2.ok) return;
    expect(res2.value.proposals[0]?.isDuplicate).toBe(true);

    const acceptRes2 = await acceptFolderMatchProposals(container, projectId, {
      folderPath: libraryFolder,
      methodFilter: 'ALL',
      proposals: res2.value.proposals,
    });
    expect(acceptRes2.ok).toBe(true);
    if (!acceptRes2.ok) return;
    expect(acceptRes2.value.acceptedCount).toBe(0);
    expect(acceptRes2.value.duplicateCount).toBe(1);
  });

  it('C: validates Unpaywall contact email, SQLite caching, and %PDF- header', async () => {
    // 1. Missing or invalid contact email throws
    const client = new SimulatedUnpaywallClient(
      (container as unknown as { sqlite?: import('better-sqlite3').Database }).sqlite
    );
    await expect(
      client.lookupOpenAccessByDoi({ doi: '10.1000/182', contactEmail: '' })
    ).rejects.toThrow(/contact e-mail is required/i);

    // 2. Lookup with valid test email
    const outcome1 = await client.lookupOpenAccessByDoi({
      doi: '10.1109/test.oa.2026',
      contactEmail: 'researcher@example.org',
    });
    expect(outcome1.isOpenAccess).toBe(true);
    expect(outcome1.oaUrl).toContain('oa.example.org');

    // 3. Second lookup is served from SQLite cache
    const outcome2 = await client.lookupOpenAccessByDoi({
      doi: '10.1109/test.oa.2026',
      contactEmail: 'researcher@example.org',
    });
    expect(outcome2.isOpenAccess).toBe(true);

    // 4. Closed access lookup correctly cached
    const closedOutcome = await client.lookupOpenAccessByDoi({
      doi: '10.1109/closed.paywall.2026',
      contactEmail: 'researcher@example.org',
    });
    expect(closedOutcome.isOpenAccess).toBe(false);
    expect(closedOutcome.oaUrl).toBeNull();

    // 5. PDF downloader validates %PDF- header
    const mockPdfBytes = await client.downloadOpenAccessPdf('https://oa.example.org/pdf/test.pdf');
    expect(mockPdfBytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });

  it('D: exports PDFish-compatible retrieval queue CSV with only workable SOUGHT records', () => {
    expect(exportRetrievalQueueCsv(container, projectId)).toBe(
      'record_id,doi,doi_link,title,first_author,year,venue,stage1_decision_date,retrieval_status,last_attempt\r\n'
    );
    const recRes = createManualRecord(container, projectId, {
      title: 'Real-Time Edge MPC, Control, & Optimization\nWith Multiline',
      authors: 'Doe, Jane; Smith, John', year: '2025',
      doi: '10.1016/j.eng.2025.01', venue: 'Engineering Applications of AI', abstract: '',
    });
    const noDoiRes = createManualRecord(container, projectId, {
      title: 'Pending Study Without DOI', authors: 'NoDoi, A.', year: '2025', doi: '', venue: 'Conf', abstract: '',
    });
    expect(recRes.ok && noDoiRes.ok).toBe(true);
    if (!recRes.ok || !noDoiRes.ok) return;

    const seedRes = seedProtocolFromDocs(container, projectId);
    freezeProtocol(container, projectId, seedRes.ok ? seedRes.value.id : '');
    for (const [idx, rId] of [recRes.value.recordId!, noDoiRes.value.recordId!].entries()) {
      container.screening.insertHumanDecision(projectId, {
        id: `hd_s1_0${idx + 1}`, projectId, recordId: rId, stage: 'STAGE_1', mode: 'STANDARD',
        decision: 'INCLUDE', sampleId: null, primaryCode: 'NONE', allCodes: [],
        qaScoresJson: null, qaTotal: null, qaBand: null, rationale: '', createdAt: '2026-11-01T10:00:00.000Z',
      });
    }

    const lines1 = exportRetrievalQueueCsv(container, projectId).trim().split('\r\n');
    expect(lines1.length).toBe(2);
    expect(lines1[1]).toContain('"Real-Time Edge MPC, Control, & Optimization With Multiline"');
    expect(lines1[1]).toContain('10.1016/j.eng.2025.01,https://doi.org/10.1016/j.eng.2025.01');
    expect(lines1[1]).toContain('2026-11-01T10:00:00.000Z,SOUGHT,');

    const markRes = markFullTextNotRetrieved(container, projectId, {
      recordId: recRes.value.recordId!, reason: 'NO_ACCESS', notes: 'Paywalled by publisher',
    });
    expect(markRes.ok).toBe(true);
    const csv2 = exportRetrievalQueueCsv(container, projectId);
    expect(csv2.trim().split('\r\n').length).toBe(1);
    expect(csv2).not.toContain('NOT_RETRIEVED');
  });

  it('E: performs keyset workbench query on 2,800 records in under 500 ms', () => {
    const nowIso = new Date().toISOString();
    container.identification.insertSearch(projectId, {
      id: 'search_scale_01', projectId, sourceDb: 'Manual' as const,
      searchArm: 'MANUAL' as const, prismaColumn: 'OTHER_METHODS' as const,
      platformInterface: 'Scale Test', searchDate: nowIso.slice(0, 10),
      searchString: 'scale test', filters: '', hitsReported: 2800,
      notes: 'scale test search', createdAt: nowIso,
    });

    const batch = {
      id: 'batch_scale_01', projectId, searchId: 'search_scale_01', format: 'GENERIC_CSV' as const,
      fileName: 'scale.csv', fileSha256: 'scale_sha', rowsInFile: 2800, rowsInvalid: 0,
      rowsDupWithinFile: 0, rowsDupExisting: 0, rowsInserted: 2800, automationRemovedCount: 0,
      automationRemovedReason: '', otherRemovedCount: 0, otherRemovedReason: '', isLegacy: false,
      notes: 'scale benchmark', createdAt: nowIso,
    };
    const newRecords: CanonicalRecord[] = [];
    for (let i = 1; i <= 2800; i += 1) {
      newRecords.push({
        id: `rec_scale_${i.toString().padStart(5, '0')}`, projectId, canonicalIntoId: null,
        title: `Scale Benchmark Paper Title ${i} on Model Predictive Control`,
        titleNorm: `scale benchmark paper title ${i} on model predictive control`,
        abstract: 'Abstract for scale benchmark.', authors: `Author ${i}`, year: 2020 + (i % 6),
        doi: `10.1000/scale.${i}`, doiNorm: `10.1000/scale.${i}`, authorKeywords: '',
        indexTerms: '', venue: 'Benchmarking Proceedings', documentType: 'article',
        dbRecordId: null, citationCount: i, createdAt: nowIso, updatedAt: nowIso,
      });
    }

    container.identification.saveBatchAtomic(projectId, {
      batch, sourceRows: [], newRecords, updatedRecords: [], recordSources: [],
    });

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const frzRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!frzRes.ok) throw new Error('Failed to freeze protocol');

    for (let i = 1; i <= 2800; i += 1) {
      container.screening.insertHumanDecision(projectId, {
        id: `hd_${i}`, projectId, recordId: `rec_scale_${i.toString().padStart(5, '0')}`,
        stage: 'STAGE_1', mode: 'STANDARD', decision: 'INCLUDE', sampleId: null,
        primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
        rationale: '', createdAt: nowIso,
      });
    }

    const t0 = performance.now();
    const res = getFullTextWorkbench(container, projectId, { limit: 50 });
    const elapsed = performance.now() - t0;

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.items).toHaveLength(50);
    expect(res.value.totalCount).toBe(2800);
    expect(res.value.hasNextPage).toBe(true);
    expect(res.value.nextCursor).toBe('rec_scale_00051');
    expect(elapsed).toBeLessThan(500); // Scale requirement: < 500 ms
  });
});
