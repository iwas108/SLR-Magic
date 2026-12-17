import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { ALL_FULLTEXT_QUEUE_FILTERS, getFullTextFilterCount } from '../use-cases/fulltext-sort';
import { getFullTextWorkbench } from '../use-cases/fulltext-use-cases';

describe('FullText Workbench Filter Counts Parity', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-ft-parity-test-'));
    fs.mkdirSync(path.join(tempDir, 'pdfs'), { recursive: true });
    process.env.SLR_PDF_ROOT = tempDir;

    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const proj = createProject(container, {
      name: 'Filter Parity Test',
      description: 'Asserts filter count == listed rows across all filter options',
    });
    if (!proj.ok) throw new Error('Failed to create project');
    projectId = proj.value.id;
  });

  afterEach(() => {
    container.close();
    delete process.env.SLR_PDF_ROOT;
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  function insertRecord(recId: string, doi: string | null) {
    const now = '2026-11-24T12:00:00.000Z';
    container.sqlite
      .prepare('INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, doi_norm, created_at, updated_at) VALUES (?, ?, ?, ?, 2024, \'Author\', \'Venue\', ?, ?, ?, ?)')
      .run(recId, projectId, `Paper ${recId}`, `paper ${recId}`, doi, doi ? doi.toLowerCase() : null, now, now);
  }

  function attachFile(opts: {
    recId: string;
    fileId: string;
    createdAt?: string;
    checkStatus?: 'OK' | 'NEEDS_REVIEW' | 'INVALID';
    decision?: 'CONFIRM' | 'REJECT' | 'REPLACE';
    v1?: boolean;
    v2?: boolean;
  }) {
    const ts = opts.createdAt ?? '2026-11-24T12:00:00.000Z';
    container.sqlite
      .prepare('INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 1024, 1, \'MANUAL\', ?)')
      .run(opts.fileId, projectId, opts.recId, `pdfs/${opts.fileId}.pdf`, `${opts.fileId}.pdf`, `sha-${opts.fileId}`, ts);
    container.sqlite
      .prepare('INSERT INTO retrieval_events (id, project_id, record_id, status, source, file_id, detail_json, created_at) VALUES (?, ?, ?, \'RETRIEVED\', \'MANUAL\', ?, \'{}\', ?)')
      .run(`evt-${opts.fileId}`, projectId, opts.recId, opts.fileId, ts);
    if (opts.checkStatus) {
      container.sqlite
        .prepare('INSERT INTO file_checks (id, project_id, file_id, status, reasons_json, matched_rule, settings_json, settings_hash, checked_at) VALUES (?, ?, ?, ?, \'["possible wrong PDF"]\', \'NONE\', \'{}\', \'hash\', ?)')
        .run(`chk-${opts.fileId}`, projectId, opts.fileId, opts.checkStatus, ts);
    }
    if (opts.decision) {
      container.sqlite
        .prepare('INSERT INTO file_check_decisions (id, project_id, file_id, action, note, actor, created_at) VALUES (?, ?, ?, ?, \'note\', \'HUMAN\', ?)')
        .run(`dec-${opts.fileId}`, projectId, opts.fileId, opts.decision, ts);
    }
    if (opts.v1) {
      container.sqlite
        .prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 1, \'v1\', \'v1\', ?)')
        .run(`${opts.fileId}-v1`, projectId, opts.fileId, ts);
    }
    if (opts.v2) {
      container.sqlite
        .prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 2, \'v2\', \'v2\', ?)')
        .run(`${opts.fileId}-v2`, projectId, opts.fileId, ts);
    }
  }

  it('guarantees filterCounts match listed rows for every filter option with Stage 1 sought records', () => {
    const now = '2026-11-24T12:00:00.000Z';
    const protRes = seedProtocolFromDocs(container, projectId);
    expect(protRes.ok).toBe(true);
    if (!protRes.ok) return;
    const pvId = protRes.value.id;

    const setStage1 = (recId: string, decision: 'INCLUDE' | 'EXCLUDE') => {
      container.sqlite
        .prepare('INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, protocol_version_id, created_at) VALUES (?, ?, ?, \'STAGE_1\', \'STANDARD\', ?, ?, ?)')
        .run(`hd-${recId}`, projectId, recId, decision, pvId, now);
    };

    insertRecord('rec-sought-pending', null);
    setStage1('rec-sought-pending', 'INCLUDE');

    insertRecord('rec-sought-not-ret', '10.1000/not-ret');
    setStage1('rec-sought-not-ret', 'INCLUDE');
    container.sqlite
      .prepare('INSERT INTO retrieval_events (id, project_id, record_id, status, source, not_retrieved_reason, detail_json, created_at) VALUES (?, ?, ?, \'NOT_RETRIEVED\', \'MANUAL\', \'NO_ACCESS\', \'{}\', ?)')
      .run('evt-not-ret', projectId, 'rec-sought-not-ret', now);

    insertRecord('rec-sought-notext-nocheck', '10.1000/notext');
    setStage1('rec-sought-notext-nocheck', 'INCLUDE');
    attachFile({ recId: 'rec-sought-notext-nocheck', fileId: 'f-notext' });

    insertRecord('rec-sought-v1-ok', '10.1000/v1ok');
    setStage1('rec-sought-v1-ok', 'INCLUDE');
    attachFile({ recId: 'rec-sought-v1-ok', fileId: 'f-v1ok', checkStatus: 'OK', v1: true });

    insertRecord('6BJ13H07', '10.1000/6bj');
    setStage1('6BJ13H07', 'INCLUDE');
    attachFile({ recId: '6BJ13H07', fileId: 'f-6bj', checkStatus: 'NEEDS_REVIEW', v1: true, v2: true });

    insertRecord('rec-sought-confirm-warn', '10.1000/cwarn');
    setStage1('rec-sought-confirm-warn', 'INCLUDE');
    attachFile({ recId: 'rec-sought-confirm-warn', fileId: 'f-cwarn', checkStatus: 'NEEDS_REVIEW', decision: 'CONFIRM', v1: true, v2: true });

    insertRecord('rec-sought-reject-warn', '10.1000/rwarn');
    setStage1('rec-sought-reject-warn', 'INCLUDE');
    attachFile({ recId: 'rec-sought-reject-warn', fileId: 'f-rwarn', checkStatus: 'NEEDS_REVIEW', decision: 'REJECT', v1: true, v2: true });

    insertRecord('rec-sought-replace-inv', '10.1000/rinv');
    setStage1('rec-sought-replace-inv', 'INCLUDE');
    attachFile({ recId: 'rec-sought-replace-inv', fileId: 'f-rinv', checkStatus: 'INVALID', decision: 'REPLACE', v1: true, v2: true });

    insertRecord('rec-sought-multi', '10.1000/multi');
    setStage1('rec-sought-multi', 'INCLUDE');
    attachFile({ recId: 'rec-sought-multi', fileId: 'f-multi-1', createdAt: '2026-11-24T12:00:00.000Z', checkStatus: 'NEEDS_REVIEW', v1: true });
    attachFile({ recId: 'rec-sought-multi', fileId: 'f-multi-2', createdAt: '2026-11-24T12:05:00.000Z', checkStatus: 'OK', decision: 'CONFIRM', v1: true, v2: true });

    // Non-sought (Stage 1 EXCLUDE) attached file flagged NEEDS_REVIEW must not inflate HYGIENE_FLAGGED
    insertRecord('rec-excluded-flagged', '10.1000/excl');
    setStage1('rec-excluded-flagged', 'EXCLUDE');
    attachFile({ recId: 'rec-excluded-flagged', fileId: 'f-excl', checkStatus: 'NEEDS_REVIEW', v1: true, v2: true });

    const wbBase = getFullTextWorkbench(container, projectId, { limit: 500 });
    expect(wbBase.ok).toBe(true);
    if (!wbBase.ok || !wbBase.value.filterCounts) return;
    const counts = wbBase.value.filterCounts;

    const wbHygiene = getFullTextWorkbench(container, projectId, { filter: 'HYGIENE_FLAGGED', limit: 500 });
    expect(wbHygiene.ok).toBe(true);
    if (wbHygiene.ok) {
      expect(wbHygiene.value.items.map((i) => i.record.id)).toEqual(['6BJ13H07']);
    }
    expect(counts.hygieneFlagged).toBe(1);
    expect(counts.allAttached).toBe(8);
    expect(wbBase.value.totalAttachedFiles).toBe(9);

    for (const filter of ALL_FULLTEXT_QUEUE_FILTERS) {
      const wb = getFullTextWorkbench(container, projectId, { filter, limit: 500 });
      expect(wb.ok).toBe(true);
      if (!wb.ok) continue;
      const expectedCount = getFullTextFilterCount(counts, filter);
      expect(wb.value.totalCount).toBe(expectedCount);
      expect(wb.value.items).toHaveLength(expectedCount);
    }
  });

  it('guarantees filterCounts match listed rows for every filter option when no Stage 1 sought records exist', () => {
    insertRecord('rec-ok', '10.1000/ok');
    attachFile({ recId: 'rec-ok', fileId: 'f-ok', checkStatus: 'OK', v1: true, v2: true });
    attachFile({ recId: 'rec-ok', fileId: 'f-ok-2', createdAt: '2026-11-24T12:10:00.000Z', checkStatus: 'OK', v2: true });

    insertRecord('rec-warn', '10.1000/warn');
    attachFile({ recId: 'rec-warn', fileId: 'f-warn', checkStatus: 'NEEDS_REVIEW', v1: true, v2: true });

    insertRecord('rec-inv', '10.1000/inv');
    attachFile({ recId: 'rec-inv', fileId: 'f-inv', checkStatus: 'INVALID', v1: true });

    insertRecord('rec-rej', '10.1000/rej');
    attachFile({ recId: 'rec-rej', fileId: 'f-rej', checkStatus: 'NEEDS_REVIEW', decision: 'REJECT', v1: true, v2: true });

    const wbBase = getFullTextWorkbench(container, projectId, { limit: 500 });
    expect(wbBase.ok).toBe(true);
    if (!wbBase.ok || !wbBase.value.filterCounts) return;
    const counts = wbBase.value.filterCounts;

    expect(counts.allAttached).toBe(4);
    expect(wbBase.value.totalAttachedFiles).toBe(5);

    for (const filter of ALL_FULLTEXT_QUEUE_FILTERS) {
      const wb = getFullTextWorkbench(container, projectId, { filter, limit: 500 });
      expect(wb.ok).toBe(true);
      if (!wb.ok) continue;
      const expectedCount = getFullTextFilterCount(counts, filter);
      expect(wb.value.totalCount).toBe(expectedCount);
      expect(wb.value.items).toHaveLength(expectedCount);
    }
  });
});
