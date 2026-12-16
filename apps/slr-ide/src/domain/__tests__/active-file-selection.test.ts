import { describe, expect, it } from 'vitest';
import type { StoredFile } from '../fulltext/fulltext-rules';
import type { FileCheckDecisionAction } from '../fulltext/pdf-checks';
import { selectActiveFileForRecord } from '../fulltext/active-file-selection';

function makeFile(id: string, recordId: string, createdAt: string): StoredFile {
  return {
    id,
    projectId: 'p1',
    recordId,
    relativePath: `pdfs/p1/${id}.pdf`,
    fileName: `${id}.pdf`,
    fileSha256: `sha-${id}`,
    sizeBytes: 1024,
    pageCount: 10,
    matchedBy: 'MANUAL',
    createdAt,
  };
}

describe('selectActiveFileForRecord', () => {
  it('returns null when record has no files', () => {
    const res = selectActiveFileForRecord({
      recordId: 'rec-1',
      files: [],
    });
    expect(res).toBeNull();
  });

  it('does not choose a rejected file', () => {
    const f1 = makeFile('f1', 'rec-1', '2026-10-24T10:00:00Z');
    const decisions = new Map<string, { action: FileCheckDecisionAction }>([
      ['f1', { action: 'REJECT' }],
    ]);

    const res = selectActiveFileForRecord({
      recordId: 'rec-1',
      files: [f1],
      getFileDecision: (id) => decisions.get(id),
    });
    expect(res).toBeNull();
  });

  it('does not choose a replaced file', () => {
    const f1 = makeFile('f1', 'rec-1', '2026-10-24T10:00:00Z');
    const decisions = new Map<string, { action: FileCheckDecisionAction }>([
      ['f1', { action: 'REPLACE' }],
    ]);

    const res = selectActiveFileForRecord({
      recordId: 'rec-1',
      files: [f1],
      getFileDecision: (id) => decisions.get(id),
    });
    expect(res).toBeNull();
  });

  it('chooses the latest confirmed file', () => {
    const f1 = makeFile('f1', 'rec-1', '2026-10-24T10:00:00Z');
    const f2 = makeFile('f2', 'rec-1', '2026-10-24T11:00:00Z');
    const decisions = new Map<string, { action: FileCheckDecisionAction }>([
      ['f1', { action: 'CONFIRM' }],
      ['f2', { action: 'CONFIRM' }],
    ]);

    const res = selectActiveFileForRecord({
      recordId: 'rec-1',
      files: [f1, f2],
      getFileDecision: (id) => decisions.get(id),
    });
    expect(res).toBe(f2);
  });

  it('prefers a confirmed file over an unreviewed later file or rejected later file', () => {
    const f1 = makeFile('f1', 'rec-1', '2026-10-24T10:00:00Z');
    const f2 = makeFile('f2', 'rec-1', '2026-10-24T11:00:00Z');
    const decisions = new Map<string, { action: FileCheckDecisionAction }>([
      ['f1', { action: 'CONFIRM' }],
      ['f2', { action: 'REJECT' }],
    ]);

    const res = selectActiveFileForRecord({
      recordId: 'rec-1',
      files: [f1, f2],
      getFileDecision: (id) => decisions.get(id),
    });
    expect(res).toBe(f1);
  });

  it('chooses the latest valid file when none are explicitly confirmed', () => {
    const f1 = makeFile('f1', 'rec-1', '2026-10-24T10:00:00Z');
    const f2 = makeFile('f2', 'rec-1', '2026-10-24T11:00:00Z');

    const res = selectActiveFileForRecord({
      recordId: 'rec-1',
      files: [f1, f2],
    });
    expect(res).toBe(f2);
  });
});
