import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { getRecordSourceDetail } from '../use-cases/review-source-use-cases';
import type { StoredFile } from '@/domain/fulltext/fulltext-rules';

describe('m4-5 getRecordSourceDetail use case', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let recordId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m4-5-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const projRes = createProject(container, {
      name: 'Review Source Test',
      description: 'Test project for source endpoint',
    });
    if (!projRes.ok) throw new Error('Failed to create test project');
    projectId = projRes.value.id;

    const recRes = createManualRecord(container, projectId, {
      title: 'Deep Learning for Systematic Reviews',
      authors: 'Alice Smith, Bob Jones',
      year: '2024',
      doi: '10.1000/182',
      abstract: 'A study on deep learning...',
    });
    if (!recRes.ok) throw new Error('Failed to create test record');
    recordId = recRes.value.recordId!;
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('returns NOT_FOUND if project does not exist', () => {
    const res = getRecordSourceDetail(container, 'non-existent', recordId);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('NOT_FOUND');
  });

  it('returns NOT_FOUND if record does not exist', () => {
    const res = getRecordSourceDetail(container, projectId, 'non-existent-rec');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('NOT_FOUND');
  });

  it('returns empty source when record has no files attached', () => {
    const res = getRecordSourceDetail(container, projectId, recordId);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.recordId).toBe(recordId);
      expect(res.value.activeFile).toBeNull();
      expect(res.value.fileCheck).toBeNull();
      expect(res.value.fileDecision).toBeNull();
      expect(res.value.fileNeedsCheck).toBe(false);
      expect(res.value.pages).toEqual([]);
    }
  });

  it('returns active file and pages when file is confirmed', () => {
    const fileId = 'file-01';
    const file: StoredFile = {
      id: fileId,
      projectId,
      recordId,
      relativePath: 'test.pdf',
      fileName: 'test.pdf',
      fileSha256: 'sha-01',
      sizeBytes: 1234,
      pageCount: 2,
      matchedBy: 'MANUAL',
      createdAt: '2026-10-24T10:00:00.000Z',
    };
    const pages = [
      {
        id: 'p-1',
        projectId,
        fileId,
        pageNumber: 1,
        textRaw: 'Introduction page 1',
        textNorm: 'introduction page 1',
        createdAt: '2026-10-24T10:00:00.000Z',
      },
      {
        id: 'p-2',
        projectId,
        fileId,
        pageNumber: 2,
        textRaw: 'Methods page 2',
        textNorm: 'methods page 2',
        createdAt: '2026-10-24T10:00:00.000Z',
      },
    ];

    container.fulltexts.insertFileWithTextsAndEvent(
      projectId,
      file,
      pages,
      {
        id: 'ev-1',
        projectId,
        recordId,
        status: 'RETRIEVED',
        source: 'MANUAL',
        notRetrievedReason: null,
        fileId,
        detailJson: '{}',
        createdAt: '2026-10-24T10:00:00.000Z',
      }
    );

    container.fulltexts.insertFileCheckDecision(projectId, {
      id: 'fcd-1',
      projectId,
      fileId,
      action: 'CONFIRM',
      note: 'Confirmed by reviewer',
      actor: 'HUMAN',
      createdAt: '2026-10-24T10:05:00.000Z',
    });

    const res = getRecordSourceDetail(container, projectId, recordId);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.activeFile?.id).toBe(fileId);
      expect(res.value.fileDecision?.action).toBe('CONFIRM');
      expect(res.value.fileNeedsCheck).toBe(false);
      expect(res.value.pages.length).toBe(2);
      expect(res.value.pages[0]?.textRaw).toBe('Introduction page 1');
    }
  });

  it('excludes rejected file as active file', () => {
    const fileId = 'file-rejected';
    const file: StoredFile = {
      id: fileId,
      projectId,
      recordId,
      relativePath: 'wrong.pdf',
      fileName: 'wrong.pdf',
      fileSha256: 'sha-02',
      sizeBytes: 500,
      pageCount: 1,
      matchedBy: 'MANUAL',
      createdAt: '2026-10-24T10:00:00.000Z',
    };

    container.fulltexts.insertFileWithTextsAndEvent(
      projectId,
      file,
      [],
      {
        id: 'ev-2',
        projectId,
        recordId,
        status: 'RETRIEVED',
        source: 'MANUAL',
        notRetrievedReason: null,
        fileId,
        detailJson: '{}',
        createdAt: '2026-10-24T10:00:00.000Z',
      }
    );

    container.fulltexts.insertFileCheckDecision(projectId, {
      id: 'fcd-2',
      projectId,
      fileId,
      action: 'REJECT',
      note: 'Wrong paper',
      actor: 'HUMAN',
      createdAt: '2026-10-24T10:05:00.000Z',
    });

    const res = getRecordSourceDetail(container, projectId, recordId);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.activeFile).toBeNull();
      expect(res.value.pages).toEqual([]);
      expect(res.value.fileDecision?.action).toBe('REJECT');
      expect(res.value.fileNeedsCheck).toBe(true);
    }
  });
});
