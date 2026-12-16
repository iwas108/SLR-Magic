import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { getFullTextWorkbench } from '../use-cases/fulltext-use-cases';

describe('FullText Workbench V2 Filtering and Sorting', () => {
  let tempDir: string;
  let pdfRootDir: string;
  let container: AppContainer;
  let projectId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-wb-v2-test-'));
    pdfRootDir = path.join(tempDir, 'pdfs');
    fs.mkdirSync(pdfRootDir, { recursive: true });
    process.env.SLR_PDF_ROOT = tempDir;

    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const proj = createProject(container, {
      name: 'Fulltext Workbench Test',
      description: 'Testing V2 filters and sorting',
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

  function seedFile(fileId: string, relPath: string, v1Text?: string, v2Text?: string) {
    const now = new Date().toISOString();
    const diskPath = path.join(tempDir, relPath);
    fs.mkdirSync(path.dirname(diskPath), { recursive: true });
    fs.writeFileSync(diskPath, 'dummy pdf binary');

    container.sqlite
      .prepare('INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, created_at, updated_at) VALUES (?, ?, ?, ?, 2024, \'Author\', \'Venue\', ?, ?, ?)')
      .run(`rec-${fileId}`, projectId, `Paper ${fileId}`, `paper ${fileId}`, `10.1234/${fileId}`, now, now);

    container.sqlite
      .prepare('INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 1024, 1, \'MANUAL\', ?)')
      .run(fileId, projectId, `rec-${fileId}`, relPath, `${fileId}.pdf`, `sha-${fileId}`, now);

    container.sqlite
      .prepare('INSERT INTO retrieval_events (id, project_id, record_id, status, source, file_id, detail_json, created_at) VALUES (?, ?, ?, \'RETRIEVED\', \'MANUAL\', ?, \'{}\', ?)')
      .run(`evt-${fileId}`, projectId, `rec-${fileId}`, fileId, now);

    container.sqlite
      .prepare('INSERT INTO file_checks (id, project_id, file_id, status, reasons_json, matched_rule, settings_json, settings_hash, checked_at) VALUES (?, ?, ?, \'OK\', \'[]\', \'DOI\', \'{}\', \'hash\', ?)')
      .run(`chk-${fileId}`, projectId, fileId, now);

    if (v1Text) {
      container.sqlite
        .prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 1, ?, ?, ?)')
        .run(`${fileId}-p1-v1`, projectId, fileId, v1Text, v1Text, now);
    }
    if (v2Text) {
      container.sqlite
        .prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 2, ?, ?, ?)')
        .run(`${fileId}-p1-v2`, projectId, fileId, v2Text, v2Text, now);
    }
  }

  it('filters by NEEDS_V2, provides filterCounts, and sorts columns across the project', () => {
    seedFile('file-v1', 'pdfs/file-v1.pdf', 'only v1 text');
    seedFile('file-v2', 'pdfs/file-v2.pdf', 'v1 text', 'v2 text extracted');

    const wbAll = getFullTextWorkbench(container, projectId);
    expect(wbAll.ok).toBe(true);
    if (!wbAll.ok) return;

    expect(wbAll.value.filterCounts?.needsV2).toBe(1);
    expect(wbAll.value.filterCounts?.allAttached).toBe(2);

    const wbNeedsV2 = getFullTextWorkbench(container, projectId, { filter: 'NEEDS_V2' });
    expect(wbNeedsV2.ok).toBe(true);
    if (!wbNeedsV2.ok) return;

    expect(wbNeedsV2.value.items).toHaveLength(1);
    expect(wbNeedsV2.value.items[0]?.record.id).toBe('rec-file-v1');
    expect(wbNeedsV2.value.items[0]?.needsV2).toBe(true);
    expect(wbNeedsV2.value.items[0]?.extractorVersion).toBe(1);

    const wbSortedAsc = getFullTextWorkbench(container, projectId, {
      sortBy: 'extractorVersion',
      sortDir: 'asc',
    });
    expect(wbSortedAsc.ok).toBe(true);
    if (!wbSortedAsc.ok) return;
    expect(wbSortedAsc.value.items[0]?.record.id).toBe('rec-file-v1');

    const wbSortedDesc = getFullTextWorkbench(container, projectId, {
      sortBy: 'extractorVersion',
      sortDir: 'desc',
    });
    expect(wbSortedDesc.ok).toBe(true);
    if (!wbSortedDesc.ok) return;
    expect(wbSortedDesc.value.items[0]?.record.id).toBe('rec-file-v2');
  });

  it('does not flag record as needsV2 if its active confirmed file has v2 text despite superseded v1 file', () => {
    const multiRecId = 'rec-multi';
    const now = '2026-11-02T12:00:00.000Z';
    const later = '2026-11-02T12:05:00.000Z';

    container.sqlite
      .prepare('INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, created_at, updated_at) VALUES (?, ?, ?, ?, 2026, \'Author\', \'Venue\', ?, ?, ?)')
      .run(multiRecId, projectId, 'Multi File Title', 'multi file title', '10.1234/multi', now, now);

    // Old superseded file with only v1 text
    container.sqlite
      .prepare('INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 100, 5, \'MANUAL\', ?)')
      .run('f-old', projectId, multiRecId, 'pdfs/f-old.pdf', 'old.pdf', 'sha-old', now);
    container.sqlite
      .prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 1, ?, ?, ?)')
      .run('f-old-p1-v1', projectId, 'f-old', 'v1 text', 'v1 text', now);

    // New file with v2 text
    container.sqlite
      .prepare('INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 200, 5, \'MANUAL\', ?)')
      .run('f-new', projectId, multiRecId, 'pdfs/f-new.pdf', 'new.pdf', 'sha-new', later);
    container.sqlite
      .prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 2, ?, ?, ?)')
      .run('f-new-p1-v2', projectId, 'f-new', 'v2 text', 'v2 text', later);

    // Confirm new file
    container.sqlite
      .prepare('INSERT INTO file_check_decisions (id, project_id, file_id, action, note, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('dec-f-new', projectId, 'f-new', 'CONFIRM', 'confirmed paper', 'HUMAN', later);

    const wb = getFullTextWorkbench(container, projectId, { query: 'Multi File Title' });
    expect(wb.ok).toBe(true);
    if (!wb.ok) return;

    const item = wb.value.items.find((i) => i.record.id === multiRecId);
    expect(item).toBeDefined();
    expect(item?.needsV2).toBe(false);
    expect(item?.extractorVersion).toBe(2);
    expect(item?.retrieval.activeFile?.id).toBe('f-new');
  });

  it('excludes confirmed/rejected/replaced files from CHECK_NEEDS_REVIEW and HYGIENE_FLAGGED, and lists confirmed warned files in CONFIRMED_WITH_WARNINGS', () => {
    const now = '2026-11-24T12:00:00.000Z';
    const seedCheckedFile = (
      fileId: string,
      checkStatus: 'OK' | 'NEEDS_REVIEW' | 'INVALID',
      decision?: 'CONFIRM' | 'REJECT' | 'REPLACE'
    ) => {
      seedFile(fileId, `pdfs/${fileId}.pdf`, 'v1 text', 'v2 text');
      container.sqlite
        .prepare('UPDATE file_checks SET status = ? WHERE file_id = ?')
        .run(checkStatus, fileId);
      if (decision) {
        container.sqlite
          .prepare('INSERT INTO file_check_decisions (id, project_id, file_id, action, note, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(`dec-${fileId}`, projectId, fileId, decision, 'test note', 'HUMAN', now);
      }
    };

    seedCheckedFile('f-pending-review', 'NEEDS_REVIEW');
    seedCheckedFile('f-confirmed-review', 'NEEDS_REVIEW', 'CONFIRM');
    seedCheckedFile('f-confirmed-invalid', 'INVALID', 'CONFIRM');
    seedCheckedFile('f-rejected-review', 'NEEDS_REVIEW', 'REJECT');
    seedCheckedFile('f-replaced-invalid', 'INVALID', 'REPLACE');
    seedCheckedFile('f-confirmed-ok', 'OK', 'CONFIRM');

    const wbReview = getFullTextWorkbench(container, projectId, { filter: 'CHECK_NEEDS_REVIEW' });
    expect(wbReview.ok).toBe(true);
    if (!wbReview.ok) return;
    expect(wbReview.value.items.map((i) => i.record.id)).toEqual(['rec-f-pending-review']);
    expect(wbReview.value.filterCounts?.checkNeedsReview).toBe(1);
    expect(wbReview.value.filterCounts?.hygieneFlagged).toBe(1);
    expect(wbReview.value.filterCounts?.checkInvalid).toBe(0);
    expect(wbReview.value.filterCounts?.confirmedWithWarnings).toBe(2);

    const wbHygiene = getFullTextWorkbench(container, projectId, { filter: 'HYGIENE_FLAGGED' });
    expect(wbHygiene.ok).toBe(true);
    if (!wbHygiene.ok) return;
    expect(wbHygiene.value.items.map((i) => i.record.id)).toEqual(['rec-f-pending-review']);

    const wbConfirmedWarn = getFullTextWorkbench(container, projectId, { filter: 'CONFIRMED_WITH_WARNINGS' });
    expect(wbConfirmedWarn.ok).toBe(true);
    if (!wbConfirmedWarn.ok) return;
    expect(wbConfirmedWarn.value.items.map((i) => i.record.id).sort()).toEqual([
      'rec-f-confirmed-invalid',
      'rec-f-confirmed-review',
    ]);
  });
});
