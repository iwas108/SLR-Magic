import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabaseHandle } from '@/infra/db/connection';
import {
  createTextsDatabaseHandle,
  resolveTextsDbPath,
} from '@/infra/db/texts-db';
import { SqliteFulltextRepository } from '@/infra/repositories/fulltext-repository';
import type { FilePageText, StoredFile } from '@/domain/fulltext/fulltext-rules';
import { normalizeTextForQuoteMatch } from '@/domain/screening/quote-text-normalizer';
import { mapFilePageTextRow } from '@/infra/repositories/fulltext-mappers';

describe('infra/db/texts-db and SqliteFulltextRepository sidecar routing', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-texts-db-test-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  it('resolves :memory: and explicit file paths', () => {
    expect(resolveTextsDbPath(':memory:')).toBe(':memory:');
    const custom = resolveTextsDbPath('foo/bar_texts.db');
    expect(custom).toContain('bar_texts.db');
  });

  it('refuses to open production data/slr_texts.db in test environment', () => {
    expect(() => createTextsDatabaseHandle('data/slr_texts.db')).toThrow(
      /Refusing to connect to production database "data\/slr_texts\.db"/
    );
  });

  it('creates file_texts schema with proper indexes in sidecar DB', () => {
    const handle = createTextsDatabaseHandle(':memory:');
    try {
      const tables = handle.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='file_texts'")
        .all();
      expect(tables).toHaveLength(1);

      const indexes = handle.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='file_texts'")
        .all() as Array<{ name: string }>;
      const indexNames = indexes.map((i) => i.name);
      expect(indexNames).toContain('idx_file_texts_project_file_ver');
      expect(indexNames).toContain('idx_file_texts_project_file');
    } finally {
      handle.close();
    }
  });

  it('dynamically computes textNorm via normalizeTextForQuoteMatch without stored column', () => {
    const raw = 'The study of fi\uFB01 and fl\uFB02 ligatures with smart—hyphens';
    const row = {
      id: 'ft-1',
      projectId: 'proj-1',
      fileId: 'file-1',
      pageNumber: 1,
      textRaw: raw,
      extractorVersion: 2,
      createdAt: new Date().toISOString(),
    };
    const mapped = mapFilePageTextRow(row);
    expect(mapped.textNorm).toBe(normalizeTextForQuoteMatch(raw));
    expect(mapped.textNorm).toContain('fifi');
    expect(mapped.textNorm).toContain('flfl');
  });

  it('routes file_texts operations to sidecar DB while main tables remain in primary DB', () => {
    const primaryHandle = createDatabaseHandle(':memory:');
    primaryHandle.sqlite.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT);
      CREATE TABLE records (id TEXT PRIMARY KEY, project_id TEXT);
      CREATE TABLE files (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        record_id TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        file_name TEXT NOT NULL,
        file_sha256 TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        page_count INTEGER,
        matched_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        deleted_at TEXT
      );
      CREATE TABLE retrieval_events (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        record_id TEXT NOT NULL,
        status TEXT NOT NULL,
        source TEXT NOT NULL,
        not_retrieved_reason TEXT,
        file_id TEXT,
        detail_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE TABLE stage_results (id TEXT PRIMARY KEY, project_id TEXT, record_id TEXT, stage TEXT);
      CREATE TABLE human_decisions (id TEXT PRIMARY KEY, project_id TEXT, record_id TEXT, stage TEXT);
      CREATE TABLE coding_records (id TEXT PRIMARY KEY, project_id TEXT, record_id TEXT);
    `);
    const primarySqlite = primaryHandle.sqlite;
    const primaryDb = primaryHandle.db;

    const sidecarPath = path.join(tempDir, 'test_texts.db');
    const sidecarHandle = createTextsDatabaseHandle(sidecarPath);

    try {
      const repo = new SqliteFulltextRepository(primaryDb, primarySqlite, sidecarHandle.sqlite);

      const projectId = 'proj-alpha';
      const fileId = 'file-001';
      const file: StoredFile = {
        id: fileId,
        projectId,
        recordId: 'rec-001',
        relativePath: 'pdfs/test.pdf',
        fileName: 'test.pdf',
        fileSha256: 'abc',
        sizeBytes: 1234,
        pageCount: 1,
        matchedBy: 'MANUAL',
        createdAt: '2026-11-06T12:00:00Z',
      };

      const pageTexts: FilePageText[] = [
        {
          id: 'text-1',
          projectId,
          fileId,
          pageNumber: 1,
          textRaw: 'Clinical trial randomized methodology findings.',
          textNorm: '', // derived on read
          extractorVersion: 2,
          createdAt: '2026-11-06T12:00:00Z',
        },
      ];

      repo.insertFileWithTextsAndEvent(
        projectId,
        file,
        pageTexts,
        {
          id: 'evt-1',
          projectId,
          recordId: 'rec-001',
          status: 'RETRIEVED',
          source: 'MANUAL',
          notRetrievedReason: null,
          fileId,
          detailJson: '{}',
          createdAt: '2026-11-06T12:00:00Z',
        }
      );

      // Verify file is stored in primary DB
      const storedFile = repo.findFileById(projectId, fileId);
      expect(storedFile).not.toBeNull();
      expect(storedFile?.fileName).toBe('test.pdf');

      // Verify primary DB does NOT have file_texts table
      const primaryHasFileTexts = primarySqlite
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='file_texts'")
        .get();
      expect(primaryHasFileTexts).toBeUndefined();

      // Verify sidecar DB has the file_texts row
      const sidecarRows = sidecarHandle.sqlite
        .prepare('SELECT id, file_id, text_raw FROM file_texts WHERE project_id = ?')
        .all(projectId) as Array<{ id: string; file_id: string; text_raw: string }>;
      expect(sidecarRows).toHaveLength(1);
      expect(sidecarRows[0]?.text_raw).toBe('Clinical trial randomized methodology findings.');

      // Verify repo queries route to sidecar DB and compute textNorm
      const readTexts = repo.listFileTextsByFile(projectId, fileId);
      expect(readTexts).toHaveLength(1);
      expect(readTexts[0]?.textRaw).toBe('Clinical trial randomized methodology findings.');
      expect(readTexts[0]?.textNorm).toBe('clinical trial randomized methodology findings.');

      // Verify summaries and v2 list
      const v2Set = repo.listFileIdsWithV2Text(projectId);
      expect(v2Set.has(fileId)).toBe(true);

      const summaries = repo.listFileTextSummaries(projectId);
      expect(summaries.get(fileId)?.pageCount).toBe(1);

      // Verify deletion from sidecar DB
      repo.deleteFile(projectId, fileId);
      const remainingTexts = repo.listFileTextsByFile(projectId, fileId);
      expect(remainingTexts).toHaveLength(0);
    } finally {
      sidecarHandle.close();
      primarySqlite.close();
    }
  });
});
