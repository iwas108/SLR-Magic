import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import {
  previewReextractFullTextsV2,
  reextractFullTextsV2,
} from '../use-cases/fulltext-reextract-use-cases';

describe('Re-extract full texts v2 - Superseded files handling', () => {
  let tempDir: string;
  let pdfRootDir: string;
  let container: AppContainer;
  let projectId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-reextract-sup-test-'));
    pdfRootDir = path.join(tempDir, 'pdfs');
    fs.mkdirSync(pdfRootDir, { recursive: true });
    process.env.SLR_PDF_ROOT = tempDir;

    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const proj = createProject(container, {
      name: 'Fulltext Re-extract Superseded Test',
      description: 'Testing superseded files handling',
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

  it('skips superseded missing file when the record already has confirmed v2 text', async () => {
    const multiRecId = 'rec-superseded';
    const now = '2026-11-02T13:00:00.000Z';
    const later = '2026-11-02T13:05:00.000Z';

    container.sqlite
      .prepare('INSERT INTO records (id, project_id, title, title_norm, year, authors, venue, doi, created_at, updated_at) VALUES (?, ?, ?, ?, 2026, \'Author\', \'Venue\', ?, ?, ?)')
      .run(multiRecId, projectId, 'Superseded Test', 'superseded test', '10.1234/superseded', now, now);

    // Old file: missing on disk, only v1 text
    container.sqlite
      .prepare('INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 100, 5, \'MANUAL\', ?)')
      .run('f-missing-old', projectId, multiRecId, 'pdfs/f-missing-old.pdf', 'old.pdf', 'sha-missing-old', now);
    container.sqlite
      .prepare('INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 1, ?, ?, ?)')
      .run('f-missing-old-p1-v1', projectId, 'f-missing-old', 'v1 text', 'v1 text', now);

    // Active new file: has v2 text and confirmed
    seedFile('f-active-new', 'pdfs/f-active-new.pdf', 'v1 text', 'v2 text');
    container.sqlite
      .prepare('UPDATE files SET record_id = ?, created_at = ? WHERE id = ?')
      .run(multiRecId, later, 'f-active-new');
    container.sqlite
      .prepare('INSERT INTO file_check_decisions (id, project_id, file_id, action, note, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('dec-f-active', projectId, 'f-active-new', 'CONFIRM', 'confirmed active', 'HUMAN', later);

    const prev = await previewReextractFullTextsV2(container, projectId);
    expect(prev.ok).toBe(true);
    if (!prev.ok) return;
    expect(prev.value.needingV2Files?.some((f) => f.fileId === 'f-missing-old')).toBe(false);

    const res = await reextractFullTextsV2(
      {
        ...container,
        extractPdfPages: async () => ({ pages: [{ pageNumber: 1, textRaw: 'Extracted text.' }] }),
      },
      projectId
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // f-missing-old should be skipped, not failed as missing on disk
    expect(res.value.failures.some((f) => f.fileId === 'f-missing-old')).toBe(false);
  });
});
