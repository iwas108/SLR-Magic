import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerV1Pdfs } from '../repositories/i2-pdf-register';

describe('Fix 2: registerV1Pdfs abort on missing or failed PDF', () => {
  let tempDir: string;
  let db: Database.Database;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-pdf-reg-test-'));
    db = new Database(path.join(tempDir, 'test.db'));
    // Setup minimal tables for i2-pdf-register
    db.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT, description TEXT, created_at TEXT, updated_at TEXT);
      CREATE TABLE records (id TEXT PRIMARY KEY, project_id TEXT, canonical_into_id TEXT, title TEXT, title_norm TEXT, abstract TEXT, authors TEXT, year INTEGER, doi TEXT, doi_norm TEXT, author_keywords TEXT, index_terms TEXT, venue TEXT, document_type TEXT, db_record_id TEXT, citation_count INTEGER, created_at TEXT, updated_at TEXT);
      CREATE TABLE files (id TEXT PRIMARY KEY, project_id TEXT, record_id TEXT, relative_path TEXT, file_name TEXT, file_sha256 TEXT, size_bytes INTEGER, page_count INTEGER, matched_by TEXT, created_at TEXT);
      CREATE TABLE file_texts (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, page_number INTEGER, text_raw TEXT, text_norm TEXT, created_at TEXT);
      CREATE TABLE retrieval_events (id TEXT PRIMARY KEY, project_id TEXT, record_id TEXT, status TEXT, source TEXT, not_retrieved_reason TEXT, file_id TEXT, detail_json TEXT, created_at TEXT);
      CREATE TABLE file_checks (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, status TEXT, reasons_json TEXT, title_similarity REAL, matched_rule TEXT, settings_json TEXT, settings_hash TEXT, checked_at TEXT);
      CREATE TABLE file_check_decisions (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, action TEXT, note TEXT, actor TEXT, created_at TEXT);
      CREATE TABLE audit_events (id TEXT PRIMARY KEY, project_id TEXT, event_type TEXT, entity_type TEXT, entity_id TEXT, payload_json TEXT, created_at TEXT);
    `);
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('throws and aborts when a source PDF is missing from disk, naming the file and record', async () => {
    const projId = 'proj-test-01';
    db.prepare('INSERT INTO projects (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(
      projId, 'Test Project', new Date().toISOString(), new Date().toISOString()
    );
    db.prepare('INSERT INTO records (id, project_id, title, title_norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      'rec-01', projId, 'Study One', 'study one', new Date().toISOString(), new Date().toISOString()
    );

    const overlappingCrs = new Map<string, {
      v1CrsId: string;
      v2RecId: string;
      localPdfPath: string | null;
      recordTitle: string;
      recordDoi: string | null;
    }>();

    overlappingCrs.set('paper-1', {
      v1CrsId: 'paper-1',
      v2RecId: 'rec-01',
      localPdfPath: path.join(tempDir, 'non_existent_file.pdf'),
      recordTitle: 'Study One',
      recordDoi: '10.1000/1',
    });

    await expect(registerV1Pdfs(db, projId, overlappingCrs)).rejects.toThrow(
      /Missing source PDF files \(1\):.*non_existent_file\.pdf/s
    );
  });
});
