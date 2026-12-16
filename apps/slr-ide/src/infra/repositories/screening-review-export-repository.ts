import type Database from 'better-sqlite3';
import type { ReviewQueueFilter } from '@/application/use-cases/screening-dto';
import {
  buildBaseRecordStatusCte,
  buildFilterCondition,
  buildSearchCondition,
  getBaseCteBindings,
} from './screening-review-sql';

export interface StageDecisionsExportBatchOptions {
  readonly filter?: ReviewQueueFilter;
  readonly subFilter?: string;
  readonly query?: string;
  readonly afterRecordId?: string;
  readonly limit: number;
  readonly s1SourcePvId?: string;
  readonly s2SourcePvId?: string;
  readonly s3SourcePvId?: string;
}

export interface StageDecisionsExportCountOptions {
  readonly filter?: ReviewQueueFilter;
  readonly subFilter?: string;
  readonly query?: string;
  readonly excludeLowQuality?: boolean;
  readonly s1SourcePvId?: string;
  readonly s2SourcePvId?: string;
  readonly s3SourcePvId?: string;
}

function buildStageDecisionsExportSelect(
  projectId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
  protocolVersionId: string,
  options: Omit<StageDecisionsExportBatchOptions, 'limit'>,
  limit?: number
): { readonly sql: string; readonly params: unknown[] } {
  const baseCte = buildBaseRecordStatusCte(stage);
  const baseParams = getBaseCteBindings(
    projectId, stage, protocolVersionId,
    options.s1SourcePvId, options.s2SourcePvId, options.s3SourcePvId
  );
  const f = buildFilterCondition(options.filter ?? 'ALL_SCREENED', options.subFilter, projectId);
  const s = buildSearchCondition(options.query ?? '', 'rs');
  const whereClauses: string[] = [];
  if (f.sql) whereClauses.push(f.sql);
  if (s.sql) whereClauses.push(s.sql);
  if (options.afterRecordId) whereClauses.push('rs.record_id > ?');
  const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const limitSql = typeof limit === 'number' ? 'LIMIT ?' : '';
  const filterParams: unknown[] = [
    ...baseParams, ...f.params, ...s.params,
    ...(options.afterRecordId ? [options.afterRecordId] : []),
    ...(typeof limit === 'number' ? [limit] : []),
  ];

  const sql = `
    ${baseCte}
    SELECT
      rs.record_id, rs.title, rs.year, rs.doi, rs.venue,
      rs.model_outcome_status, rs.model_error_code,
      rs.model_decision, rs.model_primary_code, rs.model_all_codes_json,
      rs.model_qa_total, rs.model_qa_band,
      rs.model_confidence, rs.model_twin_label, rs.model_needs_human, rs.needs_human_reasons_json,
      sr.payload_json, sr.quote_checks_json,
      rs.human_decision, rs.human_primary_code, rs.human_all_codes_json, rs.human_rationale,
      rs.human_qa_scores_json, rs.human_qa_total, rs.human_qa_band,
      rs.human_protocol_version_id, rs.hd_created_at,
      rs.effective_outcome_status, rs.effective_error_code,
      rs.effective_decision, rs.effective_source,
      rs.effective_qa_total, rs.effective_qa_band,
      r.protocol_version_id AS run_protocol_version_id, pv.semver AS run_protocol_semver, pv.content_sha256 AS run_protocol_sha256,
      r.id AS run_id, r.model_id AS run_model_id, r.thinking_level AS run_thinking_level,
      r.service_tier AS run_service_tier, r.temperature AS run_temperature,
      c.id AS llm_call_id, c.input_tokens, c.output_tokens, c.thinking_tokens, c.cost_usd,
      rs.sr_created_at,
      rs.v1_decision, rs.v1_exclusion_code,
      (SELECT GROUP_CONCAT(tag, '; ') FROM record_tags rt WHERE rt.project_id = rs.project_id AND rt.record_id = rs.record_id) AS tags_str,
      hpv.semver AS human_protocol_semver,
      COALESCE((
        SELECT s.prisma_column
        FROM record_sources rsrc
        INNER JOIN import_batches ib ON ib.id = rsrc.batch_id AND ib.project_id = rsrc.project_id
        INNER JOIN searches s ON s.id = ib.search_id AND s.project_id = ib.project_id
        WHERE rsrc.project_id = rs.project_id AND rsrc.record_id = rs.record_id AND +rsrc.status = 'PRIMARY'
        ORDER BY rsrc.created_at ASC, rsrc.rowid ASC
        LIMIT 1
      ), 'DATABASES') AS identification_arm
    FROM record_status rs
    LEFT JOIN stage_results sr ON sr.id = rs.sr_id
    LEFT JOIN runs r ON r.id = sr.run_id
    LEFT JOIN protocol_versions pv ON pv.id = r.protocol_version_id
    LEFT JOIN llm_calls c ON c.id = sr.llm_call_id
    LEFT JOIN protocol_versions hpv ON hpv.id = rs.human_protocol_version_id
    ${whereStr}
    ORDER BY rs.record_id ASC
    ${limitSql}
  `;
  return { sql, params: filterParams };
}

export function queryStageDecisionsExportBatchSql(
  sqlite: Database.Database,
  projectId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
  protocolVersionId: string,
  options: StageDecisionsExportBatchOptions
): Record<string, unknown>[] {
  const { sql, params } = buildStageDecisionsExportSelect(projectId, stage, protocolVersionId, options, options.limit);
  return sqlite.prepare(sql).all(...params) as Record<string, unknown>[];
}

export function iterateStageDecisionsExportSql(
  sqlite: Database.Database,
  projectId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
  protocolVersionId: string,
  options: Omit<StageDecisionsExportBatchOptions, 'limit'>
): IterableIterator<Record<string, unknown>> {
  const { sql, params } = buildStageDecisionsExportSelect(projectId, stage, protocolVersionId, options);
  return sqlite.prepare(sql).iterate(...params) as IterableIterator<Record<string, unknown>>;
}

export function countStageDecisionsExportSql(
  sqlite: Database.Database,
  projectId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
  protocolVersionId: string,
  options: StageDecisionsExportCountOptions
): number {
  const baseCte = buildBaseRecordStatusCte(stage);
  const baseParams = getBaseCteBindings(
    projectId, stage, protocolVersionId,
    options.s1SourcePvId, options.s2SourcePvId, options.s3SourcePvId
  );
  const f = buildFilterCondition(options.filter ?? 'ALL_SCREENED', options.subFilter, projectId);
  const s = buildSearchCondition(options.query ?? '', 'rs');
  const whereClauses: string[] = [];
  if (f.sql) whereClauses.push(f.sql);
  if (s.sql) whereClauses.push(s.sql);
  if (options.excludeLowQuality && stage === 'STAGE_3') {
    whereClauses.push("COALESCE(rs.effective_qa_band, '') != 'LOW'");
  }
  const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const row = sqlite
    .prepare(`${baseCte} SELECT COUNT(*) AS cnt FROM record_status rs ${whereStr}`)
    .get(...baseParams, ...f.params, ...s.params) as { cnt: number } | undefined;
  return row?.cnt ?? 0;
}
