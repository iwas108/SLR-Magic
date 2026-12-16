import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
// @ts-expect-error scripts import without d.ts
import { migrateTextsToSidecar } from '../../../scripts/migrate-texts-to-sidecar.mjs';

describe('scripts/migrate-texts-to-sidecar.mjs', () => {
  let tempDir: string;
  let sourceDbPath: string;
  let targetDbPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-migrate-texts-test-'));
    sourceDbPath = path.join(tempDir, 'source.db');
    targetDbPath = path.join(tempDir, 'target_texts.db');
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('handles non-existent source DB gracefully', () => {
    const res = migrateTextsToSidecar({
      sourceDbPath: path.join(tempDir, 'non_existent.db'),
      targetDbPath,
    });
    expect(res.status).toBe('NO_SOURCE_DB');
    expect(res.migratedCount).toBe(0);
  });

  it('handles source DB with no file_texts table gracefully', () => {
    const db = new Database(sourceDbPath);
    db.exec('CREATE TABLE dummy (id TEXT PRIMARY KEY);');
    db.close();

    const res = migrateTextsToSidecar({ sourceDbPath, targetDbPath });
    expect(res.status).toBe('ALREADY_MIGRATED');
    expect(res.migratedCount).toBe(0);
  });

  it('reports statistics in dry-run mode without modifying source DB or dropping table', () => {
    const sourceDb = new Database(sourceDbPath);
    sourceDb.exec(`
      CREATE TABLE file_texts (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        file_id TEXT NOT NULL,
        page_number INTEGER NOT NULL,
        text_raw TEXT NOT NULL,
        text_norm TEXT NOT NULL,
        extractor_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
      INSERT INTO file_texts VALUES ('ft-1', 'p1', 'f1', 1, 'Sample text', 'sample text', 1, '2026-11-06T12:00:00Z');
    `);
    sourceDb.close();

    const res = migrateTextsToSidecar({ sourceDbPath, targetDbPath, dryRun: true });
    expect(res.status).toBe('DRY_RUN');
    expect(res.totalRows).toBe(1);

    // Verify source still has file_texts intact
    const verifySource = new Database(sourceDbPath);
    const hasTable = verifySource
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='file_texts'")
      .get();
    expect(hasTable).toBeDefined();
    verifySource.close();
  });

  it('copies all file_texts rows, drops table from source, and leaves target intact', () => {
    const sourceDb = new Database(sourceDbPath);
    sourceDb.exec(`
      CREATE TABLE file_texts (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        file_id TEXT NOT NULL,
        page_number INTEGER NOT NULL,
        text_raw TEXT NOT NULL,
        text_norm TEXT NOT NULL,
        extractor_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX idx_file_texts_project_file ON file_texts (project_id, file_id, page_number);
    `);

    // Insert 25 sample rows
    const insert = sourceDb.prepare(`
      INSERT INTO file_texts (id, project_id, file_id, page_number, text_raw, text_norm, extractor_version, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    sourceDb.transaction(() => {
      for (let i = 1; i <= 25; i++) {
        insert.run(
          `id-${i}`,
          'proj-1',
          `file-${Math.ceil(i / 5)}`,
          (i % 5) + 1,
          `Raw extracted page text for page ${i}`,
          `raw extracted page text for page ${i}`,
          2,
          '2026-11-06T12:00:00Z'
        );
      }
    })();
    sourceDb.close();

    const res = migrateTextsToSidecar({ sourceDbPath, targetDbPath });
    expect(res.status).toBe('SUCCESS');
    expect(res.migratedCount).toBe(25);

    // Verify source no longer has file_texts
    const verifySource = new Database(sourceDbPath);
    const sourceTable = verifySource
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='file_texts'")
      .get();
    expect(sourceTable).toBeUndefined();
    verifySource.close();

    // Verify target has all 25 rows with correct schema
    const verifyTarget = new Database(targetDbPath);
    const count = verifyTarget.prepare('SELECT COUNT(*) AS total FROM file_texts').get() as { total: number };
    expect(count.total).toBe(25);

    const sampleRow = verifyTarget.prepare('SELECT * FROM file_texts WHERE id = ?').get('id-1') as {
      id: string;
      project_id: string;
      file_id: string;
      page_number: number;
      text_raw: string;
      extractor_version: number;
      created_at: string;
    };
    expect(sampleRow.file_id).toBe('file-1');
    expect(sampleRow.page_number).toBe(2);
    expect(sampleRow.extractor_version).toBe(2);
    expect(sampleRow.text_raw).toBe('Raw extracted page text for page 1');
    verifyTarget.close();

    // Verify re-running is idempotent
    const rerunRes = migrateTextsToSidecar({ sourceDbPath, targetDbPath });
    expect(rerunRes.status).toBe('ALREADY_MIGRATED');
  });
});
