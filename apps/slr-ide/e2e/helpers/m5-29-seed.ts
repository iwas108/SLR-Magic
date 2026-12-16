import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export function resolveE2eDbPath(baseUrl: string | undefined): string {
  const url = baseUrl ?? '';
  if (url.includes(':3102')) return 'data/e2e-test-1.db';
  if (process.env.PLAYWRIGHT_WORKERS !== '1' && url.includes(':3100')) {
    return 'data/e2e-test-0.db';
  }
  return process.env.SLR_DB_PATH || 'data/e2e-test.db';
}

export function resolveE2ePdfRoot(baseUrl: string | undefined): string {
  const url = baseUrl ?? '';
  if (url.includes(':3102')) return 'data/e2e-pdfs-1';
  if (process.env.PLAYWRIGHT_WORKERS !== '1' && url.includes(':3100')) {
    return 'data/e2e-pdfs-0';
  }
  return process.env.SLR_PDF_ROOT || 'data/e2e-pdfs';
}

export function downgradeProtocolsToScheme1(
  dbPath: string,
  protocolIds: readonly string[]
): void {
  const db = new Database(dbPath);
  db.pragma('busy_timeout = 30000');
  try {
    db.transaction(() => {
      for (const id of protocolIds) {
        const row = db
          .prepare('SELECT stage_settings_snapshot_json FROM protocol_versions WHERE id = ?')
          .get(id) as { stage_settings_snapshot_json: string | null } | undefined;
        if (!row) continue;
        const parsed = row.stage_settings_snapshot_json
          ? (JSON.parse(row.stage_settings_snapshot_json) as Record<string, unknown>)
          : {};
        const snapWithoutStage4 = { stage1: parsed.stage1, stages24: parsed.stages24 };
        db.prepare(
          'UPDATE protocol_versions SET stage_settings_snapshot_json = ?, hash_scheme = 1 WHERE id = ?'
        ).run(JSON.stringify(snapWithoutStage4), id);
      }
    })();
  } finally {
    db.close();
  }
}

export function seedM529Stage1And2Eligibility(
  dbPath: string,
  pdfRoot: string,
  projectId: string,
  stage1ProtocolId: string
): readonly string[] {
  const db = new Database(dbPath);
  db.pragma('busy_timeout = 30000');
  try {
    const records = db
      .prepare('SELECT id, title FROM records WHERE project_id = ? AND canonical_into_id IS NULL ORDER BY created_at ASC')
      .all(projectId) as Array<{ id: string; title: string }>;
    if (records.length === 0) throw new Error('Expected records before seeding M5.29 eligibility');

    const now = '2026-10-31T10:00:00.000Z';
    const runId = `run-m529-s1-${Date.now()}`;
    db.transaction(() => {
      db.prepare(`
        INSERT INTO runs (
          id, project_id, protocol_version_id, stage, run_kind, status, provider,
          model_id, thinking_level, service_tier, temperature, max_output_tokens, stream,
          concurrency, min_delay_ms, budget_cap_usd, spent_usd,
          total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256,
          started_at, finished_at, created_at
        ) VALUES (
          ?, ?, ?, 'STAGE_1', 'PRODUCTION', 'COMPLETED', 'MOCK',
          'mock-stage1', 'MEDIUM', 'flex', 1.0, 16384, 0,
          2, 0, 0, 0,
          ?, ?, 0, 'm529-p-sha', 'm529-s-sha',
          ?, ?, ?
        )
      `).run(runId, projectId, stage1ProtocolId, records.length, records.length, now, now, now);

      records.forEach((rec, idx) => {
        const ts = `${Date.now()}-${idx}`;
        const fileId = `file-m529-${ts}`;
        const jobId = `job-m529-${ts}`;
        const callId = `call-m529-${ts}`;

        db.prepare(`
          INSERT INTO jobs (id, project_id, run_id, record_id, status, attempts, last_error, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'SUCCEEDED', 1, NULL, ?, ?)
        `).run(jobId, projectId, runId, rec.id, now, now);

        db.prepare(`
          INSERT INTO llm_calls (
            id, project_id, run_id, job_id, record_id, attempt_number,
            provider, model_id, thinking_level, status, error_code, error_message,
            service_tier, temperature, max_output_tokens, input_method, pdf_sha256,
            request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cached_tokens,
            cost_usd, duration_ms, streamed, segments, sdk_version, created_at
          ) VALUES (
            ?, ?, ?, ?, ?, 1,
            'MOCK', 'mock-stage1', 'MEDIUM', 'completed', NULL, NULL,
            'flex', 1.0, 16384, 'text_only', NULL,
            ?, '{}', 100, 50, 0, 0,
            0, 10, 0, 1, 'mock', ?
          )
        `).run(callId, projectId, runId, jobId, rec.id, `req-${callId}`, now);

        const relPath = `pdfs/${projectId}/${rec.id}.pdf`;
        const diskPath = path.resolve(pdfRoot, relPath);
        fs.mkdirSync(path.dirname(diskPath), { recursive: true });
        fs.writeFileSync(diskPath, '%PDF-1.4\n% M5.29 E2E test PDF\n');

        db.prepare(`
          INSERT INTO files (
            id, project_id, record_id, relative_path, file_name, file_sha256,
            size_bytes, page_count, matched_by, created_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, 12000, 1, 'MANUAL', ?, NULL)
        `).run(fileId, projectId, rec.id, relPath, `${rec.id}.pdf`, `sha-${rec.id}`, now);

        db.prepare(`
          INSERT INTO file_texts (
            id, project_id, file_id, page_number, text_raw, text_norm, extractor_version, created_at
          ) VALUES (?, ?, ?, 1, ?, ?, 1, ?)
        `).run(
          `ft-m529-${ts}`,
          projectId,
          fileId,
          `Edge digital twin evaluation on STM32H7 for ${rec.title}. Latency measured at 120 us with 512 KB RAM.`,
          `edge digital twin evaluation on stm32h7 for ${rec.title.toLowerCase()}. latency measured at 120 us with 512 kb ram.`,
          now
        );

        db.prepare(`
          INSERT INTO retrieval_events (
            id, project_id, record_id, status, source, not_retrieved_reason, file_id, detail_json, created_at
          ) VALUES (?, ?, ?, 'RETRIEVED', 'MANUAL', NULL, ?, '{}', ?)
        `).run(`ev-m529-${ts}`, projectId, rec.id, fileId, now);

        db.prepare(`
          INSERT INTO file_check_decisions (
            id, project_id, file_id, action, note, actor, created_at
          ) VALUES (?, ?, ?, 'CONFIRM', 'Confirmed eligible', 'HUMAN', ?)
        `).run(`fcd-m529-${ts}`, projectId, fileId, now);

        db.prepare(`
          INSERT INTO stage_results (
            id, project_id, run_id, llm_call_id, record_id, stage,
            payload_json, derived_json, decision, primary_code, all_codes_json,
            qa_total, qa_band, needs_human, needs_human_reasons_json, quote_checks_json, created_at
          ) VALUES (?, ?, ?, ?, ?, 'STAGE_1', '{}', '{"decision":"INCLUDE"}', 'INCLUDE', NULL, '[]', NULL, NULL, 0, '[]', '[]', ?)
        `).run(`sr-m529-${ts}`, projectId, runId, callId, rec.id, now);

        db.prepare(`
          INSERT INTO human_decisions (
            id, project_id, record_id, stage, mode, sample_id, decision,
            primary_code, all_codes_json, qa_scores_json, qa_total, qa_band,
            rationale, protocol_version_id, created_at
          ) VALUES (?, ?, ?, 'STAGE_2', 'STANDARD', NULL, 'INCLUDE', NULL, '[]', NULL, NULL, NULL, 'Included full text', ?, ?)
        `).run(`hd-m529-${ts}`, projectId, rec.id, stage1ProtocolId, now);
      });
    })();
    return records.map((r) => r.id);
  } finally {
    db.close();
  }
}
