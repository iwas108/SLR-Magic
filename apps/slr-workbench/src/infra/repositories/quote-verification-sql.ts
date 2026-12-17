export const LATEST_STAGE2_RESULTS_FOR_RUN_SQL = `
  WITH ranked_sr AS (
    SELECT
      id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json,
      decision, primary_code, all_codes_json, qa_total, qa_band,
      needs_human, needs_human_reasons_json, quote_checks_json,
      outcome_status, error_code, created_at,
      ROW_NUMBER() OVER (
        PARTITION BY record_id
        ORDER BY created_at DESC, rowid DESC
      ) AS rn
    FROM stage_results
    WHERE project_id = ? AND run_id = ? AND stage IN ('STAGE_2', 'STAGE_3', 'STAGE_4')
  )
  SELECT
    id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json,
    decision, primary_code, all_codes_json, qa_total, qa_band,
    needs_human, needs_human_reasons_json, quote_checks_json,
    outcome_status, error_code, created_at
  FROM ranked_sr
  WHERE rn = 1
  ORDER BY record_id ASC
`;

export const INSERT_APPENDED_STAGE_RESULT_SQL = `
  INSERT INTO stage_results (
    id, project_id, run_id, llm_call_id, record_id, stage,
    payload_json, derived_json, decision, primary_code, all_codes_json,
    qa_total, qa_band, needs_human, needs_human_reasons_json,
    quote_checks_json, outcome_status, error_code, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

export const LIST_REVERIFIED_CANDIDATES_WITH_FILE_SQL = `
  WITH latest_sr AS (
    SELECT id, record_id,
      ROW_NUMBER() OVER (
        PARTITION BY record_id
        ORDER BY created_at DESC, rowid DESC
      ) AS sr_rn
    FROM stage_results
    WHERE project_id = ? AND run_id = ? AND stage IN ('STAGE_2', 'STAGE_3', 'STAGE_4')
  ),
  latest_verifications AS (
    SELECT qv.stage_result_id, sr.record_id, qv.verifier_version, qv.extractor_version,
      ROW_NUMBER() OVER (
        PARTITION BY qv.stage_result_id, qv.criterion_code, qv.quote_index
        ORDER BY qv.verifier_version DESC, qv.created_at DESC, qv.rowid DESC
      ) AS rn
    FROM quote_verifications qv
    INNER JOIN latest_sr sr ON sr.id = qv.stage_result_id AND sr.sr_rn = 1
    WHERE qv.project_id = ?
  ),
  current_sr AS (
    SELECT stage_result_id, record_id,
      MIN(verifier_version) AS min_latest_vv,
      MIN(extractor_version) AS min_latest_ev
    FROM latest_verifications WHERE rn = 1
    GROUP BY stage_result_id, record_id
  )
  SELECT
    current_sr.min_latest_ev AS minLatestEv,
    (
      SELECT f2.id FROM files f2
      WHERE f2.project_id = ? AND f2.record_id = current_sr.record_id AND f2.deleted_at IS NULL
      ORDER BY f2.created_at DESC, f2.id DESC
      LIMIT 1
    ) AS latestFileId
  FROM current_sr
  WHERE min_latest_vv >= ?
`;

export const COUNT_REVERIFIED_SIMPLE_SQL = `
  WITH latest_sr AS (
    SELECT id,
      ROW_NUMBER() OVER (
        PARTITION BY record_id
        ORDER BY created_at DESC, rowid DESC
      ) AS sr_rn
    FROM stage_results
    WHERE project_id = ? AND run_id = ? AND stage IN ('STAGE_2', 'STAGE_3', 'STAGE_4')
  )
  SELECT COUNT(DISTINCT qv.stage_result_id) AS cnt
  FROM quote_verifications qv
  INNER JOIN latest_sr sr ON sr.id = qv.stage_result_id AND sr.sr_rn = 1
  WHERE qv.project_id = ? AND qv.verifier_version = ?
`;

export const FIND_LATEST_FOR_RUN_SQL = `
  WITH latest_sr AS (
    SELECT id,
      ROW_NUMBER() OVER (
        PARTITION BY record_id
        ORDER BY created_at DESC, rowid DESC
      ) AS sr_rn
    FROM stage_results
    WHERE project_id = ? AND run_id = ? AND stage IN ('STAGE_2', 'STAGE_3', 'STAGE_4')
  ),
  ranked AS (
    SELECT
      qv.id, qv.project_id, qv.stage_result_id, qv.criterion_code, qv.quote_index,
      qv.verifier_version, qv.extractor_version, qv.match_type, qv.quote_verified,
      qv.similarity_score, qv.page, qv.match_start, qv.match_end, qv.created_at,
      ROW_NUMBER() OVER (
        PARTITION BY qv.stage_result_id, qv.criterion_code, qv.quote_index
        ORDER BY qv.verifier_version DESC, qv.created_at DESC, qv.rowid DESC
      ) AS rn
    FROM quote_verifications qv
    INNER JOIN latest_sr sr ON sr.id = qv.stage_result_id AND sr.sr_rn = 1
    WHERE qv.project_id = ?
  )
  SELECT * FROM ranked WHERE rn = 1
`;

export const FIND_SUPERSEDED_RECORD_IDS_IN_RUN_SQL = `
  WITH ranked_all AS (
    SELECT sr.record_id, sr.run_id,
      ROW_NUMBER() OVER (
        PARTITION BY sr.record_id, sr.stage
        ORDER BY sr.created_at DESC, sr.rowid DESC
      ) AS rn
    FROM stage_results sr
    INNER JOIN runs r ON r.id = sr.run_id AND r.project_id = sr.project_id
    WHERE sr.project_id = ?
      AND sr.stage = (SELECT r2.stage FROM runs r2 WHERE r2.id = ? AND r2.project_id = ?)
      AND (r.run_kind IS NULL OR r.run_kind NOT IN ('REPEAT_SAMPLE', 'REPEAT'))
  )
  SELECT record_id AS recordId FROM ranked_all
  WHERE rn = 1 AND run_id != ?
`;
