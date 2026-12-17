import { linkCompanionStudyRecord } from '../../use-cases/study-grouping-use-cases';
import { seedProtocolFromDocs } from '../../use-cases/protocol-use-cases';

type SqliteRun = {
  prepare: (sql: string) => { run: (...args: ReadonlyArray<string | number | null>) => unknown };
  exec: (sql: string) => void;
};

type ScaleSeedContainer = Parameters<typeof seedProtocolFromDocs>[0] &
  Parameters<typeof linkCompanionStudyRecord>[0] & {
    readonly projects: {
      insert: (p: { id: string; name: string; description: string; createdAt: string; updatedAt: string }) => void;
    };
    readonly dbHandle: { readonly sqlite: unknown };
  };

export function seedScale10kProject(
  container: ScaleSeedContainer,
  projectId: string
): { readonly pvId: string } {
  const now = '2026-11-30T10:00:00.000Z';
  const sqlite = container.dbHandle.sqlite as SqliteRun;

  container.projects.insert({
    id: projectId,
    name: 'M5.51c Scale 10k Project',
    description: '10k-record / 44k-quote benchmark fixture',
    createdAt: '2026-10-13T10:00:00.000Z',
    updatedAt: now,
  });

  const p1 = seedProtocolFromDocs(container, projectId);
  if (!p1.ok) throw new Error(p1.error);
  const pvId = p1.value.id;
  sqlite.prepare(`UPDATE protocol_versions SET status = 'FROZEN', frozen_at = ? WHERE id = ?`).run(now, pvId);

  sqlite.exec('BEGIN');
  try {
    sqlite.prepare(
      `INSERT INTO searches (id, project_id, source_db, search_arm, prisma_column, platform_interface, search_date, hits_reported, created_at)
       VALUES ('s-sc', ?, 'Scopus', 'S1', 'DATABASES', 'API', '2026-10-13', 9000, ?),
              ('s-ie', ?, 'IEEE', 'S1', 'DATABASES', 'API', '2026-10-14', 2000, ?),
              ('s-gs', ?, 'Google Scholar', 'GS1', 'OTHER_METHODS', 'Web', '2026-11-07', 800, ?),
              ('s-cc', ?, 'Citation chasing', 'BACKWARD_CITATION', 'OTHER_METHODS', 'Manual', '2026-11-27', 1200, ?)`
    ).run(projectId, now, projectId, now, projectId, now, projectId, now);

    sqlite.prepare(
      `INSERT INTO import_batches (id, project_id, search_id, format, file_name, file_sha256, rows_in_file, rows_invalid, rows_dup_within_file, rows_dup_existing, rows_inserted, automation_removed_count, automation_removed_reason, other_removed_count, other_removed_reason, created_at)
       VALUES ('b-sc', ?, 's-sc', 'CSV', 'scopus.csv', 'sh1', 8400, 0, 2000, 0, 6400, 0, '', 0, '', ?),
              ('b-ie', ?, 's-ie', 'CSV', 'ieee.csv', 'sh2', 2000, 0, 0, 500, 1500, 0, '', 0, '', ?),
              ('b-gs', ?, 's-gs', 'CSV', 'gs.csv', 'sh3', 800, 0, 0, 200, 600, 0, '', 0, '', ?),
              ('b-cc', ?, 's-cc', 'CSV', 'cc.csv', 'sh4', 1800, 0, 300, 0, 1500, 0, '', 0, '', ?)`
    ).run(projectId, now, projectId, now, projectId, now, projectId, now);

    const insSr = sqlite.prepare(`INSERT INTO source_rows (id, project_id, batch_id, row_index, raw_title, raw_row_json, created_at) VALUES (?, ?, ?, ?, ?, '{}', ?)`);
    const insRec = sqlite.prepare(`INSERT INTO records (id, project_id, canonical_into_id, title, title_norm, year, doi, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 2025, ?, ?, ?)`);
    const insSrc = sqlite.prepare(`INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);

    // 10,000 canonical records: 8,400 DATABASES + 1,600 OTHER_METHODS
    for (let i = 1; i <= 10000; i++) {
      const id = `rec-${i}`;
      const batch = i <= 8400 ? 'b-sc' : 'b-cc';
      insSr.run(`sr-${i}`, projectId, batch, i, `Study ${i}`, now);
      insRec.run(id, projectId, null, `Edge Digital Twin Study ${i}`, `edge digital twin study ${i}`, `10.1000/scale.${i}`, now, now);
      insSrc.run(`rs-${i}`, projectId, batch, `sr-${i}`, id, 'PRIMARY', null, now);
    }

    // 3,000 duplicate sources (DUP_WITHIN_FILE + DUP_EXISTING) + 125 post-import manual merges
    for (let d = 1; d <= 3000; d++) {
      const target = `rec-${(d % 8400) + 1}`;
      const status = d <= 2300 ? 'DUP_WITHIN_FILE' : 'DUP_EXISTING';
      insSr.run(`sr-dup-${d}`, projectId, 'b-ie', d, `Dup ${d}`, now);
      insSrc.run(`rs-dup-${d}`, projectId, 'b-ie', `sr-dup-${d}`, target, status, 'DOI', now);
    }
    for (let m = 1; m <= 125; m++) {
      const mid = `rec-merge-${m}`;
      insSr.run(`sr-m-${m}`, projectId, 'b-gs', m, `Merge ${m}`, now);
      insRec.run(mid, projectId, `rec-${m}`, `Merged Study ${m}`, `merged study ${m}`, null, now, now);
      insSrc.run(`rs-m-${m}`, projectId, 'b-gs', `sr-m-${m}`, mid, 'PRIMARY', null, now);
    }

    // Runs: active S1/S2 + 1 REPEAT_SAMPLE + 1 other protocol
    sqlite.prepare(
      `INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, status, total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, created_at)
       VALUES ('run-s1', ?, ?, 'STAGE_1', 'PRODUCTION', 'MOCK', 'mock', 'LOW', 1, 0, 10, 'COMPLETED', 9200, 9200, 0, 'p', 's', ?),
              ('run-s2', ?, ?, 'STAGE_2', 'PRODUCTION', 'MOCK', 'mock', 'LOW', 1, 0, 10, 'COMPLETED', 3000, 3000, 0, 'p', 's', ?),
              ('run-rep', ?, ?, 'STAGE_1', 'REPEAT_SAMPLE', 'MOCK', 'mock', 'LOW', 1, 0, 10, 'COMPLETED', 100, 100, 0, 'p', 's', ?)`
    ).run(projectId, pvId, now, projectId, pvId, now, projectId, pvId, now);

    const insJob = sqlite.prepare(`INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'SUCCEEDED', ?, ?)`);
    const insCall = sqlite.prepare(`INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, request_hash, raw_response_text, input_tokens, output_tokens, cost_usd, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, 1, 'MOCK', 'mock', 'LOW', 'rh', '{}', 10, 10, 0, 10, ?)`);
    const insSRes = sqlite.prepare(`INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, qa_total, qa_band, needs_human, quote_checks_json, outcome_status, created_at) VALUES (?, ?, ?, ?, ?, ?, '{}', '{}', ?, ?, ?, NULL, NULL, 0, ?, 'ASSESSED', ?)`);
    const insHum = sqlite.prepare(`INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, primary_code, all_codes_json, qa_total, qa_band, rationale, protocol_version_id, created_at) VALUES (?, ?, ?, ?, 'STANDARD', ?, ?, ?, ?, ?, 'ok', ?, ?)`);
    const insFile = sqlite.prepare(`INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, matched_by, created_at) VALUES (?, ?, ?, ?, ?, 'sha', 100, 'MANUAL', ?)`);

    const s1Qc = JSON.stringify([
      { criterionCode: 'EC-1', quote: 'Empirically evaluated physical testbed.', page: 1 },
      { criterionCode: 'EC-2', quote: 'Real-time synchronization loop.', page: 1 },
      { criterionCode: 'EC-3', quote: 'Agricultural greenhouse monitoring.', page: 1 },
      { criterionCode: 'EC-4', quote: 'Published in peer-reviewed venue.', page: 1 },
    ]);
    const s2Qc = JSON.stringify([
      { criterionCode: 'EC-6', quote: 'Measured latency 12 ms on edge node.', page: 4 },
      { criterionCode: 'EC-7', quote: 'Deployed on Jetson Xavier NX.', page: 5 },
      { criterionCode: 'EC-8', quote: 'Bidirectional MQTT telemetry.', page: 6 },
    ]);

    // 9,200 Stage 1 results (~36,800 quotes): rec-1..3000 INCLUDE, rec-3001..9200 EXCLUDE
    for (let i = 1; i <= 9200; i++) {
      const dec = i <= 3000 ? 'INCLUDE' : 'EXCLUDE';
      const code = dec === 'INCLUDE' ? 'NONE' : 'EC-1';
      const codes = dec === 'INCLUDE' ? '[]' : '["EC-1"]';
      insJob.run(`j1-${i}`, projectId, 'run-s1', `rec-${i}`, now, now);
      insCall.run(`c1-${i}`, projectId, 'run-s1', `j1-${i}`, `rec-${i}`, now);
      insSRes.run(`sr1-${i}`, projectId, 'run-s1', `c1-${i}`, `rec-${i}`, 'STAGE_1', dec, code, codes, s1Qc, now);
    }

    // 100 repeat sample rows (must be excluded from evidence_quotes)
    for (let i = 1; i <= 100; i++) {
      insJob.run(`jr-${i}`, projectId, 'run-rep', `rec-${i}`, now, now);
      insCall.run(`cr-${i}`, projectId, 'run-rep', `jr-${i}`, `rec-${i}`, now);
      insSRes.run(`srr-${i}`, projectId, 'run-rep', `cr-${i}`, `rec-${i}`, 'STAGE_1', 'INCLUDE', 'NONE', '[]', s1Qc, now);
    }

    // 3,000 retrieval files + Stage 2 results (~9,000 quotes): rec-1..58 INCLUDE, rec-59..3000 EXCLUDE
    for (let i = 1; i <= 3000; i++) {
      insFile.run(`f-${i}`, projectId, `rec-${i}`, `pdfs/rec-${i}.pdf`, `rec-${i}.pdf`, now);
      const dec = i <= 58 ? 'INCLUDE' : 'EXCLUDE';
      const code = dec === 'INCLUDE' ? 'NONE' : 'EC-6';
      const codes = dec === 'INCLUDE' ? '[]' : '["EC-6"]';
      insJob.run(`j2-${i}`, projectId, 'run-s2', `rec-${i}`, now, now);
      insCall.run(`c2-${i}`, projectId, 'run-s2', `j2-${i}`, `rec-${i}`, now);
      insSRes.run(`sr2-${i}`, projectId, 'run-s2', `c2-${i}`, `rec-${i}`, 'STAGE_2', dec, code, codes, s2Qc, now);
      if (i <= 58) {
        insHum.run(`hd2-${i}`, projectId, `rec-${i}`, 'STAGE_2', 'INCLUDE', 'NONE', '[]', null, null, pvId, now);
      }
    }

    // Companion rec-58 -> rec-57
    const linkRes = linkCompanionStudyRecord(container, projectId, {
      recordId: 'rec-58',
      primaryStudyRecordId: 'rec-57',
      note: 'Companion report',
    });
    if (!linkRes.ok) throw new Error(linkRes.error);

    // 57 Stage 3 QA + Stage 4 coding records
    const insCod = sqlite.prepare(`INSERT INTO coding_records (id, project_id, record_id, protocol_version_id, coder_type, coder_id, codebook_version, codebook_sha256, prompt_template_id, prompt_hash, payload_json, validation_json, derived_json, status, created_at) VALUES (?, ?, ?, ?, 'AI', 'gemini', '2.3.0', 'sha', 'stage4', 'ph', ?, '{}', ?, 'VALID', ?)`);
    const codPayload = JSON.stringify({ fields: {}, evidence: [{ id: 'ev1', quote: 'Stage 4 latency quote.', location: 'p.4' }] });
    const codDerived = JSON.stringify({ status_LATENCY: 'R', status_MEMORY: 'M', status_ENERGY: 'N', status_THERMAL: 'N', status_NETWORK: 'R', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N', lowest_twin_tier: 'FIELD_NODE', lowest_edge_tier: 'FIELD_NODE', agri_label: 'FIELD', full_footprint: false, hil_flag: false, hil_any: false });
    for (let i = 1; i <= 57; i++) {
      insHum.run(`hd3-${i}`, projectId, `rec-${i}`, 'STAGE_3', 'INCLUDE', 'NONE', '[]', 7.0, 'HIGH', pvId, now);
      insCod.run(`cod-${i}`, projectId, `rec-${i}`, pvId, codPayload, codDerived, now);
    }

    sqlite.exec('COMMIT');
  } catch (e) {
    sqlite.exec('ROLLBACK');
    throw e;
  }

  return { pvId };
}
