import type { ReviewQueueFilter, ReviewQueueSort } from '@/application/use-cases/screening-dto';

export function getBaseCteBindings(
  projectId: string,
  stage: string,
  protocolVersionId: string,
  s1SourcePvId: string = protocolVersionId,
  s2SourcePvId: string = protocolVersionId,
  s3SourcePvId: string = protocolVersionId
): unknown[] {
  const stageSourcePvId =
    stage === 'STAGE_1'
      ? s1SourcePvId
      : stage === 'STAGE_2'
        ? s2SourcePvId
        : stage === 'STAGE_3'
          ? s3SourcePvId
          : protocolVersionId;
  const common: unknown[] = [
    stage, stageSourcePvId, stage, stageSourcePvId,
    stage, stage, stage, stage, projectId,
  ];
  if (stage === 'STAGE_2') {
    return [...common, s1SourcePvId];
  }
  return common;
}

export function buildBaseRecordStatusCte(stage: string): string {
  let stageScopeFilter = '';
  if (stage === 'STAGE_2') {
    stageScopeFilter = `
      AND COALESCE(
        (
          SELECT hd1.decision
          FROM human_decisions hd1
          WHERE hd1.project_id = cr.project_id
            AND hd1.stage = 'STAGE_1'
            AND hd1.record_id = cr.id
            AND hd1.mode = 'STANDARD'
            AND hd1.decision IS NOT NULL
          ORDER BY hd1.created_at DESC, hd1.rowid DESC
          LIMIT 1
        ),
        (
          SELECT sr1.decision
          FROM stage_results sr1
          INNER JOIN runs r1 ON r1.id = sr1.run_id AND r1.project_id = sr1.project_id
          WHERE sr1.project_id = cr.project_id
            AND sr1.stage = 'STAGE_1'
            AND sr1.record_id = cr.id
            AND r1.protocol_version_id = ?
            AND (r1.run_kind IS NULL OR r1.run_kind != 'REPEAT_SAMPLE')
          ORDER BY sr1.created_at DESC, sr1.rowid DESC
          LIMIT 1
        )
      ) = 'INCLUDE'
    `;
  } else if (stage === 'STAGE_3') {
    stageScopeFilter = `
      AND cr.primary_study_record_id IS NULL
      AND (
        SELECT hd2.decision
        FROM human_decisions hd2
        WHERE hd2.project_id = cr.project_id
          AND hd2.stage = 'STAGE_2'
          AND hd2.record_id = cr.id
          AND hd2.mode = 'STANDARD'
          AND hd2.decision IS NOT NULL
        ORDER BY hd2.created_at DESC, hd2.rowid DESC
        LIMIT 1
      ) = 'INCLUDE'
    `;
  }

  const refDecisionExpr =
    stage === 'STAGE_1'
      ? `CASE WHEN rd.stage = 'STAGE_1' THEN rd.decision WHEN rd.stage IN ('STAGE_2', 'STAGE_3') THEN 'INCLUDE' ELSE rd.decision END`
      : `rd.decision`;
  const refCodeExpr =
    stage === 'STAGE_1'
      ? `CASE WHEN rd.stage = 'STAGE_1' THEN rd.exclusion_code ELSE NULL END`
      : `rd.exclusion_code`;
  const isPdfRemovedExpr = (stage === 'STAGE_2' || stage === 'STAGE_3')
    ? `CASE WHEN EXISTS (
        SELECT 1 FROM retrieval_events re
        WHERE re.project_id = cr.project_id AND re.record_id = cr.id
          AND json_extract(re.detail_json, '$.action') = 'DELETE_FILE'
          AND re.created_at > MAX(COALESCE(sr.created_at, ''), COALESCE(hd.created_at, ''))
          AND (sr.id IS NOT NULL OR hd.id IS NOT NULL)
      ) THEN 1 ELSE 0 END`
    : `0`;

  const needsHumanExpr =
    stage === 'STAGE_2'
      ? `CASE WHEN (${isPdfRemovedExpr}) = 1 THEN 1 WHEN hd.id IS NULL AND (sr.needs_human = 1 OR sr.outcome_status = 'NOT_ASSESSED' OR sr.decision = 'INCLUDE') THEN 1 ELSE 0 END`
      : stage === 'STAGE_3'
        ? `CASE WHEN (${isPdfRemovedExpr}) = 1 THEN 1 WHEN hd.id IS NULL AND sr.id IS NOT NULL THEN 1 ELSE 0 END`
        : `CASE WHEN hd.id IS NULL AND (sr.needs_human = 1 OR sr.outcome_status = 'NOT_ASSESSED') THEN 1 ELSE 0 END`;

  return `
WITH record_status AS (
  SELECT
    cr.id AS record_id, cr.project_id, cr.title, cr.title_norm, cr.authors, cr.year, cr.doi, cr.doi_norm,
    cr.venue, cr.document_type, cr.primary_study_record_id AS primary_study_record_id,
    sr.id AS sr_id, COALESCE(sr.outcome_status, 'ASSESSED') AS model_outcome_status, sr.error_code AS model_error_code,
    CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' THEN sr.decision ELSE NULL END AS model_decision,
    CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' THEN sr.primary_code ELSE NULL END AS model_primary_code,
    CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' THEN sr.all_codes_json ELSE '[]' END AS model_all_codes_json,
    CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' THEN sr.qa_total ELSE NULL END AS model_qa_total,
    CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' THEN sr.qa_band ELSE NULL END AS model_qa_band,
    CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' THEN json_extract(sr.payload_json, '$.confidence') ELSE NULL END AS model_confidence,
    CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' THEN json_extract(sr.payload_json, '$.twin_label') ELSE NULL END AS model_twin_label,
    CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') = 'NOT_ASSESSED' THEN 1 ELSE sr.needs_human END AS model_needs_human,
    CASE
      WHEN (${isPdfRemovedExpr}) = 1 THEN (
        CASE
          WHEN sr.needs_human_reasons_json IS NULL OR sr.needs_human_reasons_json = '[]'
            THEN '["PDF_REMOVED_AFTER_SCREENING"]'
          WHEN sr.needs_human_reasons_json LIKE '%PDF_REMOVED_AFTER_SCREENING%'
            THEN sr.needs_human_reasons_json
          ELSE json_insert(sr.needs_human_reasons_json, '$[#]', 'PDF_REMOVED_AFTER_SCREENING')
        END
      )
      ELSE COALESCE(sr.needs_human_reasons_json, '[]')
    END AS needs_human_reasons_json,
    sr.created_at AS sr_created_at,
    rep.decision AS repeat_decision, rep.primary_code AS repeat_primary_code,
    CASE
      WHEN sr.decision IS NOT NULL AND rep.decision IS NOT NULL AND sr.decision != rep.decision THEN 1 ELSE 0
    END AS disagrees_repeat,
    hd.id AS hd_id, hd.decision AS human_decision, hd.primary_code AS human_primary_code,
    hd.all_codes_json AS human_all_codes_json, hd.qa_scores_json AS human_qa_scores_json,
    hd.qa_total AS human_qa_total, hd.qa_band AS human_qa_band,
    hd.rationale AS human_rationale, hd.protocol_version_id AS human_protocol_version_id,
    hd.created_at AS hd_created_at,
    CASE WHEN hd.id IS NOT NULL THEN 'HUMAN' WHEN sr.id IS NOT NULL THEN 'AI' ELSE 'UNSCREENED' END AS effective_source,
    CASE WHEN hd.id IS NOT NULL THEN 'ASSESSED' WHEN sr.id IS NOT NULL THEN COALESCE(sr.outcome_status, 'ASSESSED') ELSE NULL END AS effective_outcome_status,
    CASE WHEN hd.id IS NOT NULL THEN NULL WHEN sr.id IS NOT NULL THEN sr.error_code ELSE NULL END AS effective_error_code,
    CASE
      WHEN hd.id IS NOT NULL THEN COALESCE(hd.decision, CASE WHEN hd.qa_total IS NOT NULL THEN 'INCLUDE' ELSE NULL END)
      WHEN sr.id IS NOT NULL AND COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' THEN COALESCE(sr.decision, CASE WHEN sr.qa_total IS NOT NULL THEN 'INCLUDE' ELSE NULL END)
      ELSE NULL
    END AS effective_decision,
    CASE
      WHEN hd.id IS NOT NULL THEN (CASE WHEN hd.decision = 'EXCLUDE' THEN COALESCE(hd.primary_code, 'NONE') ELSE 'NONE' END)
      WHEN sr.id IS NOT NULL AND COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' THEN (CASE WHEN sr.decision = 'EXCLUDE' THEN COALESCE(sr.primary_code, 'NONE') ELSE 'NONE' END)
      ELSE NULL
    END AS effective_primary_code,
    CASE WHEN hd.id IS NOT NULL THEN hd.all_codes_json WHEN sr.id IS NOT NULL AND COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' THEN sr.all_codes_json ELSE '[]' END AS effective_all_codes_json,
    COALESCE(hd.qa_total, CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' THEN sr.qa_total ELSE NULL END) AS effective_qa_total,
    COALESCE(hd.qa_band, CASE WHEN COALESCE(sr.outcome_status, 'ASSESSED') != 'NOT_ASSESSED' THEN sr.qa_band ELSE NULL END) AS effective_qa_band,
    ${needsHumanExpr} AS effective_needs_human,
    COALESCE(hd.created_at, sr.created_at, '') AS result_sort_time,
    ${refDecisionExpr} AS v1_decision, ${refCodeExpr} AS v1_exclusion_code, rd.source_label AS v1_source_label,
    CASE
      WHEN (${refDecisionExpr}) IS NOT NULL AND COALESCE(hd.decision, sr.decision) IS NOT NULL
           AND (${refDecisionExpr}) != COALESCE(hd.decision, sr.decision) THEN 1 ELSE 0
    END AS disagrees_v1,
    CASE WHEN EXISTS (
      SELECT 1 FROM record_tags rt WHERE rt.project_id = cr.project_id AND rt.record_id = cr.id AND lower(rt.tag) = 'benchmark'
    ) THEN 1 ELSE 0 END AS is_benchmark,
    CASE WHEN EXISTS (
      SELECT 1 FROM files f
      INNER JOIN file_checks fc ON fc.file_id = f.id AND fc.project_id = f.project_id
      WHERE f.project_id = cr.project_id AND f.record_id = cr.id AND fc.status = 'NEEDS_CHECK' AND f.deleted_at IS NULL
    ) THEN 1 ELSE 0 END AS fulltext_needs_check
  FROM records cr
  LEFT JOIN stage_results sr ON sr.rowid = (
    SELECT sr_i.rowid
    FROM stage_results sr_i
    INNER JOIN runs r_i ON r_i.id = sr_i.run_id AND r_i.project_id = sr_i.project_id
    WHERE sr_i.project_id = cr.project_id
      AND sr_i.stage = ?
      AND sr_i.record_id = cr.id
      AND r_i.protocol_version_id = ?
      AND (r_i.run_kind IS NULL OR r_i.run_kind != 'REPEAT_SAMPLE')
    ORDER BY sr_i.created_at DESC, sr_i.rowid DESC
    LIMIT 1
  )
  LEFT JOIN stage_results rep ON rep.rowid = (
    SELECT rep_i.rowid
    FROM stage_results rep_i
    INNER JOIN runs rep_r ON rep_r.id = rep_i.run_id AND rep_r.project_id = rep_i.project_id
    WHERE rep_i.project_id = cr.project_id
      AND rep_i.stage = ?
      AND rep_i.record_id = cr.id
      AND rep_r.protocol_version_id = ?
      AND rep_r.run_kind = 'REPEAT_SAMPLE'
    ORDER BY rep_i.created_at DESC, rep_i.rowid DESC
    LIMIT 1
  )
  LEFT JOIN human_decisions hd ON hd.rowid = (
    SELECT hd_i.rowid
    FROM human_decisions hd_i
    WHERE hd_i.project_id = cr.project_id
      AND hd_i.stage = ?
      AND hd_i.record_id = cr.id
      AND hd_i.mode = 'STANDARD'
      AND (hd_i.decision IS NOT NULL OR hd_i.qa_total IS NOT NULL)
    ORDER BY hd_i.created_at DESC, hd_i.rowid DESC
    LIMIT 1
  )
  LEFT JOIN reference_decisions rd ON rd.rowid = (
    SELECT rd_i.rowid
    FROM reference_decisions rd_i
    WHERE rd_i.project_id = cr.project_id
      AND rd_i.record_id = cr.id
      AND (rd_i.stage = ? OR (? = 'STAGE_1' AND rd_i.stage IN ('STAGE_2', 'STAGE_3')))
    ORDER BY
      CASE WHEN rd_i.stage = ? THEN 1 ELSE 2 END ASC,
      rd_i.created_at DESC, rd_i.rowid DESC
    LIMIT 1
  )
  WHERE cr.project_id = ? AND cr.canonical_into_id IS NULL
  ${stageScopeFilter}
)
  `.trim();
}

export function buildFilterCondition(
  filter: ReviewQueueFilter,
  subFilter?: string,
  projectId?: string
): { readonly sql: string; readonly params: unknown[] } {
  const params: unknown[] = [];
  let sql = '';
  switch (filter) {
    case 'ALL_SCREENED':
      sql = "effective_source != 'UNSCREENED'";
      break;
    case 'UNSCREENED':
      sql = "effective_source = 'UNSCREENED'";
      break;
    case 'INCLUDE':
      sql = "effective_decision = 'INCLUDE'";
      break;
    case 'EXCLUDE':
      if (subFilter && subFilter.trim().length > 0) {
        sql = "effective_decision = 'EXCLUDE' AND effective_primary_code = ?";
        params.push(subFilter.trim());
      } else {
        sql = "effective_decision = 'EXCLUDE'";
      }
      break;
    case 'NEEDS_HUMAN':
      if (subFilter && subFilter.trim().length > 0) {
        sql = "effective_needs_human = 1 AND EXISTS (SELECT 1 FROM json_each(needs_human_reasons_json) WHERE value = ?)";
        params.push(subFilter.trim());
      } else {
        sql = "effective_needs_human = 1";
      }
      break;
    case 'HUMAN_REVIEWED':
      sql = "effective_source = 'HUMAN'";
      break;
    case 'DISAGREEMENT_V1':
      sql = 'disagrees_v1 = 1';
      break;
    case 'REPEAT_DISAGREEMENT':
      sql = 'disagrees_repeat = 1';
      break;
    case 'BENCHMARK':
      sql = 'is_benchmark = 1';
      break;
    case 'PILOT_SAMPLE':
      if (projectId) {
        sql = `record_id IN (
          SELECT sm.record_id
          FROM samples s
          INNER JOIN sample_members sm ON sm.sample_id = s.id AND sm.project_id = s.project_id
          WHERE s.project_id = ? AND s.sample_type IN ('STAGE3_4_PILOT', 'BLIND_CODING')
        )`;
        params.push(projectId);
      }
      break;
  }
  return { sql, params };
}

export { buildSearchCondition } from './screening-review-search-sql';

export function buildSortOrderBy(sort: ReviewQueueSort): string {
  if (sort === 'NEWEST_RESULT') return 'result_sort_time DESC, record_id ASC';
  if (sort === 'TITLE') return 'title_norm ASC, record_id ASC';
  return 'effective_needs_human DESC, record_id ASC';
}

export function buildReverseSortOrderBy(sort: ReviewQueueSort): string {
  if (sort === 'NEWEST_RESULT') return 'result_sort_time ASC, record_id DESC';
  if (sort === 'TITLE') return 'title_norm DESC, record_id DESC';
  return 'effective_needs_human ASC, record_id DESC';
}
