import type Database from 'better-sqlite3';
import type { ReviewQueueCountsDto, ReviewQueueFilter, ReviewQueuePageResult, ReviewQueueSort } from '@/application/use-cases/screening-dto';
import {
  buildBaseRecordStatusCte,
  buildFilterCondition,
  buildReverseSortOrderBy,
  buildSearchCondition,
  buildSortOrderBy,
  getBaseCteBindings,
} from './screening-review-sql';
import { buildReviewQueueCountsDto, decodeCursor, encodeCursor, mapSlimItem } from './screening-review-mapping';
import {
  countStageDecisionsExportSql,
  iterateStageDecisionsExportSql,
  queryStageDecisionsExportBatchSql,
  type StageDecisionsExportBatchOptions,
  type StageDecisionsExportCountOptions,
} from './screening-review-export-repository';

export interface ReviewQueuePageOptions {
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  readonly protocolVersionId: string;
  readonly filter: ReviewQueueFilter;
  readonly subFilter?: string;
  readonly query?: string;
  readonly sort: ReviewQueueSort;
  readonly limit: number;
  readonly cursor?: string;
  readonly targetRecordId?: string;
  readonly s1SourcePvId?: string;
  readonly s2SourcePvId?: string;
  readonly s3SourcePvId?: string;
  readonly recordIds?: readonly string[];
}

export { getBaseCteBindings };

export class ScreeningReviewRepository {
  constructor(private readonly sqlite: Database.Database) {}

  getReviewQueueCounts(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    protocolVersionId: string,
    fromTemp = false,
    s1SourcePvId?: string,
    s2SourcePvId?: string,
    s3SourcePvId?: string
  ): ReviewQueueCountsDto {
    const tableRef = fromTemp ? '_m46_review_status' : 'record_status';
    const ctePrefix = fromTemp ? '' : buildBaseRecordStatusCte(stage);
    const baseParams = fromTemp
      ? []
      : getBaseCteBindings(projectId, stage, protocolVersionId, s1SourcePvId, s2SourcePvId, s3SourcePvId);

    const mainSql = `
      ${ctePrefix}
      SELECT
        COUNT(*) AS total_canonical,
        COALESCE(SUM(CASE WHEN effective_source != 'UNSCREENED' THEN 1 ELSE 0 END), 0) AS screened_count,
        COALESCE(SUM(CASE WHEN effective_source = 'UNSCREENED' THEN 1 ELSE 0 END), 0) AS unscreened_count,
        COALESCE(SUM(CASE WHEN effective_decision = 'INCLUDE' THEN 1 ELSE 0 END), 0) AS included_count,
        COALESCE(SUM(CASE WHEN effective_decision = 'EXCLUDE' THEN 1 ELSE 0 END), 0) AS excluded_count,
        COALESCE(SUM(effective_needs_human), 0) AS needs_human_count,
        COALESCE(SUM(CASE WHEN effective_source = 'HUMAN' THEN 1 ELSE 0 END), 0) AS human_reviewed_count,
        COALESCE(SUM(CASE WHEN effective_source = 'AI' THEN 1 ELSE 0 END), 0) AS model_only_count,
        COALESCE(SUM(CASE WHEN effective_source = 'HUMAN' AND model_decision IS NOT NULL AND effective_decision != model_decision THEN 1 ELSE 0 END), 0) AS human_overridden_count,
        COALESCE(SUM(disagrees_v1), 0) AS disagreement_v1_count,
        COALESCE(SUM(disagrees_repeat), 0) AS repeat_disagreement_count,
        COALESCE(SUM(is_benchmark), 0) AS benchmark_count
      FROM ${tableRef}
    `;
    const mainRow = this.sqlite.prepare(mainSql).get(...baseParams) as Record<string, number>;

    const excSql = `${ctePrefix} SELECT effective_primary_code AS code, COUNT(*) AS cnt FROM ${tableRef} WHERE effective_decision = 'EXCLUDE' AND effective_primary_code IS NOT NULL GROUP BY effective_primary_code`;
    const excRows = this.sqlite.prepare(excSql).all(...baseParams) as { code: string; cnt: number }[];
    const nhSql = `${ctePrefix} SELECT je.value AS reason, COUNT(DISTINCT rs.record_id) AS cnt FROM ${tableRef} rs, json_each(rs.needs_human_reasons_json) AS je WHERE rs.effective_needs_human = 1 GROUP BY je.value`;
    const nhRows = this.sqlite.prepare(nhSql).all(...baseParams) as { reason: string; cnt: number }[];

    return buildReviewQueueCountsDto(mainRow, excRows, nhRows);
  }

  getReviewQueuePage(
    projectId: string,
    options: ReviewQueuePageOptions
  ): ReviewQueuePageResult {
    const baseCte = buildBaseRecordStatusCte(options.stage);
    const baseParams = getBaseCteBindings(
      projectId,
      options.stage,
      options.protocolVersionId,
      options.s1SourcePvId,
      options.s2SourcePvId,
      options.s3SourcePvId
    );

    const f = buildFilterCondition(options.filter, options.subFilter, projectId);
    const s = buildSearchCondition(options.query ?? '');
    const whereClauses: string[] = [];
    if (f.sql) whereClauses.push(f.sql);
    if (s.sql) whereClauses.push(s.sql);
    const filterParams = [...f.params, ...s.params];
    if (options.recordIds) {
      whereClauses.push(options.recordIds.length ? `record_id IN (${options.recordIds.map(() => '?').join(',')})` : '1 = 0');
      filterParams.push(...options.recordIds);
    }

    const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const useTemp = !this.sqlite.readonly && this.sqlite.pragma('query_only', { simple: true }) !== 1;
    const tableRef = useTemp ? '_m46_review_status' : 'record_status';
    const ctePrefix = useTemp ? '' : `${baseCte}\n`;
    const cteArgs = useTemp ? [] : baseParams;

    if (useTemp) {
      this.sqlite.exec('DROP TABLE IF EXISTS temp._m46_review_status;');
    }
    try {
      if (useTemp) {
        this.sqlite
          .prepare(`CREATE TEMP TABLE _m46_review_status AS ${baseCte} SELECT * FROM record_status`)
          .run(...baseParams);
      }

      const counts = this.getReviewQueueCounts(
        projectId,
        options.stage,
        options.protocolVersionId,
        useTemp,
        options.s1SourcePvId,
        options.s2SourcePvId,
        options.s3SourcePvId
      );

      const totalFiltered = (
        this.sqlite
          .prepare(`${ctePrefix}SELECT COUNT(*) AS c FROM ${tableRef} ${whereStr}`)
          .get(...cteArgs, ...filterParams) as { c: number }
      ).c;

      const sortOrder = buildSortOrderBy(options.sort);
      let targetRecordFound: boolean | undefined = undefined;
      let targetRecordIndexInPage: number | null = null;
      let positionOffset = 0;
      let rows: Record<string, unknown>[] = [];
      const decoded = decodeCursor(options.cursor);

      if (options.targetRecordId) {
        const posSql = useTemp
          ? `
          WITH filtered_rows AS (
            SELECT record_id, ROW_NUMBER() OVER (ORDER BY ${sortOrder}) - 1 AS row_idx
            FROM _m46_review_status ${whereStr}
          )
          SELECT row_idx FROM filtered_rows WHERE record_id = ?
        `
          : `
          ${baseCte},
          filtered_rows AS (
            SELECT record_id, ROW_NUMBER() OVER (ORDER BY ${sortOrder}) - 1 AS row_idx
            FROM record_status ${whereStr}
          )
          SELECT row_idx FROM filtered_rows WHERE record_id = ?
        `;
        const posRow = this.sqlite
          .prepare(posSql)
          .get(...cteArgs, ...filterParams, options.targetRecordId) as { row_idx: number } | undefined;
        if (posRow !== undefined) {
          targetRecordFound = true;
          const pageStart = Math.floor(posRow.row_idx / options.limit) * options.limit;
          positionOffset = pageStart;
          targetRecordIndexInPage = posRow.row_idx - pageStart;
          const pageSql = `${ctePrefix}SELECT * FROM ${tableRef} ${whereStr} ORDER BY ${sortOrder} LIMIT ? OFFSET ?`;
          rows = this.sqlite
            .prepare(pageSql)
            .all(...cteArgs, ...filterParams, options.limit, pageStart) as Record<string, unknown>[];
        } else {
          targetRecordFound = false;
        }
      }

      if (rows.length === 0 && !targetRecordFound) {
        if (decoded && decoded.sort === options.sort) {
          const op = options.sort === 'TITLE' ? '>' : '<';
          const invOp = options.sort === 'TITLE' ? '<' : '>';
          const col =
            options.sort === 'TITLE'
              ? 'title_norm'
              : options.sort === 'NEWEST_RESULT'
                ? 'result_sort_time'
                : 'effective_needs_human';
          if (decoded.dir === 'prev') {
            const revWhere = `(${col} ${invOp} ? OR (${col} = ? AND record_id < ?))`;
            const pWhere = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')} AND ${revWhere}` : `WHERE ${revWhere}`;
            const revRows = (
              this.sqlite
                .prepare(`${ctePrefix}SELECT * FROM ${tableRef} ${pWhere} ORDER BY ${buildReverseSortOrderBy(options.sort)} LIMIT ?`)
                .all(...cteArgs, ...filterParams, decoded.v1, decoded.v1, decoded.id, options.limit) as Record<string, unknown>[]
            ).reverse();
            if (revRows.length < options.limit) {
              rows = this.sqlite
                .prepare(`${ctePrefix}SELECT * FROM ${tableRef} ${whereStr} ORDER BY ${sortOrder} LIMIT ?`)
                .all(...cteArgs, ...filterParams, options.limit) as Record<string, unknown>[];
              positionOffset = 0;
            } else {
              rows = revRows;
              const firstRow = rows[0]!;
              const firstV1 = options.sort === 'TITLE'
                ? String(firstRow.title_norm ?? '')
                : options.sort === 'NEWEST_RESULT'
                  ? String(firstRow.result_sort_time ?? '')
                  : Number(firstRow.effective_needs_human ?? 0);
              const countBeforeSql = `${ctePrefix}SELECT COUNT(*) AS c FROM ${tableRef} ${whereStr ? `${whereStr} AND ` : 'WHERE '} (${col} ${invOp} ? OR (${col} = ? AND record_id < ?))`;
              positionOffset = (
                this.sqlite
                  .prepare(countBeforeSql)
                  .get(...cteArgs, ...filterParams, firstV1, firstV1, String(firstRow.record_id)) as { c: number }
              ).c;
            }
          } else {
            const cursorWhere = `(${col} ${op} ? OR (${col} = ? AND record_id > ?))`;
            const pWhere = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')} AND ${cursorWhere}` : `WHERE ${cursorWhere}`;
            rows = this.sqlite
              .prepare(`${ctePrefix}SELECT * FROM ${tableRef} ${pWhere} ORDER BY ${sortOrder} LIMIT ?`)
              .all(...cteArgs, ...filterParams, decoded.v1, decoded.v1, decoded.id, options.limit) as Record<string, unknown>[];
            const countBeforeSql = `${ctePrefix}SELECT COUNT(*) AS c FROM ${tableRef} ${whereStr ? `${whereStr} AND ` : 'WHERE '} (${col} ${invOp} ? OR (${col} = ? AND record_id <= ?))`;
            positionOffset = (
              this.sqlite
                .prepare(countBeforeSql)
                .get(...cteArgs, ...filterParams, decoded.v1, decoded.v1, decoded.id) as { c: number }
            ).c;
          }
        } else {
          const querySql = `${ctePrefix}SELECT * FROM ${tableRef} ${whereStr} ORDER BY ${sortOrder} LIMIT ?`;
          rows = this.sqlite
            .prepare(querySql)
            .all(...cteArgs, ...filterParams, options.limit) as Record<string, unknown>[];
          positionOffset = 0;
        }
      }

      const items = rows.map((r) => mapSlimItem(r, options.stage));
      const nextCursor =
        rows.length > 0 && positionOffset + rows.length < totalFiltered
          ? encodeCursor(options.sort, rows[rows.length - 1]!, 'next')
          : null;
      const prevCursor =
        positionOffset > 0 && rows.length > 0
          ? encodeCursor(options.sort, rows[0]!, 'prev')
          : null;

      return {
        items,
        counts,
        page: {
          limit: options.limit,
          cursor: options.cursor ?? null,
          nextCursor,
          prevCursor,
          totalFiltered,
          positionOffset,
          targetRecordFound,
          targetRecordIndexInPage,
        },
      };
    } finally {
      if (useTemp) {
        this.sqlite.exec('DROP TABLE IF EXISTS temp._m46_review_status;');
      }
    }
  }

  queryStageDecisionsExportBatch(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    protocolVersionId: string,
    options: StageDecisionsExportBatchOptions
  ): Record<string, unknown>[] {
    return queryStageDecisionsExportBatchSql(this.sqlite, projectId, stage, protocolVersionId, options);
  }

  iterateStageDecisionsExport(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    protocolVersionId: string,
    options: Omit<StageDecisionsExportBatchOptions, 'limit'>
  ): IterableIterator<Record<string, unknown>> {
    return iterateStageDecisionsExportSql(this.sqlite, projectId, stage, protocolVersionId, options);
  }

  countStageDecisionsExport(
    projectId: string,
    stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    protocolVersionId: string,
    options: StageDecisionsExportCountOptions
  ): number {
    return countStageDecisionsExportSql(this.sqlite, projectId, stage, protocolVersionId, options);
  }
}
