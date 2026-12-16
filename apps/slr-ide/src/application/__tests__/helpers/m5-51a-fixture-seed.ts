import { linkCompanionStudyRecord } from '../../use-cases/study-grouping-use-cases';

type SqliteLike = {
  prepare: (sql: string) => { run: (...args: ReadonlyArray<string | number | null>) => unknown };
};

type SeedContainer = Parameters<typeof linkCompanionStudyRecord>[0] & {
  readonly dbHandle: { readonly sqlite: unknown };
};

export function seedRegressionProject(container: SeedContainer, projectId: string, pvId: string): void {
  const now = '2026-11-30T10:00:00.000Z';
  const sqlite = container.dbHandle.sqlite as SqliteLike;

  sqlite
    .prepare(
      `INSERT INTO searches (id, project_id, source_db, search_arm, prisma_column, platform_interface, search_date, hits_reported, created_at)
       VALUES ('s-cc', ?, 'Citation chasing', 'BACKWARD_CITATION', 'OTHER_METHODS', 'Manual', '2026-11-27', 8, ?),
              ('s-cc-fwd', ?, 'Citation chasing', 'FORWARD_CITATION', 'OTHER_METHODS', 'Manual', '2026-11-29', 4, ?),
              ('s-scopus', ?, 'Scopus', 'S1', 'DATABASES', 'API', '2026-10-13', 10, ?),
              ('s-ieee', ?, 'IEEE', 'S1', 'DATABASES', 'API', '2026-10-14', 5, ?),
              ('s-gs', ?, 'Google Scholar', 'GS1', 'OTHER_METHODS', 'Web', '2026-11-07', 6, ?)`
    )
    .run(projectId, now, projectId, now, projectId, now, projectId, now, projectId, now);

  sqlite
    .prepare(
      `INSERT INTO import_batches (
         id, project_id, search_id, format, file_name, file_sha256,
         rows_in_file, rows_invalid, rows_dup_within_file, rows_dup_existing, rows_inserted,
         automation_removed_count, automation_removed_reason, other_removed_count, other_removed_reason, created_at
       ) VALUES
         ('b-scopus', ?, 's-scopus', 'CSV', 'scopus.csv', 'sha-sc', 7, 0, 1, 0, 6, 2, 'Year filter', 1, 'Book chapter', ?),
         ('b-ieee', ?, 's-ieee', 'CSV', 'ieee.csv', 'sha-ie', 5, 0, 0, 1, 4, 0, '', 0, '', ?),
         ('b-gs', ?, 's-gs', 'CSV', 'gs.csv', 'sha-gs', 4, 0, 0, 1, 3, 2, 'Ineligible document type', 0, '', ?),
         ('b-cc', ?, 's-cc', 'CSV', 'cc.csv', 'sha-cc', 8, 0, 1, 0, 7, 0, '', 0, '', ?),
         ('b-cc-fwd', ?, 's-cc-fwd', 'CSV', 'ccf.csv', 'sha-ccf', 4, 0, 0, 0, 4, 0, '', 0, '', ?)`
    )
    .run(projectId, now, projectId, now, projectId, now, projectId, now, projectId, now);

  const insSr = sqlite.prepare(`INSERT INTO source_rows (id, project_id, batch_id, row_index, raw_title, raw_row_json, created_at) VALUES (?, ?, ?, ?, ?, '{}', ?)`);
  const insRec = sqlite.prepare(`INSERT INTO records (id, project_id, canonical_into_id, title, title_norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const insSrc = sqlite.prepare(`INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);

  for (let i = 1; i <= 6; i++) {
    const id = `db-${i}`;
    insSr.run(`sr-${id}`, projectId, 'b-scopus', i, id, now);
    insRec.run(id, projectId, null, `DB Study ${id}`, `db study ${id}`, now, now);
    insSrc.run(`rs-${id}`, projectId, 'b-scopus', `sr-${id}`, id, 'PRIMARY', null, now);
  }
  insSr.run('sr-db-dup-wf', projectId, 'b-scopus', 7, 'dup-wf', now);
  insSrc.run('rs-db-dup-wf', projectId, 'b-scopus', 'sr-db-dup-wf', 'db-1', 'DUP_WITHIN_FILE', 'DOI', now);

  for (let i = 7; i <= 9; i++) {
    const id = `db-${i}`;
    insSr.run(`sr-${id}`, projectId, 'b-ieee', i - 6, id, now);
    insRec.run(id, projectId, null, `DB Study ${id}`, `db study ${id}`, now, now);
    insSrc.run(`rs-${id}`, projectId, 'b-ieee', `sr-${id}`, id, 'PRIMARY', null, now);
  }
  insSr.run('sr-db-10', projectId, 'b-ieee', 4, 'db-10', now);
  insRec.run('db-10', projectId, 'db-1', 'DB Study db-10', 'db study db-10', now, now);
  insSrc.run('rs-db-10', projectId, 'b-ieee', 'sr-db-10', 'db-10', 'PRIMARY', null, now);
  insSr.run('sr-db-dup-ex', projectId, 'b-ieee', 5, 'dup-ex', now);
  insSrc.run('rs-db-dup-ex', projectId, 'b-ieee', 'sr-db-dup-ex', 'db-2', 'DUP_EXISTING', 'TITLE_YEAR', now);

  for (let i = 1; i <= 3; i++) {
    const id = `om-${i}`;
    insSr.run(`sr-${id}`, projectId, 'b-gs', i, id, now);
    insRec.run(id, projectId, null, `OM Study ${id}`, `om study ${id}`, now, now);
    insSrc.run(`rs-${id}`, projectId, 'b-gs', `sr-${id}`, id, 'PRIMARY', null, now);
  }
  insSr.run('sr-om-dup-ex', projectId, 'b-gs', 4, 'om-dup-ex', now);
  insSrc.run('rs-om-dup-ex', projectId, 'b-gs', 'sr-om-dup-ex', 'om-1', 'DUP_EXISTING', 'DOI', now);

  const ccIds = ['om-4', 'om-5', 'om-6', 'om-7', 'om-8', 'MSZBEKKY', 'GNJBP4CP'];
  ccIds.forEach((id, idx) => {
    insSr.run(`sr-${id}`, projectId, 'b-cc', idx + 1, id, now);
    insRec.run(id, projectId, null, `OM Study ${id}`, `om study ${id}`, now, now);
    insSrc.run(`rs-${id}`, projectId, 'b-cc', `sr-${id}`, id, 'PRIMARY', null, now);
  });
  insSr.run('sr-cc-dup-wf', projectId, 'b-cc', 8, 'cc-dup-wf', now);
  insSrc.run('rs-cc-dup-wf', projectId, 'b-cc', 'sr-cc-dup-wf', 'om-4', 'DUP_WITHIN_FILE', 'DOI', now);

  for (let i = 9; i <= 12; i++) {
    const id = `om-${i}`;
    insSr.run(`sr-${id}`, projectId, 'b-cc-fwd', i - 8, id, now);
    insRec.run(id, projectId, null, `OM Study ${id}`, `om study ${id}`, now, now);
    insSrc.run(`rs-${id}`, projectId, 'b-cc-fwd', `sr-${id}`, id, 'PRIMARY', null, now);
  }

  sqlite
    .prepare(
      `INSERT INTO runs (
         id, project_id, protocol_version_id, stage, run_kind, provider, model_id,
         thinking_level, concurrency, min_delay_ms, budget_cap_usd, status,
         total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, created_at
       ) VALUES
         ('run-s1', ?, ?, 'STAGE_1', 'PRODUCTION', 'MOCK', 'mock-model', 'LOW', 1, 0, 10, 'COMPLETED', 1, 1, 0, 'p', 's', ?),
         ('run-s2', ?, ?, 'STAGE_2', 'PRODUCTION', 'MOCK', 'mock-model', 'LOW', 1, 0, 10, 'COMPLETED', 1, 1, 0, 'p', 's', ?),
         ('run-s3', ?, ?, 'STAGE_3', 'PRODUCTION', 'MOCK', 'mock-model', 'LOW', 1, 0, 10, 'COMPLETED', 1, 1, 0, 'p', 's', ?)`
    )
    .run(projectId, pvId, now, projectId, pvId, now, projectId, pvId, now);

  const insJob = sqlite.prepare(`INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'SUCCEEDED', ?, ?)`);
  const insCall = sqlite.prepare(
    `INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, request_hash, raw_response_text, input_tokens, output_tokens, cost_usd, duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, 1, 'MOCK', 'mock-model', 'LOW', 'rh', '{}', 10, 10, 0, 10, ?)`
  );
  const insStageRes = sqlite.prepare(
    `INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, qa_total, qa_band, needs_human, quote_checks_json, outcome_status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, '{}', '{}', ?, ?, ?, ?, ?, ?, '[]', ?, ?)`
  );
  const insHuman = sqlite.prepare(
    `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, primary_code, all_codes_json, qa_total, qa_band, rationale, protocol_version_id, created_at)
     VALUES (?, ?, ?, ?, 'STANDARD', ?, ?, ?, ?, ?, 'rationale', ?, ?)`
  );
  const insFile = sqlite.prepare(`INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, matched_by, created_at) VALUES (?, ?, ?, ?, ?, 'sha', 100, 'MANUAL', ?)`);
  const insRetEv = sqlite.prepare(`INSERT INTO retrieval_events (id, project_id, record_id, status, source, not_retrieved_reason, file_id, detail_json, created_at) VALUES (?, ?, ?, ?, 'MANUAL', ?, ?, '{}', ?)`);

  const addAi = (
    prefix: string, runId: string, recId: string, stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
    decision: 'INCLUDE' | 'EXCLUDE' | null, primaryCode: string | null, allCodes: string[],
    needsHuman = false, outcomeStatus: 'ASSESSED' | 'NOT_ASSESSED' = 'ASSESSED'
  ) => {
    const jid = `job-${prefix}-${recId}`;
    const cid = `call-${prefix}-${recId}`;
    insJob.run(jid, projectId, runId, recId, now, now);
    insCall.run(cid, projectId, runId, jid, recId, now);
    insStageRes.run(`sr-${prefix}-${recId}`, projectId, runId, cid, recId, stage, decision, primaryCode, JSON.stringify(allCodes), null, null, needsHuman ? 1 : 0, outcomeStatus, now);
  };

  for (let i = 1; i <= 4; i++) addAi('s1', 'run-s1', `db-${i}`, 'STAGE_1', 'INCLUDE', 'NONE', []);
  addAi('s1', 'run-s1', 'db-5', 'STAGE_1', 'EXCLUDE', 'EC-3', ['EC-3']);
  insHuman.run('hd-s1-db-5', projectId, 'db-5', 'STAGE_1', 'INCLUDE', 'NONE', '[]', null, null, pvId, now);
  insHuman.run('hd-s1-db-6', projectId, 'db-6', 'STAGE_1', 'INCLUDE', 'NONE', '[]', null, null, pvId, now);
  addAi('s1', 'run-s1', 'db-7', 'STAGE_1', 'EXCLUDE', 'EC-1', ['EC-1']);
  addAi('s1', 'run-s1', 'db-8', 'STAGE_1', 'EXCLUDE', 'EC-2', ['EC-2']);
  addAi('s1', 'run-s1', 'db-9', 'STAGE_1', 'EXCLUDE', 'EC-3', ['EC-3']);

  for (let i = 1; i <= 5; i++) insFile.run(`f-db-${i}`, projectId, `db-${i}`, `pdfs/db-${i}.pdf`, `db-${i}.pdf`, now);
  insRetEv.run('ret-db-6', projectId, 'db-6', 'NOT_RETRIEVED', 'NO_ACCESS', null, now);

  addAi('s2', 'run-s2', 'db-1', 'STAGE_2', 'INCLUDE', 'NONE', [], true);
  insHuman.run('hd-s2-db-1', projectId, 'db-1', 'STAGE_2', 'INCLUDE', 'NONE', '[]', null, null, pvId, now);
  addAi('s2', 'run-s2', 'db-2', 'STAGE_2', null, null, [], true, 'NOT_ASSESSED');
  insHuman.run('hd-s2-db-2', projectId, 'db-2', 'STAGE_2', 'INCLUDE', 'NONE', '[]', null, null, pvId, now);
  addAi('s2', 'run-s2', 'db-3', 'STAGE_2', 'EXCLUDE', 'EC-6', ['EC-6', 'EC-7'], false);
  addAi('s2', 'run-s2', 'db-4', 'STAGE_2', 'INCLUDE', 'NONE', [], true);
  insHuman.run('hd-s2-db-4', projectId, 'db-4', 'STAGE_2', 'EXCLUDE', 'EC-8', '["EC-8"]', null, null, pvId, now);
  addAi('s2', 'run-s2', 'db-5', 'STAGE_2', 'EXCLUDE', 'EC-4', ['EC-4'], true);
  insHuman.run('hd-s2-db-5', projectId, 'db-5', 'STAGE_2', 'EXCLUDE', 'EC-4', '["EC-4"]', null, null, pvId, now);

  for (const id of ['om-1', 'om-2', 'om-3', 'om-4', 'om-5', 'om-6', 'MSZBEKKY', 'GNJBP4CP']) {
    addAi('s1', 'run-s1', id, 'STAGE_1', 'INCLUDE', 'NONE', []);
  }
  addAi('s1', 'run-s1', 'om-7', 'STAGE_1', 'EXCLUDE', 'EC-1', ['EC-1']);
  addAi('s1', 'run-s1', 'om-8', 'STAGE_1', 'EXCLUDE', 'EC-2', ['EC-2']);
  addAi('s1', 'run-s1', 'om-9', 'STAGE_1', 'EXCLUDE', 'EC-2', ['EC-2']);
  addAi('s1', 'run-s1', 'om-10', 'STAGE_1', 'EXCLUDE', 'EC-3', ['EC-3']);
  addAi('s1', 'run-s1', 'om-11', 'STAGE_1', 'EXCLUDE', 'EC-3', ['EC-3']);
  addAi('s1', 'run-s1', 'om-12', 'STAGE_1', 'EXCLUDE', 'EC-3', ['EC-3'], true);

  for (const id of ['om-1', 'om-2', 'om-3', 'om-4', 'om-5', 'MSZBEKKY', 'GNJBP4CP']) {
    insFile.run(`f-${id}`, projectId, id, `pdfs/${id}.pdf`, `${id}.pdf`, now);
  }
  insRetEv.run('ret-om-6', projectId, 'om-6', 'NOT_RETRIEVED', 'UNLOCATABLE', null, now);

  for (const id of ['om-1', 'MSZBEKKY', 'GNJBP4CP']) {
    addAi('s2', 'run-s2', id, 'STAGE_2', 'INCLUDE', 'NONE', [], true);
    insHuman.run(`hd-s2-${id}`, projectId, id, 'STAGE_2', 'INCLUDE', 'NONE', '[]', null, null, pvId, now);
  }
  addAi('s2', 'run-s2', 'om-2', 'STAGE_2', 'EXCLUDE', 'EC-6', ['EC-6', 'EC-7'], false);
  addAi('s2', 'run-s2', 'om-3', 'STAGE_2', 'EXCLUDE', 'EC-6', ['EC-6', 'EC-8'], false);
  addAi('s2', 'run-s2', 'om-4', 'STAGE_2', 'INCLUDE', 'NONE', [], true);
  insHuman.run('hd-s2-om-4', projectId, 'om-4', 'STAGE_2', 'EXCLUDE', 'EC-9', '["EC-9"]', null, null, pvId, now);
  insHuman.run('hd-s2-om-5', projectId, 'om-5', 'STAGE_2', 'EXCLUDE', 'EC-5', '["EC-5"]', null, null, pvId, now);

  const linkRes = linkCompanionStudyRecord(container, projectId, {
    recordId: 'GNJBP4CP',
    primaryStudyRecordId: 'MSZBEKKY',
    note: 'Conference and journal companion reports',
  });
  if (!linkRes.ok) throw new Error(linkRes.error);

  insHuman.run('hd-s3-db-1', projectId, 'db-1', 'STAGE_3', 'INCLUDE', 'NONE', '[]', 7.0, 'HIGH', pvId, now);
  insHuman.run('hd-s3-db-2', projectId, 'db-2', 'STAGE_3', 'INCLUDE', 'NONE', '[]', 5.0, 'MODERATE', pvId, now);
  insHuman.run('hd-s3-om-1', projectId, 'om-1', 'STAGE_3', 'INCLUDE', 'NONE', '[]', 6.5, 'HIGH', pvId, now);
  insHuman.run('hd-s3-msz', projectId, 'MSZBEKKY', 'STAGE_3', 'INCLUDE', 'NONE', '[]', 3.0, 'LOW', pvId, now);

  const insCoding = sqlite.prepare(
    `INSERT INTO coding_records (id, project_id, record_id, protocol_version_id, coder_type, coder_id, codebook_version, codebook_sha256, prompt_template_id, prompt_hash, payload_json, validation_json, derived_json, status, created_at)
     VALUES (?, ?, ?, ?, 'AI', 'gemini', '2.3.0', 'sha', 'stage4', 'ph', '{}', '{}', ?, 'VALID', ?)`
  );
  insCoding.run('cod-db-1', projectId, 'db-1', pvId, JSON.stringify({ status_LATENCY: 'R', status_MEMORY: 'R', status_ENERGY: 'M', status_THERMAL: 'N', status_NETWORK: 'R', status_COMPUTE_UTIL: 'N' }), now);
  insCoding.run('cod-db-2', projectId, 'db-2', pvId, JSON.stringify({ status_LATENCY: 'M', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'R', status_NETWORK: 'N', status_COMPUTE_UTIL: 'R' }), now);
  insCoding.run('cod-om-1', projectId, 'om-1', pvId, JSON.stringify({ status_LATENCY: 'R', status_MEMORY: 'M', status_ENERGY: 'R', status_THERMAL: 'N', status_NETWORK: 'M', status_COMPUTE_UTIL: 'N' }), now);
  insCoding.run('cod-msz', projectId, 'MSZBEKKY', pvId, JSON.stringify({ status_LATENCY: 'N', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N', status_NETWORK: 'N', status_COMPUTE_UTIL: 'N' }), now);
}
