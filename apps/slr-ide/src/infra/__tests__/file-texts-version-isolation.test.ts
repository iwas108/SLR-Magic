import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { getRecordSourceDetail } from '@/application/use-cases/review-source-use-cases';
import { runFileCheckForStoredFile } from '@/application/use-cases/fulltext-ingest';
import { getFullTextWorkbench } from '@/application/use-cases/fulltext-use-cases';
import {
  loadRecordFullTextContext,
  loadRecordPdfDocument,
} from '@/application/use-cases/run-stage-helper';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { reviewCodingRecord } from '@/application/use-cases/coding-review-use-cases';
import type { StoredFile } from '@/domain/fulltext/fulltext-rules';

describe('file-texts version isolation (A1 invariant)', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let recordId: string;
  let fileId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-version-isolation-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const projRes = createProject(container, {
      name: 'Version Isolation Test',
      description: 'Tests that unversioned reads never mix v1 and v2 text',
    });
    if (!projRes.ok) throw new Error('Failed to create test project');
    projectId = projRes.value.id;

    const recRes = createManualRecord(container, projectId, {
      title: 'Target Paper on Methods',
      authors: 'Researcher A',
      year: '2025',
      doi: '10.1234/target.1',
      abstract: 'Abstract text...',
    });
    if (!recRes.ok) throw new Error('Failed to create test record');
    recordId = recRes.value.recordId!;

    fileId = 'file-test-01';
    const storedFile: StoredFile = {
      id: fileId,
      projectId,
      recordId,
      fileName: 'test-paper.pdf',
      relativePath: 'pdfs/test-paper.pdf',
      fileSha256: 'a'.repeat(64),
      sizeBytes: 1024,
      pageCount: 2,
      matchedBy: 'MANUAL',
      createdAt: '2026-10-30T10:00:00.000Z',
    };

    container.fulltexts.insertFileWithTextsAndEvent(
      projectId,
      storedFile,
      [
        {
          id: `${fileId}-p1-v1`,
          projectId,
          fileId,
          pageNumber: 1,
          textRaw: 'Page 1 raw text v1 (legacy extraction)',
          textNorm: 'Page 1 raw text v1 (legacy extraction)',
          extractorVersion: 1,
          createdAt: '2026-10-30T10:00:00.000Z',
        },
        {
          id: `${fileId}-p2-v1`,
          projectId,
          fileId,
          pageNumber: 2,
          textRaw: 'Page 2 raw text v1 (legacy extraction)',
          textNorm: 'Page 2 raw text v1 (legacy extraction)',
          extractorVersion: 1,
          createdAt: '2026-10-30T10:00:00.000Z',
        },
      ],
      {
        id: 'event-01',
        projectId,
        recordId,
        status: 'RETRIEVED',
        source: 'MANUAL',
        notRetrievedReason: null,
        fileId,
        detailJson: '{}',
        createdAt: '2026-10-30T10:00:00.000Z',
      },
      {
        id: 'chk-01',
        projectId,
        fileId,
        status: 'OK',
        reasonsJson: '[]',
        titleSimilarity: 1.0,
        matchedRule: 'TITLE_MATCH',
        settingsJson: '{}',
        settingsHash: 'abc',
        checkedAt: '2026-10-30T10:00:00.000Z',
      }
    );

    container.fulltexts.insertFileCheckDecision(projectId, {
      id: 'fcd-01',
      projectId,
      fileId,
      action: 'CONFIRM',
      note: 'Confirmed test paper',
      actor: 'test-runner',
      createdAt: '2026-10-30T10:00:00.000Z',
    });
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('works correctly when only v1 texts exist', async () => {
    // 1. Direct repo query without version
    const repoPages = container.fulltexts.listFileTextsByFile(projectId, fileId);
    expect(repoPages).toHaveLength(2);
    expect(repoPages.map((p) => p.extractorVersion)).toEqual([1, 1]);

    // 2. listAllFileTexts
    const allPages = container.fulltexts.listAllFileTexts(projectId);
    expect(allPages).toHaveLength(2);
    expect(allPages.map((p) => p.extractorVersion)).toEqual([1, 1]);

    // 3. run-stage-helper
    const fullTextRes = loadRecordFullTextContext(container, projectId, recordId);
    expect(fullTextRes.fullText).toContain('Page 1 raw text v1');
    expect(fullTextRes.fullText).toContain('Page 2 raw text v1');
    expect(fullTextRes.fullText.split('[Page 1]').length - 1).toBe(1);

    const pdfDocRes = loadRecordPdfDocument(container, projectId, recordId);
    expect(pdfDocRes.pageCount).toBe(2);

    // 4. review-source
    const sourceRes = getRecordSourceDetail(container, projectId, recordId);
    expect(sourceRes.ok).toBe(true);
    if (sourceRes.ok) {
      expect(sourceRes.value.pages).toHaveLength(2);
      expect(sourceRes.value.pages.map((p) => p.extractorVersion)).toEqual([1, 1]);
    }

    // 5. ingest check & workbench page count
    const checkRes = runFileCheckForStoredFile(container, projectId, fileId);
    expect(checkRes.ok).toBe(true);

    const wbRes = getFullTextWorkbench(container, projectId, { selectedRecordId: recordId });
    expect(wbRes.ok).toBe(true);
    if (wbRes.ok) {
      const selectedItem = wbRes.value.items.find((i) => i.record.id === recordId);
      expect(selectedItem?.retrieval.hygiene?.pageCount).toBe(2);
    }
  });

  it('returns exactly one copy of each page (v2) when both v1 and v2 exist', async () => {
    // Insert v2 page texts for the same file
    container.fulltexts.insertFileTexts(projectId, [
      {
        id: `${fileId}-p1-v2`,
        projectId,
        fileId,
        pageNumber: 1,
        textRaw: 'Page 1 raw text v2 (new pdfplumber extraction)',
        textNorm: 'Page 1 raw text v2 (new pdfplumber extraction)',
        extractorVersion: 2,
        createdAt: '2026-10-30T11:00:00.000Z',
      },
      {
        id: `${fileId}-p2-v2`,
        projectId,
        fileId,
        pageNumber: 2,
        textRaw: 'Page 2 raw text v2 (new pdfplumber extraction)',
        textNorm: 'Page 2 raw text v2 (new pdfplumber extraction)',
        extractorVersion: 2,
        createdAt: '2026-10-30T11:00:00.000Z',
      },
    ]);

    // 1. Direct repo query without version returns ONLY v2
    const repoPages = container.fulltexts.listFileTextsByFile(projectId, fileId);
    expect(repoPages).toHaveLength(2);
    expect(repoPages.map((p) => p.extractorVersion)).toEqual([2, 2]);
    expect(repoPages[0]!.textRaw).toBe('Page 1 raw text v2 (new pdfplumber extraction)');
    expect(repoPages[1]!.textRaw).toBe('Page 2 raw text v2 (new pdfplumber extraction)');

    // 2. Explicit version queries still work
    const v1Pages = container.fulltexts.listFileTextsByFile(projectId, fileId, 1);
    expect(v1Pages).toHaveLength(2);
    expect(v1Pages.map((p) => p.extractorVersion)).toEqual([1, 1]);

    const v2Pages = container.fulltexts.listFileTextsByFile(projectId, fileId, 2);
    expect(v2Pages).toHaveLength(2);
    expect(v2Pages.map((p) => p.extractorVersion)).toEqual([2, 2]);

    // 3. listAllFileTexts returns only v2
    const allPages = container.fulltexts.listAllFileTexts(projectId);
    expect(allPages).toHaveLength(2);
    expect(allPages.map((p) => p.extractorVersion)).toEqual([2, 2]);

    // 4. run-stage-helper receives only v2 and pageCount 2 (not 4)
    const fullTextRes = loadRecordFullTextContext(container, projectId, recordId);
    expect(fullTextRes.fullText).toContain('Page 1 raw text v2');
    expect(fullTextRes.fullText).not.toContain('Page 1 raw text v1');
    expect(fullTextRes.fullText.split('[Page 1]').length - 1).toBe(1);

    const pdfDocRes = loadRecordPdfDocument(container, projectId, recordId);
    expect(pdfDocRes.pageCount).toBe(2);

    // 5. review-source returns only v2
    const sourceRes = getRecordSourceDetail(container, projectId, recordId);
    expect(sourceRes.ok).toBe(true);
    if (sourceRes.ok) {
      expect(sourceRes.value.pages).toHaveLength(2);
      expect(sourceRes.value.pages.map((p) => p.extractorVersion)).toEqual([2, 2]);
      expect(sourceRes.value.pages[0]!.textRaw).toContain('v2');
    }

    // 6. ingest check & workbench page count returns 2, not 4
    const checkRes = runFileCheckForStoredFile(container, projectId, fileId);
    expect(checkRes.ok).toBe(true);

    const wbRes = getFullTextWorkbench(container, projectId, { selectedRecordId: recordId });
    expect(wbRes.ok).toBe(true);
    if (wbRes.ok) {
      const selectedItem = wbRes.value.items.find((i) => i.record.id === recordId);
      expect(selectedItem?.retrieval.hygiene?.pageCount).toBe(2);
    }

    // 7. Coding review use case verifies quotes against v2 text
    const seedRes = seedProtocolFromDocs(container, projectId);
    expect(seedRes.ok).toBe(true);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const v1 = seedRes.value;
    const freezeRes = freezeProtocol(container, projectId, v1.id);
    expect(freezeRes.ok).toBe(true);

    container.coding.insertCodingRecord(projectId, {
      id: 'cr-01', projectId, recordId, protocolVersionId: v1.id,
      coderType: 'AI', coderId: 'mock-llm', codebookVersion: '1', codebookSha256: 'abc',
      promptTemplateId: 'stage4', promptHash: 'def', llmAuditLogId: 'log-01',
      payload: {
        fields: { study_design: { codes: ['RCT'], evidence_ids: ['ev-01'], confidence: 'HIGH' } },
        evidence: [{ id: 'ev-01', location: 'Page 1', quote: 'new pdfplumber extraction', page: 1, quote_verified: 'UNVERIFIED' }],
      },
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {} as unknown as import('@/domain/coding/types').CodingDerivedVariables,
      status: 'VALID', supersededBy: null, createdAt: '2026-10-30T10:00:00.000Z',
    });

    const reviewed = reviewCodingRecord(container, {
      projectId, recordId, reviewerId: 'user-01',
      payload: {
        fields: { study_design: { codes: ['RCT'], evidence_ids: ['ev-01'], confidence: 'HIGH' } },
        evidence: [{ id: 'ev-01', location: 'Page 1', quote: 'new pdfplumber extraction', page: 1, quote_verified: 'UNVERIFIED' }],
      },
    });

    expect(reviewed.payload.evidence?.[0]?.quote_verified).toBe('EXACT');
  });
});
