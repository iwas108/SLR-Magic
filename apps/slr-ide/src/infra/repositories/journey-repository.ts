import type Database from 'better-sqlite3';
import type {
  JourneyDetailRawData,
  JourneyRepositoryPort,
  JourneySnapshotBatchData,
  JourneySnapshotRecordInput,
  JourneySourceRowsPage,
} from '@/application/ports/journey-ports';
import type { ReportingExportSnapshot } from '@/application/ports/reporting-ports';
import type { JourneySourceRowDto } from '@/domain/journey/types';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { DrizzleDb } from '../db/connection';
import * as schema from '../db/schema';
import { queryRecordJourneyRawDetail } from './journey-detail-query';
import { queryRecordJourneyRawDetailsBulk } from './journey-bulk-detail-query';
import { queryTargetedJourneySnapshotRecords } from './journey-targeted-snapshot';
import { buildReportingExportSnapshot } from './reporting-export-snapshot';

export class SqliteJourneyRepository implements JourneyRepositoryPort {
  private drizzleDb: DrizzleDb | undefined;

  constructor(
    private readonly sqlite: Database.Database,
    db?: DrizzleDb
  ) {
    this.drizzleDb = db;
  }

  private getDb(): DrizzleDb {
    this.drizzleDb ??= drizzle(this.sqlite, { schema });
    return this.drizzleDb;
  }

  getJourneySnapshotRecords(
    projectId: string,
    protocolVersionId?: string,
    snapshot?: ReportingExportSnapshot
  ): JourneySnapshotBatchData {
    const db = this.getDb();
    const snap =
      (snapshot as ReturnType<typeof buildReportingExportSnapshot> | undefined) ??
      buildReportingExportSnapshot(db, projectId, protocolVersionId, this.sqlite, {
        skipQuoteChecks: true,
      });
    const benchmarkSet = this.listRecordTags(projectId, 'benchmark');
    let postImportMergedCount = 0;

    const records: JourneySnapshotRecordInput[] = snap.records.map((rec) => {
      if (rec.canonicalIntoId !== null) postImportMergedCount += 1;
      const prov = snap.provMap.get(rec.id);
      const arm: 'DATABASES' | 'OTHER_METHODS' =
        prov?.firstPrimaryPrismaColumn === 'OTHER_METHODS' ? 'OTHER_METHODS' : 'DATABASES';
      return {
        recordId: rec.id,
        title: rec.title,
        authors: rec.authors,
        year: rec.year,
        doi: rec.doi,
        arm,
        sourceDb: prov?.foundInDbs[0] ?? 'Unknown',
        canonicalIntoId: rec.canonicalIntoId,
        primaryStudyRecordId: rec.primaryStudyRecordId,
        isBenchmark: benchmarkSet.has(rec.id),
        s1Results: snap.idx.s1ResByRec.get(rec.id) ?? [],
        s1Human: snap.idx.s1HumByRec.get(rec.id) ?? [],
        s2Results: snap.idx.s2ResByRec.get(rec.id) ?? [],
        s2Human: snap.idx.s2HumByRec.get(rec.id) ?? [],
        s3Results: snap.idx.s3ResByRec.get(rec.id) ?? [],
        s3Human: snap.idx.s3HumByRec.get(rec.id) ?? [],
        retrievalEvents: snap.idx.eventsByRec.get(rec.id) ?? [],
        files: snap.idx.filesByRec.get(rec.id) ?? [],
        fileCheckDecisions: (snap.idx.filesByRec.get(rec.id) ?? []).flatMap((f) =>
          (snap.idx.decisionsByFile.get(f.id) ?? []).map((d) => ({
            ...d,
            note: d.note ?? '',
          }))
        ),
      };
    });

    return { records, postImportMergedCount };
  }

  getJourneySnapshotRecordsForIds(
    projectId: string,
    recordIds: readonly string[],
    protocolVersionId?: string
  ): readonly JourneySnapshotRecordInput[] {
    return queryTargetedJourneySnapshotRecords(this.sqlite, projectId, recordIds, protocolVersionId);
  }

  listRecordTags(projectId: string, tag: string): ReadonlySet<string> {
    const rows = this.sqlite
      .prepare(`SELECT record_id AS recordId FROM record_tags WHERE project_id = ? AND tag = ?`)
      .all(projectId, tag) as Array<{ recordId: string }>;
    return new Set(rows.map((r) => r.recordId));
  }

  listJourneySourceRows(
    projectId: string,
    opts: {
      readonly status?: string;
      readonly arm?: 'ALL' | 'DATABASES' | 'OTHER_METHODS';
      readonly batchId?: string;
      readonly query?: string;
      readonly page: number;
      readonly pageSize: number;
    }
  ): JourneySourceRowsPage {
    const where: string[] = ['sr.project_id = ?'];
    const args: Array<string | number> = [projectId];

    if (opts.status === 'REMOVED_PRE') {
      where.push(`rs.status IN ('DUP_WITHIN_FILE', 'DUP_EXISTING', 'REMOVED_AUTOMATION', 'INVALID')`);
    } else if (opts.status && opts.status !== 'ALL') {
      where.push('rs.status = ?');
      args.push(opts.status);
    }
    if (opts.arm === 'DATABASES' || opts.arm === 'OTHER_METHODS') {
      where.push('s.prisma_column = ?');
      args.push(opts.arm);
    }
    if (opts.batchId) {
      where.push('sr.batch_id = ?');
      args.push(opts.batchId);
    }
    if (opts.query && opts.query.trim()) {
      const q = `%${opts.query.trim()}%`;
      where.push('(sr.raw_title LIKE ? OR sr.raw_doi LIKE ? OR sr.raw_authors LIKE ? OR sr.id LIKE ?)');
      args.push(q, q, q, q);
    }

    const whereSql = where.join(' AND ');
    const countRow = this.sqlite
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM source_rows sr
         JOIN record_sources rs ON rs.source_row_id = sr.id AND rs.project_id = sr.project_id
         JOIN import_batches ib ON ib.id = sr.batch_id AND ib.project_id = sr.project_id
         JOIN searches s ON s.id = ib.search_id AND s.project_id = sr.project_id
         WHERE ${whereSql}`
      )
      .get(...args) as { cnt: number };

    const offset = Math.max(0, (opts.page - 1) * opts.pageSize);
    const rows = this.sqlite
      .prepare(
        `SELECT sr.id AS sourceRowId, sr.batch_id AS batchId, ib.file_name AS batchFileName,
                ib.file_sha256 AS batchFileSha256, ib.search_id AS searchId,
                s.source_db AS sourceDb, s.search_arm AS searchArm, s.prisma_column AS prismaColumn,
                sr.row_index AS rowIndex, COALESCE(sr.raw_title, '') AS rawTitle,
                sr.raw_doi AS rawDoi, COALESCE(sr.raw_authors, '') AS rawAuthors,
                sr.raw_year AS rawYearRaw, rs.status, rs.matched_by AS matchedBy,
                rs.record_id AS recordId,
                COALESCE(rec.canonical_into_id, rs.record_id) AS canonicalRecordId
         FROM source_rows sr
         JOIN record_sources rs ON rs.source_row_id = sr.id AND rs.project_id = sr.project_id
         JOIN import_batches ib ON ib.id = sr.batch_id AND ib.project_id = sr.project_id
         JOIN searches s ON s.id = ib.search_id AND s.project_id = ib.project_id
         LEFT JOIN records rec ON rec.id = rs.record_id AND rec.project_id = rs.project_id
         WHERE ${whereSql}
         ORDER BY ib.created_at ASC, sr.row_index ASC
         LIMIT ? OFFSET ?`
      )
      .all(...args, opts.pageSize, offset) as Array<Omit<JourneySourceRowDto, 'rawYear'> & { rawYearRaw: string | null }>;

    return {
      total: countRow.cnt,
      items: rows.map((r) => {
        const yr = r.rawYearRaw ? Number(r.rawYearRaw) : null;
        return {
          sourceRowId: r.sourceRowId,
          batchId: r.batchId,
          batchFileName: r.batchFileName,
          batchFileSha256: r.batchFileSha256,
          searchId: r.searchId,
          sourceDb: r.sourceDb,
          searchArm: r.searchArm,
          prismaColumn: r.prismaColumn,
          rowIndex: r.rowIndex,
          rawTitle: r.rawTitle,
          rawDoi: r.rawDoi,
          rawAuthors: r.rawAuthors,
          rawYear: yr !== null && Number.isFinite(yr) ? yr : null,
          status: r.status,
          matchedBy: r.matchedBy,
          recordId: r.recordId,
          canonicalRecordId: r.canonicalRecordId,
        };
      }),
    };
  }

  findRecordIdBySourceRowId(projectId: string, sourceRowId: string): string | null {
    const row = this.sqlite
      .prepare(`SELECT record_id AS recordId FROM record_sources WHERE project_id = ? AND source_row_id = ? LIMIT 1`)
      .get(projectId, sourceRowId) as { recordId: string | null } | undefined;
    return row?.recordId ?? null;
  }

  getRecordJourneyRawDetail(
    projectId: string,
    recordId: string,
    protocolVersionId?: string
  ): JourneyDetailRawData | null {
    return queryRecordJourneyRawDetail(this.sqlite, projectId, recordId, protocolVersionId);
  }

  listAllJourneySourceRowsBulk(projectId: string): readonly JourneySourceRowDto[] {
    const rows = this.sqlite
      .prepare(
        `SELECT sr.id AS sourceRowId, sr.batch_id AS batchId, ib.file_name AS batchFileName,
                ib.file_sha256 AS batchFileSha256, ib.search_id AS searchId,
                s.source_db AS sourceDb, s.search_arm AS searchArm, s.prisma_column AS prismaColumn,
                sr.row_index AS rowIndex, COALESCE(sr.raw_title, '') AS rawTitle,
                sr.raw_doi AS rawDoi, COALESCE(sr.raw_authors, '') AS rawAuthors,
                sr.raw_year AS rawYearRaw, rs.status, rs.matched_by AS matchedBy,
                rs.record_id AS recordId,
                COALESCE(rec.canonical_into_id, rs.record_id) AS canonicalRecordId
         FROM source_rows sr
         JOIN record_sources rs ON rs.source_row_id = sr.id AND rs.project_id = sr.project_id
         JOIN import_batches ib ON ib.id = sr.batch_id AND ib.project_id = sr.project_id
         JOIN searches s ON s.id = ib.search_id AND s.project_id = sr.project_id
         LEFT JOIN records rec ON rec.id = rs.record_id AND rec.project_id = rs.project_id
         WHERE sr.project_id = ?
         ORDER BY ib.created_at ASC, sr.row_index ASC`
      )
      .all(projectId) as Array<Omit<JourneySourceRowDto, 'rawYear'> & { rawYearRaw: string | null }>;
    return rows.map(({ rawYearRaw, ...rest }) => {
      const yr = rawYearRaw ? Number(rawYearRaw) : null;
      return { ...rest, rawYear: yr !== null && Number.isFinite(yr) ? yr : null };
    });
  }

  listRecordJourneyRawDetailsBulk(
    projectId: string,
    recordIds: readonly string[],
    protocolVersionId?: string
  ): ReadonlyMap<string, JourneyDetailRawData> {
    return queryRecordJourneyRawDetailsBulk(this.sqlite, projectId, recordIds, protocolVersionId);
  }
}
