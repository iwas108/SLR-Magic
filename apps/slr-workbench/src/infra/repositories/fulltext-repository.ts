import type Database from 'better-sqlite3';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { FulltextRepositoryPort, FileTextSummary, UnpaywallCacheEntry } from '@/application/ports/fulltext-ports';
import type { FilePageText, RetrievalEvent, StoredFile } from '@/domain/fulltext/fulltext-rules';
import type { FileCheckDecisionRecord, FileCheckRecord } from '@/domain/fulltext/pdf-checks';
import type { DrizzleDb } from '../db/connection';
import { fileCheckDecisionsTable, fileChecksTable, filesTable, retrievalEventsTable } from '../db/schema';
import {
  mapFileCheckDecisionRow,
  mapFileCheckRow,
  mapFilePageTextRow,
  mapRetrievalEventRow,
  mapStoredFileRow,
  mapUnpaywallCacheRow,
} from './fulltext-mappers';
import { normalizeTextForQuoteMatch } from '@/domain/screening/quote-text-normalizer';

export class SqliteFulltextRepository implements FulltextRepositoryPort {
  private readonly textsDb: Database.Database;
  private _hasTextNorm: boolean | null = null;

  constructor(
    private readonly db: DrizzleDb,
    private readonly sqlite: Database.Database,
    textsDb?: Database.Database
  ) {
    this.textsDb = textsDb ?? sqlite;
  }

  listFiles(projectId: string): StoredFile[] {
    return this.db.select().from(filesTable)
      .where(and(eq(filesTable.projectId, projectId), isNull(filesTable.deletedAt)))
      .orderBy(asc(filesTable.createdAt), asc(filesTable.id)).all().map(mapStoredFileRow);
  }

  findFileById(projectId: string, fileId: string): StoredFile | null {
    const row = this.db.select().from(filesTable)
      .where(and(eq(filesTable.projectId, projectId), eq(filesTable.id, fileId))).get();
    return row ? mapStoredFileRow(row) : null;
  }

  updateFilePageCount(projectId: string, fileId: string, pageCount: number): void {
    this.sqlite.prepare('UPDATE files SET page_count = ? WHERE project_id = ? AND id = ?').run(pageCount, projectId, fileId);
  }

  deleteFile(projectId: string, fileId: string, deletedAt?: string): void {
    const file = this.findFileById(projectId, fileId);
    if (!file) return;
    const nowIso = deletedAt ?? new Date().toISOString();
    const isScreened = this.isRecordScreenedStage2Plus(projectId, file.recordId);
    this.sqlite.transaction(() => {
      this.sqlite.prepare('UPDATE files SET deleted_at = ? WHERE project_id = ? AND id = ?').run(nowIso, projectId, fileId);
    })();
    if (!isScreened) this.textsDb.prepare('DELETE FROM file_texts WHERE project_id = ? AND file_id = ?').run(projectId, fileId);
  }

  softDeleteFileWithEvent(projectId: string, fileId: string, event: RetrievalEvent, deletedAt?: string): void {
    const file = this.findFileById(projectId, fileId);
    if (!file) return;
    const nowIso = deletedAt ?? new Date().toISOString();
    const isScreened = this.isRecordScreenedStage2Plus(projectId, file.recordId);
    this.sqlite.transaction(() => {
      this.sqlite.prepare('UPDATE files SET deleted_at = ? WHERE project_id = ? AND id = ?').run(nowIso, projectId, fileId);
      this.insertRetrievalEvent(projectId, event);
    })();
    if (!isScreened) this.textsDb.prepare('DELETE FROM file_texts WHERE project_id = ? AND file_id = ?').run(projectId, fileId);
  }

  getScreenedStage2PlusRecordIds(projectId: string): Set<string> {
    const rows = this.sqlite.prepare(`
      SELECT record_id AS id FROM stage_results WHERE project_id = ? AND stage IN ('STAGE_2', 'STAGE_3', 'STAGE_4')
      UNION SELECT record_id AS id FROM human_decisions WHERE project_id = ? AND stage IN ('STAGE_2', 'STAGE_3')
      UNION SELECT record_id AS id FROM coding_records WHERE project_id = ?
    `).all(projectId, projectId, projectId) as Array<{ id: string }>;
    return new Set(rows.map((r) => r.id));
  }

  isRecordScreenedStage2Plus(projectId: string, recordId: string): boolean {
    const row = this.sqlite.prepare(`
      SELECT 1 FROM stage_results WHERE project_id = ? AND record_id = ? AND stage IN ('STAGE_2', 'STAGE_3', 'STAGE_4')
      UNION ALL SELECT 1 FROM human_decisions WHERE project_id = ? AND record_id = ? AND stage IN ('STAGE_2', 'STAGE_3')
      UNION ALL SELECT 1 FROM coding_records WHERE project_id = ? AND record_id = ? LIMIT 1
    `).get(projectId, recordId, projectId, recordId, projectId, recordId);
    return Boolean(row);
  }

  findLatestFileByRecord(projectId: string, recordId: string): StoredFile | null {
    const rows = this.db.select().from(filesTable)
      .where(and(eq(filesTable.projectId, projectId), eq(filesTable.recordId, recordId), isNull(filesTable.deletedAt)))
      .orderBy(asc(filesTable.createdAt), asc(filesTable.id)).all();
    return rows.length > 0 ? mapStoredFileRow(rows[rows.length - 1]!) : null;
  }

  findLatestAnyFileByRecord(projectId: string, recordId: string): StoredFile | null {
    const rows = this.db.select().from(filesTable)
      .where(and(eq(filesTable.projectId, projectId), eq(filesTable.recordId, recordId)))
      .orderBy(asc(filesTable.createdAt), asc(filesTable.id)).all();
    return rows.length > 0 ? mapStoredFileRow(rows[rows.length - 1]!) : null;
  }

  private queryFileTextsByFile(projectId: string, fileId: string, extractorVersion?: number): FilePageText[] {
    const isExplicit = typeof extractorVersion === 'number';
    const sql = isExplicit
      ? `SELECT id, project_id AS projectId, file_id AS fileId, page_number AS pageNumber, text_raw AS textRaw, extractor_version AS extractorVersion, created_at AS createdAt FROM file_texts WHERE project_id = ? AND file_id = ? AND extractor_version = ? ORDER BY page_number ASC`
      : `SELECT id, project_id AS projectId, file_id AS fileId, page_number AS pageNumber, text_raw AS textRaw, extractor_version AS extractorVersion, created_at AS createdAt FROM file_texts WHERE project_id = ? AND file_id = ? AND extractor_version = (SELECT MAX(extractor_version) FROM file_texts WHERE project_id = ? AND file_id = ?) ORDER BY page_number ASC`;
    const params = isExplicit ? [projectId, fileId, extractorVersion] : [projectId, fileId, projectId, fileId];
    const rows = this.textsDb.prepare(sql).all(...params) as Array<Parameters<typeof mapFilePageTextRow>[0]>;
    return rows.map(mapFilePageTextRow);
  }

  listFileTextsByFile(projectId: string, fileId: string, extractorVersion?: number): FilePageText[] {
    return this.queryFileTextsByFile(projectId, fileId, extractorVersion);
  }

  private hasTextNormColumn(): boolean {
    if (this._hasTextNorm === null) {
      try {
        const cols = this.textsDb.prepare('PRAGMA table_info(file_texts)').all() as Array<{ name: string }>;
        this._hasTextNorm = cols.some((c) => c.name === 'text_norm');
      } catch {
        this._hasTextNorm = false;
      }
    }
    return this._hasTextNorm;
  }

  insertFileTexts(projectId: string, pageTexts: readonly FilePageText[]): void {
    if (pageTexts.length === 0) return;
    const hasTextNorm = this.hasTextNormColumn();
    const sql = hasTextNorm
      ? `INSERT INTO file_texts (id, project_id, file_id, page_number, text_raw, text_norm, extractor_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      : `INSERT INTO file_texts (id, project_id, file_id, page_number, text_raw, extractor_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`;
    const stmt = this.textsDb.prepare(sql);
    const tx = this.textsDb.transaction(() => {
      for (const p of pageTexts) {
        if (hasTextNorm) {
          stmt.run(p.id, projectId, p.fileId, p.pageNumber, p.textRaw, p.textNorm ?? normalizeTextForQuoteMatch(p.textRaw), p.extractorVersion ?? 1, p.createdAt);
        } else {
          stmt.run(p.id, projectId, p.fileId, p.pageNumber, p.textRaw, p.extractorVersion ?? 1, p.createdAt);
        }
      }
    });
    tx();
  }

  deleteFileTextsByVersion(projectId: string, fileId: string, extractorVersion: number): void {
    this.textsDb
      .prepare('DELETE FROM file_texts WHERE project_id = ? AND file_id = ? AND extractor_version = ?')
      .run(projectId, fileId, extractorVersion);
  }

  listAllFileTexts(projectId: string): FilePageText[] {
    const sql = `
      SELECT ft.id, ft.project_id AS projectId, ft.file_id AS fileId, ft.page_number AS pageNumber,
             ft.text_raw AS textRaw, ft.extractor_version AS extractorVersion, ft.created_at AS createdAt
      FROM file_texts ft
      INNER JOIN (
        SELECT file_id, MAX(extractor_version) AS max_ver FROM file_texts WHERE project_id = ? GROUP BY file_id
      ) latest ON ft.file_id = latest.file_id AND ft.extractor_version = latest.max_ver
      WHERE ft.project_id = ?
      ORDER BY ft.file_id ASC, ft.page_number ASC
    `;
    const rows = this.textsDb.prepare(sql).all(projectId, projectId) as Array<Parameters<typeof mapFilePageTextRow>[0]>;
    return rows.map(mapFilePageTextRow);
  }

  listRetrievalEvents(projectId: string): RetrievalEvent[] {
    return this.db.select().from(retrievalEventsTable)
      .where(eq(retrievalEventsTable.projectId, projectId))
      .orderBy(asc(retrievalEventsTable.createdAt), asc(retrievalEventsTable.id)).all().map(mapRetrievalEventRow);
  }

  insertFileWithTextsAndEvent(
    projectId: string,
    file: StoredFile,
    pageTexts: readonly FilePageText[],
    event: RetrievalEvent,
    fileCheck?: FileCheckRecord
  ): void {
    const tx = this.sqlite.transaction(() => {
      this.db.insert(filesTable).values({ ...file, projectId }).run();
      this.db.insert(retrievalEventsTable).values({ ...event, projectId }).run();
      if (fileCheck) this.db.insert(fileChecksTable).values({ ...fileCheck, projectId }).run();
    });
    tx();
    if (pageTexts.length > 0) this.insertFileTexts(projectId, pageTexts);
  }

  insertRetrievalEvent(projectId: string, event: RetrievalEvent): void {
    this.db.insert(retrievalEventsTable).values({ ...event, projectId }).run();
  }

  updateRetrievalEventDetail(projectId: string, eventId: string, detailJson: string): void {
    this.sqlite.prepare('UPDATE retrieval_events SET detail_json = ? WHERE project_id = ? AND id = ?').run(detailJson, projectId, eventId);
  }

  insertFileCheck(projectId: string, check: FileCheckRecord): void {
    this.db.insert(fileChecksTable).values({ ...check, projectId }).run();
  }

  findLatestCheckByFile(projectId: string, fileId: string): FileCheckRecord | null {
    const rows = this.db.select().from(fileChecksTable)
      .where(and(eq(fileChecksTable.projectId, projectId), eq(fileChecksTable.fileId, fileId)))
      .orderBy(asc(fileChecksTable.checkedAt)).all();
    return rows.length > 0 ? mapFileCheckRow(rows[rows.length - 1]!) : null;
  }

  listFileChecks(projectId: string): FileCheckRecord[] {
    return this.db.select().from(fileChecksTable)
      .where(eq(fileChecksTable.projectId, projectId))
      .orderBy(asc(fileChecksTable.checkedAt)).all().map(mapFileCheckRow);
  }

  insertFileCheckDecision(projectId: string, decision: FileCheckDecisionRecord): void {
    this.db.insert(fileCheckDecisionsTable).values({ ...decision, projectId }).run();
  }

  findLatestDecisionByFile(projectId: string, fileId: string): FileCheckDecisionRecord | null {
    const rows = this.db.select().from(fileCheckDecisionsTable)
      .where(and(eq(fileCheckDecisionsTable.projectId, projectId), eq(fileCheckDecisionsTable.fileId, fileId)))
      .orderBy(asc(fileCheckDecisionsTable.createdAt)).all();
    return rows.length > 0 ? mapFileCheckDecisionRow(rows[rows.length - 1]!) : null;
  }

  listFileCheckDecisions(projectId: string): FileCheckDecisionRecord[] {
    return this.db.select().from(fileCheckDecisionsTable)
      .where(eq(fileCheckDecisionsTable.projectId, projectId))
      .orderBy(asc(fileCheckDecisionsTable.createdAt)).all().map(mapFileCheckDecisionRow);
  }

  listFileIdsWithV2Text(projectId: string): Set<string> {
    const rows = this.textsDb
      .prepare('SELECT DISTINCT file_id AS fileId FROM file_texts WHERE project_id = ? AND extractor_version >= 2')
      .all(projectId) as Array<{ fileId: string }>;
    return new Set(rows.map((r) => r.fileId));
  }

  listFileTextSummaries(projectId: string): Map<string, FileTextSummary> {
    const map = new Map<string, FileTextSummary>();
    const sql = `
      SELECT ft.file_id AS fileId, ft.extractor_version AS extractorVersion,
             COUNT(ft.id) AS pageCount, COALESCE(SUM(LENGTH(ft.text_raw)), 0) AS totalChars
      FROM file_texts ft
      INNER JOIN (
        SELECT file_id, MAX(extractor_version) AS max_ver FROM file_texts WHERE project_id = ? GROUP BY file_id
      ) latest ON ft.file_id = latest.file_id AND ft.extractor_version = latest.max_ver
      WHERE ft.project_id = ?
      GROUP BY ft.file_id, ft.extractor_version
    `;
    const rows = this.textsDb.prepare(sql).all(projectId, projectId) as Array<{ fileId: string; extractorVersion: number; pageCount: number; totalChars: number }>;
    for (const r of rows) map.set(r.fileId, r);
    return map;
  }

  listUnpaywallCacheEntries(projectId: string): Map<string, UnpaywallCacheEntry> {
    const map = new Map<string, UnpaywallCacheEntry>();
    try {
      const sql = `SELECT uc.doi, uc.is_oa AS isOa, uc.oa_url AS oaUrl, uc.response_json AS responseJson FROM unpaywall_cache uc WHERE uc.doi IN (SELECT DISTINCT doi_norm FROM records WHERE project_id = ? AND doi_norm IS NOT NULL UNION SELECT DISTINCT LOWER(TRIM(doi)) FROM records WHERE project_id = ? AND doi IS NOT NULL)`;
      const rows = this.sqlite.prepare(sql).all(projectId, projectId) as Array<{ doi: string; isOa: number; oaUrl: string | null; responseJson: string | null }>;
      for (const row of rows) map.set(row.doi.toLowerCase().trim(), mapUnpaywallCacheRow(row));
    } catch { /* ignore unmigrated table */ }
    return map;
  }

  deleteTextsByProject(projectId: string): number {
    const info = this.textsDb
      .prepare('DELETE FROM file_texts WHERE project_id = ?')
      .run(projectId);
    return info.changes;
  }
}
