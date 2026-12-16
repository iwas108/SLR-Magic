import { seedProtocolFromDocs } from '../../use-cases/protocol-use-cases';
import { seedRegressionProject } from './m5-51a-fixture-seed';

type SqliteLike = {
  prepare: (sql: string) => {
    run: (...args: ReadonlyArray<string | number | null>) => unknown;
    get: (...args: ReadonlyArray<string | number | null>) => unknown;
  };
};

type ParitySeedContainer = Parameters<typeof seedProtocolFromDocs>[0] &
  Parameters<typeof seedRegressionProject>[0] & {
    readonly projects: {
      insert: (p: { id: string; name: string; description: string; createdAt: string; updatedAt: string }) => void;
    };
    readonly dbHandle: {
      readonly sqlite: unknown;
    };
  };

export function seedM551bParityProject(
  container: ParitySeedContainer,
  projectId: string
): { readonly pv1Id: string; readonly pv2Id: string } {
  container.projects.insert({
    id: projectId,
    name: 'M5.51b Parity Project',
    description: 'Export counts and parity test',
    createdAt: '2026-10-13T10:00:00.000Z',
    updatedAt: '2026-11-30T10:00:00.000Z',
  });

  const p1 = seedProtocolFromDocs(container, projectId);
  if (!p1.ok) throw new Error(p1.error);
  const pv1Id = p1.value.id;
  const pv2Id = 'pv-frozen-v230';

  seedRegressionProject(container, projectId, pv1Id);

  const sqlite = container.dbHandle.sqlite as SqliteLike;
  const now = '2026-11-30T11:00:00.000Z';

  const row1 = sqlite.prepare(`SELECT codebook_json FROM protocol_versions WHERE id = ?`).get(pv1Id) as {
    codebook_json: string;
  };
  const cb = JSON.parse(row1.codebook_json) as Record<string, unknown>;
  cb.version = '2.3.0';
  sqlite.prepare(`UPDATE protocol_versions SET status = 'SUPERSEDED', created_at = '2026-10-15T00:00:00.000Z' WHERE id = ?`).run(pv1Id);
  sqlite
    .prepare(
      `INSERT INTO protocol_versions (
         id, project_id, version_number, semver, status, parent_version_id,
         criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json,
         content_sha256, change_note, created_at, frozen_at
       )
       SELECT ?, project_id, 2, '1.4.1', 'FROZEN', ?,
              criteria_json, prompts_json, schemas_json, ?, qa_thresholds_json,
              'sha-pv2', 'Frozen v1.4.1 with codebook 2.3.0', '2026-11-20T00:00:00.000Z', '2026-11-20T00:00:00.000Z'
       FROM protocol_versions WHERE id = ?`
    )
    .run(pv2Id, pv1Id, JSON.stringify(cb), pv1Id);

  sqlite
    .prepare(
      `UPDATE coding_records
       SET derived_json = '{"status_LATENCY":"R","status_MEMORY":"R","status_ENERGY":"M","status_THERMAL":"N","status_NETWORK":"R","status_COMPUTE_UTIL":"N","status_SIZE_MASS":"N","lowest_twin_tier":"FIELD_NODE","lowest_edge_tier":"FIELD_NODE","agri_label":"FIELD","full_footprint":false,"hil_flag":false,"hil_any":false}',
           payload_json = '{"fields":{},"evidence":[]}'
       WHERE project_id = ?`
    )
    .run(projectId);

  sqlite.prepare(`INSERT INTO source_rows (id, project_id, batch_id, row_index, raw_title, raw_row_json, created_at) VALUES ('sr-manual-dup', ?, 'b-gs', 99, 'Manual Dup Title', '{}', ?)`).run(projectId, now);
  sqlite.prepare(`INSERT INTO records (id, project_id, canonical_into_id, title, title_norm, created_at, updated_at) VALUES ('rec-manual-dup', ?, 'om-1', 'Manual Merged Paper', 'manual merged paper', ?, ?)`).run(projectId, now, now);
  sqlite.prepare(`INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, matched_by, created_at) VALUES ('rs-manual-dup', ?, 'b-gs', 'sr-manual-dup', 'rec-manual-dup', 'PRIMARY', NULL, ?)`).run(projectId, now);

  sqlite
    .prepare(
      `INSERT INTO runs (
         id, project_id, protocol_version_id, stage, run_kind, provider, model_id,
         thinking_level, concurrency, min_delay_ms, budget_cap_usd, status,
         total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, created_at
       ) VALUES
         ('run-repeat', ?, ?, 'STAGE_1', 'REPEAT_SAMPLE', 'MOCK', 'mock-model', 'LOW', 1, 0, 10, 'COMPLETED', 1, 1, 0, 'p', 's', ?),
         ('run-pv2-other', ?, ?, 'STAGE_1', 'PRODUCTION', 'MOCK', 'mock-model', 'LOW', 1, 0, 10, 'COMPLETED', 1, 1, 0, 'p', 's', ?)`
    )
    .run(projectId, pv1Id, now, projectId, pv2Id, now);
  sqlite.prepare(`INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at) VALUES ('job-rep', ?, 'run-repeat', 'db-1', 'SUCCEEDED', ?, ?), ('job-pv2', ?, 'run-pv2-other', 'db-2', 'SUCCEEDED', ?, ?)`).run(projectId, now, now, projectId, now, now);
  sqlite.prepare(`INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, request_hash, raw_response_text, input_tokens, output_tokens, cost_usd, duration_ms, created_at) VALUES ('call-rep', ?, 'run-repeat', 'job-rep', 'db-1', 1, 'MOCK', 'mock-model', 'LOW', 'rh', '{}', 10, 10, 0, 10, ?), ('call-pv2', ?, 'run-pv2-other', 'job-pv2', 'db-2', 1, 'MOCK', 'mock-model', 'LOW', 'rh', '{}', 10, 10, 0, 10, ?)`).run(projectId, now, projectId, now);
  sqlite.prepare(`INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, qa_total, qa_band, needs_human, quote_checks_json, outcome_status, created_at) VALUES ('sr-rep', ?, 'run-repeat', 'call-rep', 'db-1', 'STAGE_1', '{"criterion_results":[{"code":"EC-1","status":"PASS","quote":"REPEAT_SHOULD_NOT_APPEAR"}]}', '{}', 'INCLUDE', 'NONE', '[]', NULL, NULL, 0, '[]', 'ASSESSED', ?), ('sr-pv2-x', ?, 'run-pv2-other', 'call-pv2', 'db-2', 'STAGE_1', '{"criterion_results":[{"code":"EC-1","status":"FAIL","quote":"WRONG_PV_SHOULD_NOT_APPEAR"}]}', '{}', 'EXCLUDE', 'EC-1', '["EC-1"]', NULL, NULL, 0, '[]', 'ASSESSED', ?)`).run(projectId, now, projectId, now);

  sqlite.prepare(`INSERT INTO samples (id, project_id, sample_type, stage, seed, target_size, population_size, created_at) VALUES ('s4-pilot-1', ?, 'STAGE3_4_PILOT', 'STAGE_4', 'seed-pilot', 1, 1, ?)`).run(projectId, now);
  sqlite.prepare(`INSERT INTO sample_members (id, project_id, sample_id, record_id, sample_order, created_at) VALUES ('sm-pilot-1', ?, 's4-pilot-1', 'db-1', 1, ?)`).run(projectId, now);
  sqlite.prepare(`INSERT INTO coding_records (id, project_id, record_id, protocol_version_id, coder_type, coder_id, codebook_version, codebook_sha256, prompt_template_id, prompt_hash, payload_json, validation_json, derived_json, status, created_at) VALUES ('cod-db-1-hum', ?, 'db-1', ?, 'HUMAN', 'reviewer-1', '2.3.0', 'sha', 'stage4', 'ph', '{"fields":{},"evidence":[]}', '{}', '{"status_LATENCY":"R","status_MEMORY":"R","status_ENERGY":"M","status_THERMAL":"N","status_NETWORK":"R","status_COMPUTE_UTIL":"N","status_SIZE_MASS":"N","lowest_twin_tier":"FIELD_NODE","lowest_edge_tier":"FIELD_NODE","agri_label":"FIELD","full_footprint":false,"hil_flag":false,"hil_any":false}', 'VALID', ?)`).run(projectId, pv1Id, now);

  sqlite.prepare(`INSERT INTO samples (id, project_id, sample_type, stage, seed, target_size, population_size, pool_scope, created_at) VALUES ('d38-active-1', ?, 'STAGE4_INDEPENDENT_CORE', 'STAGE_4', 'seed-d38', 1, 1, 'OTHER_METHODS_ONLY', ?)`).run(projectId, now);
  sqlite.prepare(`INSERT INTO sample_members (id, project_id, sample_id, record_id, sample_order, created_at) VALUES ('sm-d38-1', ?, 'd38-active-1', 'om-1', 1, ?)`).run(projectId, now);
  sqlite.prepare(`INSERT INTO coding_records (id, project_id, record_id, protocol_version_id, coder_type, coder_id, coding_role, codebook_version, codebook_sha256, prompt_template_id, prompt_hash, payload_json, validation_json, derived_json, status, created_at) VALUES ('cod-om-1-ind', ?, 'om-1', ?, 'HUMAN', 'ind-1', 'BLIND_CORE_CHECK', '2.3.0', 'sha', 'stage4', 'ph', '{"fields":{},"evidence":[]}', '{}', '{"status_LATENCY":"R","status_MEMORY":"M","status_ENERGY":"R","status_THERMAL":"N","status_NETWORK":"M","status_COMPUTE_UTIL":"N"}', 'VALID', ?)`).run(projectId, pv2Id, now);

  sqlite.prepare(`INSERT INTO samples (id, project_id, sample_type, stage, seed, target_size, population_size, pool_scope, created_at, superseded_at, superseded_by_decision, superseded_reason) VALUES ('d38-superseded-1', ?, 'STAGE4_INDEPENDENT_CORE', 'STAGE_4', 'seed-sup', 1, 1, 'OTHER_METHODS_ONLY', ?, ?, 'D38-rev1', 'Pilot superseded')`).run(projectId, now, now);
  sqlite.prepare(`INSERT INTO sample_members (id, project_id, sample_id, record_id, sample_order, created_at) VALUES ('sm-sup-1', ?, 'd38-superseded-1', 'db-1', 1, ?)`).run(projectId, now);

  sqlite.prepare(`INSERT INTO samples (id, project_id, sample_type, stage, seed, target_size, population_size, created_at) VALUES ('s1-audit-1', ?, 'STAGE1_EXCLUSION_AUDIT', 'STAGE_1', 'seed-audit', 1, 1, ?)`).run(projectId, now);
  sqlite.prepare(`INSERT INTO sample_members (id, project_id, sample_id, record_id, sample_order, created_at) VALUES ('sm-audit-1', ?, 's1-audit-1', 'db-7', 1, ?)`).run(projectId, now);
  sqlite.prepare(`INSERT INTO human_decisions (id, project_id, record_id, stage, mode, sample_id, decision, primary_code, all_codes_json, rationale, protocol_version_id, created_at) VALUES ('hd-audit-1', ?, 'db-7', 'STAGE_1', 'BLIND', 's1-audit-1', 'INCLUDE', 'NONE', '[]', 'FN caught', ?, ?)`).run(projectId, pv1Id, now);

  return { pv1Id, pv2Id };
}
