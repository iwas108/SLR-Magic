import Database from 'better-sqlite3';

export interface SeedM527Result {
  readonly projectId: string;
  readonly stage1RunId: string;
  readonly stage4RunId: string;
  readonly largeCallId: string;
  readonly rec1Id: string;
  readonly rec2Id: string;
  readonly rec3Id: string;
}

export function seedM527Data(dbPath: string, projectName: string): SeedM527Result {
  const db = new Database(dbPath);
  try {
    const project = db
      .prepare('SELECT id FROM projects WHERE name = ?')
      .get(projectName) as { id: string } | undefined;
    if (!project) throw new Error(`Project ${projectName} not found`);
    const projectId = project.id;

    const protocol = db
      .prepare('SELECT id FROM protocol_versions WHERE project_id = ? ORDER BY version_number DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (!protocol) throw new Error(`Protocol not found for project ${projectId}`);
    const protocolVersionId = protocol.id;

    const records = db
      .prepare('SELECT id, title FROM records WHERE project_id = ? ORDER BY created_at ASC LIMIT 3')
      .all(projectId) as Array<{ id: string; title: string }>;
    if (records.length < 3) throw new Error('Expected at least 3 records for M5.27 seed');

    const rec1Id = records[0]!.id;
    const rec2Id = records[1]!.id;
    const rec3Id = records[2]!.id;

    const stage1RunId = 'run-m527-stage1';
    const stage4RunId = 'run-m527-stage4';
    const largeCallId = 'call-m527-s1-att2';
    const now = '2026-11-12T14:00:00.000Z';

    const traceEntries = Array.from({ length: 230 }, (_, idx) => ({
      step: idx + 1,
      component: `state_estimator_block_${idx + 1}`,
      summary:
        'Detailed technical evaluation of closed-loop edge digital twin state estimation latency, jitter bounds, and memory footprint on microcontroller hardware.',
    }));
    const largeStage1Payload = {
      criteria: {
        EC1: {
          status: 'NOT_VIOLATED',
          reasoning: 'Primary empirical evaluation of an STM32H7 edge digital twin with real-time state synchronization.',
          quote: 'First paper abstract on edge digital twin synchronization.',
        },
        EC2: {
          status: 'NOT_VIOLATED',
          reasoning: 'Physical industrial drive testbed is evaluated with real sensor telemetry.',
          quote: '',
        },
        EC3: {
          status: 'NOT_VIOLATED',
          reasoning: 'Bidirectional state coupling between physical controller and digital twin.',
          quote: '',
        },
      },
      twin_label: 'DT_SELF',
      abstract_missing: false,
      confidence: 'HIGH',
      extended_trace: traceEntries,
      z_final_key_marker: 'FINAL_VERIFICATION_MARKER_50KB',
    };
    const rawLargeJson = JSON.stringify(largeStage1Payload, null, 2);
    if (rawLargeJson.length <= 52_000) {
      throw new Error(`Expected >52KB JSON payload, got ${rawLargeJson.length}`);
    }

    const stage1ExcludePayload = {
      criteria: {
        EC1: {
          status: 'VIOLATED',
          reasoning: 'Secondary literature survey without a primary physical twin implementation.',
          quote: 'Unverified survey summary quote not in abstract.',
        },
        EC2: {
          status: 'VIOLATED',
          reasoning: 'No physical asset present.',
          quote: '',
        },
      },
      twin_label: 'NOT_DT',
      abstract_missing: false,
      confidence: 'LOW',
    };

    const stage4ValidPayload = {
      evidence: [
        {
          id: 'E1',
          quote: 'First paper abstract on edge digital twin synchronization.',
          page: 1,
          section: 'Architecture',
        },
      ],
      fields: {
        twin_label: {
          codes: ['DT_SELF'],
          confidence: 'HIGH',
          needs_review: false,
          evidence_ids: ['E1'],
        },
        physical_domain: {
          codes: ['MANUFACTURING'],
          confidence: 'HIGH',
          needs_review: false,
          evidence_ids: ['E1'],
        },
      },
    };

    db.transaction(() => {
      // 1. Stage 1 Run
      db.prepare(`
        INSERT INTO runs (
          id, project_id, protocol_version_id, stage, run_kind, status, provider,
          model_id, thinking_level, service_tier, temperature, max_output_tokens, stream,
          concurrency, min_delay_ms, budget_cap_usd, spent_usd,
          total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256,
          started_at, finished_at, created_at
        ) VALUES (
          ?, ?, ?, 'STAGE_1', 'PILOT', 'COMPLETED', 'GEMINI',
          'gemini-4-argon', 'MEDIUM', 'flex', 1.0, 16384, 0,
          5, 0, 10.0, 0.0625,
          2, 2, 0, 'prompt_sha256_s1_m527', 'schema_sha256_s1_m527',
          '2026-11-12T13:58:00.000Z', '2026-11-12T14:00:00.000Z', '2026-11-12T13:58:00.000Z'
        )
      `).run(stage1RunId, projectId, protocolVersionId);

      // Jobs for Stage 1 Run (including a 3rd QUEUED job without an llm_call to test "No call recorded")
      db.prepare(`
        INSERT INTO jobs (id, project_id, run_id, record_id, status, attempts, last_error, created_at, updated_at)
        VALUES
          ('job-m527-s1-1', ?, ?, ?, 'SUCCEEDED', 2, NULL, ?, '2026-11-12T14:00:02.000Z'),
          ('job-m527-s1-2', ?, ?, ?, 'SUCCEEDED', 1, NULL, ?, '2026-11-12T14:00:01.000Z'),
          ('job-m527-s1-nocall', ?, ?, ?, 'QUEUED', 0, NULL, ?, '2026-11-12T14:00:00.000Z')
      `).run(
        projectId, stage1RunId, rec1Id, now,
        projectId, stage1RunId, rec2Id, now,
        projectId, stage1RunId, rec3Id, now
      );

      // Attempt 1 (error 503) for rec1
      db.prepare(`
        INSERT INTO llm_calls (
          id, project_id, run_id, job_id, record_id, attempt_number,
          provider, model_id, thinking_level, status, error_code, error_message,
          service_tier, temperature, max_output_tokens, input_method, pdf_sha256,
          request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cached_tokens,
          cost_usd, duration_ms, streamed, segments, sdk_version, created_at
        ) VALUES (
          'call-m527-s1-att1', ?, ?, 'job-m527-s1-1', ?, 1,
          'GEMINI', 'gemini-4-argon', 'MEDIUM', 'error', '503', 'Service temporarily unavailable',
          'flex', 1.0, 16384, 'text_only', NULL,
          'req_sha256_m527_att1', '', 0, 0, 0, 0,
          0, 420, 0, 1, '2.30.0', '2026-11-12T13:59:10.000Z'
        )
      `).run(projectId, stage1RunId, rec1Id);

      // Attempt 2 (completed >50 KB JSON) for rec1
      db.prepare(`
        INSERT INTO llm_calls (
          id, project_id, run_id, job_id, record_id, attempt_number,
          provider, model_id, thinking_level, status, error_code, error_message,
          service_tier, temperature, max_output_tokens, input_method, pdf_sha256,
          request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cached_tokens,
          cost_usd, duration_ms, streamed, segments, sdk_version, created_at
        ) VALUES (
          ?, ?, ?, 'job-m527-s1-1', ?, 2,
          'GEMINI', 'gemini-4-argon', 'MEDIUM', 'completed', NULL, NULL,
          'flex', 1.0, 16384, 'text_only', 'pdf_sha256_m527_doc1',
          'req_sha256_m527_att2_verified', ?, 1250, 14800, 3200, 400,
          0.0485, 2850, 0, 1, '2.30.0', '2026-11-12T13:59:55.000Z'
        )
      `).run(largeCallId, projectId, stage1RunId, rec1Id, rawLargeJson);

      // Call for rec2
      db.prepare(`
        INSERT INTO llm_calls (
          id, project_id, run_id, job_id, record_id, attempt_number,
          provider, model_id, thinking_level, status, error_code, error_message,
          service_tier, temperature, max_output_tokens, input_method, pdf_sha256,
          request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cached_tokens,
          cost_usd, duration_ms, streamed, segments, sdk_version, created_at
        ) VALUES (
          'call-m527-s1-rec2', ?, ?, 'job-m527-s1-2', ?, 1,
          'GEMINI', 'gemini-4-argon', 'MEDIUM', 'completed', NULL, NULL,
          'flex', 1.0, 16384, 'text_only', NULL,
          'req_sha256_m527_rec2', ?, 1100, 950, 600, 0,
          0.0140, 5120, 0, 1, '2.30.0', '2026-11-12T13:59:30.000Z'
        )
      `).run(projectId, stage1RunId, rec2Id, JSON.stringify(stage1ExcludePayload, null, 2));

      // Stage results for Stage 1 Run
      const quotesRec1 = JSON.stringify([
        {
          criterionCode: 'EC1',
          quote: 'First paper abstract on edge digital twin synchronization.',
          matchType: 'EXACT',
          quoteVerified: true,
          similarityScore: 1,
        },
      ]);
      db.prepare(`
        INSERT INTO stage_results (
          id, project_id, run_id, llm_call_id, record_id, stage,
          payload_json, derived_json, decision, primary_code, all_codes_json,
          qa_total, qa_band, needs_human, needs_human_reasons_json, quote_checks_json, created_at
        ) VALUES (
          'sr-m527-s1-1', ?, ?, ?, ?, 'STAGE_1',
          ?, '{"decision":"INCLUDE"}', 'INCLUDE', NULL, '[]',
          NULL, NULL, 0, '[]', ?, '2026-11-12T13:59:55.000Z'
        )
      `).run(projectId, stage1RunId, largeCallId, rec1Id, rawLargeJson, quotesRec1);

      const quotesRec2 = JSON.stringify([
        {
          criterionCode: 'EC1',
          quote: 'Unverified survey summary quote not in abstract.',
          matchType: 'NONE',
          quoteVerified: false,
          similarityScore: 0,
        },
      ]);
      db.prepare(`
        INSERT INTO stage_results (
          id, project_id, run_id, llm_call_id, record_id, stage,
          payload_json, derived_json, decision, primary_code, all_codes_json,
          qa_total, qa_band, needs_human, needs_human_reasons_json, quote_checks_json, created_at
        ) VALUES (
          'sr-m527-s1-2', ?, ?, 'call-m527-s1-rec2', ?, 'STAGE_1',
          ?, '{"decision":"EXCLUDE"}', 'EXCLUDE', 'EC-1', '["EC-1","EC-2"]',
          NULL, NULL, 1, '["LOW_CONFIDENCE_EXCLUDE","UNVERIFIED_QUOTE"]', ?, '2026-11-12T13:59:30.000Z'
        )
      `).run(projectId, stage1RunId, rec2Id, JSON.stringify(stage1ExcludePayload), quotesRec2);

      // 2. Stage 4 Run (streaming, 65536 max tokens, 2 segments on valid & cutoff)
      db.prepare(`
        INSERT INTO runs (
          id, project_id, protocol_version_id, stage, run_kind, status, provider,
          model_id, thinking_level, service_tier, temperature, max_output_tokens, stream,
          concurrency, min_delay_ms, budget_cap_usd, spent_usd,
          total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256,
          started_at, finished_at, created_at
        ) VALUES (
          ?, ?, ?, 'STAGE_4', 'PILOT', 'COMPLETED', 'GEMINI',
          'gemini-4-argon', 'HIGH', 'flex', 1.0, 65536, 1,
          2, 0, 25.0, 0.3420,
          3, 2, 1, 'prompt_sha256_s4_m527', 'schema_sha256_s4_m527',
          '2026-11-12T14:01:00.000Z', '2026-11-12T14:05:00.000Z', '2026-11-12T14:01:00.000Z'
        )
      `).run(stage4RunId, projectId, protocolVersionId);

      db.prepare(`
        INSERT INTO jobs (id, project_id, run_id, record_id, status, attempts, last_error, created_at, updated_at)
        VALUES
          ('job-m527-s4-valid', ?, ?, ?, 'SUCCEEDED', 1, NULL, ?, '2026-11-12T14:04:00.000Z'),
          ('job-m527-s4-cutoff', ?, ?, ?, 'SUCCEEDED', 1, NULL, ?, '2026-11-12T14:03:00.000Z'),
          ('job-m527-s4-invalid', ?, ?, ?, 'FAILED', 1, 'Schema validation failed', ?, '2026-11-12T14:02:00.000Z')
      `).run(
        projectId, stage4RunId, rec1Id, now,
        projectId, stage4RunId, rec2Id, now,
        projectId, stage4RunId, rec3Id, now
      );

      db.prepare(`
        INSERT INTO llm_calls (
          id, project_id, run_id, job_id, record_id, attempt_number,
          provider, model_id, thinking_level, status, error_code, error_message,
          service_tier, temperature, max_output_tokens, input_method, pdf_sha256,
          request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cached_tokens,
          cost_usd, duration_ms, warning, streamed, segments, sdk_version, created_at
        ) VALUES
          (
            'call-m527-s4-valid', ?, ?, 'job-m527-s4-valid', ?, 1,
            'GEMINI', 'gemini-4-argon', 'HIGH', 'completed', NULL, NULL,
            'flex', 1.0, 65536, 'files', 'pdf_sha_s4_1',
            'req_sha256_s4_valid', ?, 8400, 42000, 12000, 2000,
            0.1420, 6800, NULL, 1, 2, '2.30.0', '2026-11-12T14:04:00.000Z'
          ),
          (
            'call-m527-s4-cutoff', ?, ?, 'job-m527-s4-cutoff', ?, 1,
            'GEMINI', 'gemini-4-argon', 'HIGH', 'incomplete', NULL, NULL,
            'flex', 1.0, 65536, 'files', 'pdf_sha_s4_2',
            'req_sha256_s4_cutoff', '{"evidence":[{"id":"E1","quote":"Truncated after two segments..."}', 9100, 110000, 21072, 0,
            0.1600, 14200, 'OUTPUT_TOKEN_CUTOFF', 1, 2, '2.30.0', '2026-11-12T14:03:00.000Z'
          ),
          (
            'call-m527-s4-invalid', ?, ?, 'job-m527-s4-invalid', ?, 1,
            'GEMINI', 'gemini-4-argon', 'HIGH', 'completed', NULL, NULL,
            'flex', 1.0, 65536, 'files', 'pdf_sha_s4_3',
            'req_sha256_s4_invalid', '{"malformed_json": ', 5200, 4100, 900, 0,
            0.0400, 2100, NULL, 1, 1, '2.30.0', '2026-11-12T14:02:00.000Z'
          )
      `).run(
        projectId, stage4RunId, rec1Id, JSON.stringify(stage4ValidPayload, null, 2),
        projectId, stage4RunId, rec2Id,
        projectId, stage4RunId, rec3Id
      );

      db.prepare(`
        INSERT INTO stage_results (
          id, project_id, run_id, llm_call_id, record_id, stage,
          payload_json, derived_json, decision, primary_code, all_codes_json,
          qa_total, qa_band, needs_human, needs_human_reasons_json, quote_checks_json, created_at
        ) VALUES
          (
            'sr-m527-s4-valid', ?, ?, 'call-m527-s4-valid', ?, 'STAGE_4',
            ?, '{}', 'INCLUDE', NULL, '[]',
            NULL, NULL, 0, '[]', ?, '2026-11-12T14:04:00.000Z'
          ),
          (
            'sr-m527-s4-cutoff', ?, ?, 'call-m527-s4-cutoff', ?, 'STAGE_4',
            '{"evidence":[],"fields":{}}', '{}', 'INCLUDE', NULL, '[]',
            NULL, NULL, 1, '["OUTPUT_TOKEN_CUTOFF"]', '[]', '2026-11-12T14:03:00.000Z'
          )
      `).run(
        projectId, stage4RunId, rec1Id, JSON.stringify(stage4ValidPayload), quotesRec1,
        projectId, stage4RunId, rec2Id
      );

      db.prepare(`
        INSERT INTO coding_records (
          id, project_id, record_id, protocol_version_id, coder_type, coder_id,
          codebook_version, codebook_sha256, prompt_template_id, prompt_hash,
          llm_audit_log_id, payload_json, validation_json, derived_json, status, superseded_by, created_at
        ) VALUES (
          'cr-m527-s4-valid', ?, ?, ?, 'AI', 'gemini-4-argon',
          '2.2.0', 'cb_sha256', 'stage4_system', 'prompt_sha256_s4_m527',
          'call-m527-s4-valid', ?, '{"status":"VALID","flags":[],"unverifiedQuotes":[]}', '{}', 'VALID', NULL, '2026-11-12T14:04:00.000Z'
        )
      `).run(projectId, rec1Id, protocolVersionId, JSON.stringify(stage4ValidPayload));
    })();

    return {
      projectId,
      stage1RunId,
      stage4RunId,
      largeCallId,
      rec1Id,
      rec2Id,
      rec3Id,
    };
  } finally {
    db.close();
  }
}
