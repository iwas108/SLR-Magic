import { unzipSync } from 'fflate';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetReplicationBundleZip } from '@/api/reporting-bundle-zip-handler';
import { countCsvDataRows } from '@/domain/reporting/additional-exports';
import type { ReplicationManifest } from '@/domain/reporting/types';
import { MISSING_BENCHMARK_STUDIES } from '@/domain/snowballing/missing-benchmarks';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { ValidationSummaryPanel } from '@/ui/screens/reports/ValidationSummaryPanel';
import { buildReplicationBundleArchive } from '../use-cases/replication-bundle-builder';
import { getReportsSummary } from '../use-cases/reporting-summary-use-case';
import { exportMethodsLog, exportValidationResults } from '../use-cases/reporting-use-cases';
import { computeEuropeAmsterdamEndOfDayUtc } from '../use-cases/validation-stage2-repilot-helper';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

describe('M5.51d Application Integration — Replication Bundle Content Fixes', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-51d';
  let pv1Id = '';
  let pv2Id = '';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    const seeded = seedM551bParityProject(container, projectId);
    pv1Id = seeded.pv1Id;
    pv2Id = seeded.pv2Id;
  });

  afterEach(() => {
    container.close();
  });

  it('fixes benchmark recall (46 studies), Stage 2 pilot (N=82) + re-pilot, multi-tier methods_log, path stripping, manifest counts, and Clopper-Pearson column', async () => {
    const sqlite = container.dbHandle.sqlite;
    const now = '2026-11-15T10:00:00.000Z';

    const existingCallId = (
      sqlite.prepare(`SELECT id FROM llm_calls WHERE project_id = ? LIMIT 1`).get(projectId) as { id: string }
    ).id;
    const existingS1RunId = (
      sqlite.prepare(`SELECT id FROM runs WHERE project_id = ? AND stage = 'STAGE_1' LIMIT 1`).get(projectId) as { id: string }
    ).id;
    const existingS2RunId = (
      sqlite.prepare(`SELECT id FROM runs WHERE project_id = ? AND stage = 'STAGE_2' LIMIT 1`).get(projectId) as { id: string }
    ).id;

    // 1. Seed 40 database benchmarks (all Stage 1 INCLUDE; 29 Stage 2 EXCLUDE) + 2 recovered missing benchmarks
    for (let i = 1; i <= 40; i++) {
      const recId = `bm-db-${i}`;
      sqlite.prepare(`INSERT INTO records (id, project_id, canonical_into_id, title, title_norm, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?, ?)`)
        .run(recId, projectId, `DB Bench ${i}`, `dbbench${i}`, now, now);
      sqlite.prepare(`INSERT INTO record_tags (id, project_id, record_id, tag, created_at) VALUES (?, ?, ?, 'benchmark', ?)`)
        .run(`tag-bm-${i}`, projectId, recId, now);
      sqlite.prepare(`INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, quote_checks_json, outcome_status, created_at) VALUES (?, ?, ?, ?, ?, 'STAGE_1', '{}', '{}', 'INCLUDE', '[]', 'ASSESSED', ?)`)
        .run(`sr-bm1-${i}`, projectId, existingS1RunId, existingCallId, recId, now);
      const s2Dec = i <= 29 ? 'EXCLUDE' : 'INCLUDE';
      sqlite.prepare(`INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, quote_checks_json, outcome_status, created_at) VALUES (?, ?, ?, ?, ?, 'STAGE_2', '{}', '{}', ?, ?, '[]', 'ASSESSED', ?)`)
        .run(`sr-bm2-${i}`, projectId, existingS2RunId, existingCallId, recId, s2Dec, s2Dec === 'EXCLUDE' ? 'EC-6' : null, now);
    }

    for (let j = 0; j < 2; j++) {
      const study = MISSING_BENCHMARK_STUDIES[j]!;
      const recId = `bm-cc-${j + 1}`;
      sqlite.prepare(`INSERT INTO records (id, project_id, canonical_into_id, title, title_norm, doi, doi_norm, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`)
        .run(recId, projectId, study.title, study.titleNorm, study.doi, study.doiNorm, now, now);
      sqlite.prepare(`INSERT INTO record_tags (id, project_id, record_id, tag, created_at) VALUES (?, ?, ?, 'benchmark', ?), (?, ?, ?, 'citation_chasing_benchmark', ?)`)
        .run(`tag-cc-b-${j}`, projectId, recId, now, `tag-cc-c-${j}`, projectId, recId, now);
      sqlite.prepare(`INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, quote_checks_json, outcome_status, created_at) VALUES (?, ?, ?, ?, ?, 'STAGE_1', '{}', '{}', 'INCLUDE', '[]', 'ASSESSED', ?)`)
        .run(`sr-cc1-${j}`, projectId, existingS1RunId, existingCallId, recId, now);
    }

    // 2. Seed Stage 2 Pilot (82-record sample on pv1) + extra non-pilot v1 Stage 2 reference + v1.2.0 re-pilot + later D37 override
    sqlite.prepare(`UPDATE protocol_versions SET version_number = 4 WHERE id = ?`).run(pv2Id);
    sqlite.prepare(
      `INSERT INTO protocol_versions (
         id, project_id, version_number, semver, status, parent_version_id,
         criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json,
         content_sha256, change_note, created_at, frozen_at
       )
       SELECT 'pv-120', project_id, 2, '1.2.0', 'FROZEN', ?,
              criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json,
              'sha-120', 'Stage 2 re-pilot', '2026-11-01T00:00:00Z', '2026-11-01T01:00:00Z'
       FROM protocol_versions WHERE id = ?`
    ).run(pv1Id, pv1Id);
    sqlite.prepare(`INSERT INTO samples (id, project_id, sample_type, stage, seed, target_size, population_size, created_at) VALUES ('samp-s2-pilot', ?, 'STAGE2_PILOT', 'STAGE_2', 'pilot-82', 82, 425, '2026-10-30T00:00:00Z')`)
      .run(projectId);
    sqlite.prepare(`INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, provider, model_id, thinking_level, service_tier, concurrency, min_delay_ms, budget_cap_usd, status, total_jobs, completed_jobs, prompt_sha256, schema_sha256, created_at) VALUES ('run-p1', ?, ?, 'STAGE_2', 'PILOT', 'GEMINI', 'gemini-3-flash', 'HIGH', 'flex', 1, 0, 10, 'COMPLETED', 82, 82, 'p', 's', '2026-10-30T10:00:00Z')`)
      .run(projectId, pv1Id);
    sqlite.prepare(`INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, provider, model_id, thinking_level, service_tier, source_run_id, concurrency, min_delay_ms, budget_cap_usd, status, total_jobs, completed_jobs, prompt_sha256, schema_sha256, created_at) VALUES ('run-p2', ?, 'pv-120', 'STAGE_2', 'PILOT', 'GEMINI', 'gemini-3-flash', 'HIGH', 'standard', 'run-p1', 1, 0, 10, 'COMPLETED', 50, 50, 'p', 's', '2026-11-01T10:00:00Z')`)
      .run(projectId);

    for (let k = 1; k <= 82; k++) {
      const recId = `p82-${k}`;
      sqlite.prepare(`INSERT INTO records (id, project_id, canonical_into_id, title, title_norm, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?, ?)`)
        .run(recId, projectId, `Pilot Paper ${k}`, `pilotpaper${k}`, now, now);
      sqlite.prepare(`INSERT INTO sample_members (id, project_id, sample_id, record_id, sample_order, created_at) VALUES (?, ?, 'samp-s2-pilot', ?, ?, ?)`)
        .run(`sm-p82-${k}`, projectId, recId, k, now);
      sqlite.prepare(`INSERT INTO reference_decisions (id, project_id, record_id, source_label, stage, decision, notes, created_at) VALUES (?, ?, ?, 'v1_ai', 'STAGE_2', 'INCLUDE', 'v1 rationale', ?)`)
        .run(`ref-p82-${k}`, projectId, recId, now);
      sqlite.prepare(`INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, quote_checks_json, outcome_status, created_at) VALUES (?, ?, 'run-p1', ?, ?, 'STAGE_2', '{}', '{}', 'INCLUDE', '[]', 'ASSESSED', '2026-10-30T11:00:00Z')`)
        .run(`sr-p1-${k}`, projectId, existingCallId, recId);
      if (k <= 50) {
        sqlite.prepare(`INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, quote_checks_json, outcome_status, created_at) VALUES (?, ?, 'run-p2', ?, ?, 'STAGE_2', '{}', '{}', 'INCLUDE', '[]', 'ASSESSED', '2026-11-01T11:00:00Z')`)
          .run(`sr-p2-${k}`, projectId, existingCallId, recId);
        sqlite.prepare(`INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, protocol_version_id, created_at) VALUES (?, ?, ?, 'STAGE_2', 'STANDARD', 'INCLUDE', 'Confirmed', 'pv-120', ?)`)
          .run(`hd-p2-${k}`, projectId, recId, k === 1 ? '2026-11-01T12:00:00Z' : '2026-10-31T12:00:00Z');
      }
    }
    // Non-pilot v1 reference decision that must NOT inflate N=82 -> N=83
    sqlite.prepare(`INSERT INTO reference_decisions (id, project_id, record_id, source_label, stage, decision, notes, created_at) VALUES ('ref-non-pilot', ?, 'db-1', 'v1_ai', 'STAGE_2', 'EXCLUDE', 'Non-pilot v1 note', ?)`)
      .run(projectId, now);
    // Later v1.4.1 D37 human override on p82-1 that must NOT break v1.2.0 re-pilot 50/50
    sqlite.prepare(`INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, primary_code, rationale, protocol_version_id, created_at) VALUES ('hd-d37-later', ?, 'p82-1', 'STAGE_2', 'STANDARD', 'EXCLUDE', 'EC-7', 'D37 later override', ?, '2026-11-26T12:00:00Z')`)
      .run(projectId, pv2Id);

    // 3. Seed multi-tier llm_calls on existingS2RunId + TECHNICAL_RESULT_REMEDIATED with backupPath
    sqlite.prepare(`INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at) VALUES ('job-mt-1', ?, ?, 'db-1', 'DONE', ?, ?)`).run(projectId, existingS2RunId, now, now);
    sqlite.prepare(`INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, service_tier, request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cost_usd, duration_ms, created_at) VALUES ('call-mt-flex', ?, ?, 'job-mt-1', 'db-1', 1, 'GEMINI', 'gemini-3-flash', 'HIGH', 'flex', 'h1', '{}', 100, 50, 10, 0.01, 100, '2026-11-10T10:00:00Z'), ('call-mt-std', ?, ?, 'job-mt-1', 'db-1', 2, 'GEMINI', 'gemini-3-flash', 'HIGH', 'standard', 'h2', '{}', 120, 60, 12, 0.02, 100, '2026-11-12T10:00:00Z')`)
      .run(projectId, existingS2RunId, projectId, existingS2RunId);
    sqlite.prepare(`INSERT INTO audit_events (id, project_id, event_type, entity_type, entity_id, payload_json, created_at) VALUES ('ev-rem-1', ?, 'TECHNICAL_RESULT_REMEDIATED', 'stage_result', 'sr-1', ?, ?)`)
      .run(projectId, JSON.stringify({ backupPath: 'C:\\Users\\TestResearcher\\SLR-Magic\\backups\\pre-rem.sqlite', dryRunHash: 'abc' }), now);

    // Verify validation_results.csv
    const valRes = exportValidationResults(container, projectId);
    expect(valRes.ok).toBe(true);
    if (!valRes.ok) return;
    const valCsv = valRes.value.csv;
    expect(valCsv).not.toContain('11/40');
    expect(valCsv).toContain('Databases Stage 1 Recall,Database-indexed benchmarks (40 of 46),40,0,1.0000');
    expect(valCsv).toContain('Citation Chasing Recovery,Non-database benchmarks (6 of 46),6,4,0.3333');
    expect(valCsv).toContain('Total Benchmark Recall (Full Set),Full benchmark set (46),46,4,0.9130');
    expect(valCsv).toContain('Stage 2 Pilot Agreement,v1 Reference Decision Concordance,"Stage 2 Pilot (v1.0.0, 82 records)",82,0,1.0000');
    expect(valCsv).not.toContain('Non-pilot v1 note');
    expect(valCsv).toContain('Stage 2 Re-Pilot Agreement,Model vs Human Concordance (At the time (human decisions up to 2026-11-01)),"Stage 2 Re-Pilot (v1.2.0, 50 adjudicated records) — At the time (human decisions up to 2026-11-01)",50,0,1.0000');
    expect(valCsv).toContain('Stage 2 Re-Pilot Agreement,Model vs Human Concordance (Against final human decisions),"Stage 2 Re-Pilot (v1.2.0, 50 adjudicated records) — Against final human decisions",50,1,0.9800');
    expect(valCsv).toContain('p82-1 (AI INCLUDE vs Human EXCLUDE)');
    expect(valCsv).toContain('Clopper_Pearson_Upper_95');

    // Verify methods_log.json
    const methodsRes = exportMethodsLog(container, projectId);
    expect(methodsRes.ok).toBe(true);
    if (methodsRes.ok) {
      expect(methodsRes.value.json).not.toContain('TestResearcher');
      expect(methodsRes.value.json).toContain('"backupFileName": "pre-rem.sqlite"');
      const mParsed = JSON.parse(methodsRes.value.json) as { stages: Array<{ stage: string; tiersUsed: string[] }> };
      const s2Stage = mParsed.stages.find((s) => s.stage === 'STAGE_2');
      expect(s2Stage?.tiersUsed).toEqual(['Flex', 'Standard']);
    }

    // Verify streamed ZIP manifest counts & units match CSV row counts
    const zipRes = await handleGetReplicationBundleZip(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/zip?protocolVersionId=${pv2Id}`),
      container
    );
    expect(zipRes.status).toBe(200);
    const entries = unzipSync(new Uint8Array(await zipRes.arrayBuffer()));
    const manifest = JSON.parse(new TextDecoder().decode(entries['replication_manifest.json'])) as ReplicationManifest;
    expect(manifest.counts.codingRecordsOfRecord).toBeGreaterThanOrEqual(0);
    expect((manifest.counts as unknown as Record<string, unknown>).snowballLinks).toBeUndefined();
    for (const mf of manifest.files) {
      expect(mf.count).toBeTypeOf('number');
      expect(mf.unit).toBeTruthy();
      if (mf.path.endsWith('.csv')) {
        const csvText = new TextDecoder().decode(entries[mf.path]);
        expect(mf.count, `row count parity for ${mf.path}`).toBe(countCsvDataRows(csvText));
      }
    }

    // Verify security check rejects injected Windows path and OS username
    sqlite.prepare(`UPDATE records SET title = 'Leaked C:\\Users\\TestUser\\secret.pdf' WHERE id = 'db-1'`).run();
    await expect(buildReplicationBundleArchive(container, projectId, pv2Id)).rejects.toThrow(/local Windows path/);
  });

  it('M5.51e: computes Europe/Amsterdam end-of-day cutoff, splits at-the-time vs final repilot, and maintains parity across summary, panel, and CSV', () => {
    // DST-aware Europe/Amsterdam end-of-day check: CET (+01:00) vs CEST (+02:00)
    expect(computeEuropeAmsterdamEndOfDayUtc('2026-11-01')).toBe('2026-11-01T22:59:59.999Z');
    expect(computeEuropeAmsterdamEndOfDayUtc('2026-07-01')).toBe('2026-07-01T21:59:59.999Z');

    const sqlite = container.dbHandle.sqlite;
    const now = '2026-11-15T10:00:00.000Z';
    const existingCallId = (
      sqlite.prepare(`SELECT id FROM llm_calls WHERE project_id = ? LIMIT 1`).get(projectId) as { id: string }
    ).id;
    const existingS1RunId = (
      sqlite.prepare(`SELECT id FROM runs WHERE project_id = ? AND stage = 'STAGE_1' LIMIT 1`).get(projectId) as { id: string }
    ).id;

    // Seed 40 database benchmarks + 1/6 citation chasing recovered
    for (let i = 1; i <= 40; i++) {
      const recId = `bm-db-${i}`;
      sqlite.prepare(`INSERT INTO records (id, project_id, canonical_into_id, title, title_norm, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?, ?)`)
        .run(recId, projectId, `DB Bench ${i}`, `dbbench${i}`, now, now);
      sqlite.prepare(`INSERT INTO record_tags (id, project_id, record_id, tag, created_at) VALUES (?, ?, ?, 'benchmark', ?)`)
        .run(`tag-bm-${i}`, projectId, recId, now);
      sqlite.prepare(`INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, quote_checks_json, outcome_status, created_at) VALUES (?, ?, ?, ?, ?, 'STAGE_1', '{}', '{}', 'INCLUDE', '[]', 'ASSESSED', ?)`)
        .run(`sr-bm1-${i}`, projectId, existingS1RunId, existingCallId, recId, now);
    }
    const study = MISSING_BENCHMARK_STUDIES[0]!;
    sqlite.prepare(`INSERT INTO records (id, project_id, canonical_into_id, title, title_norm, doi, doi_norm, created_at, updated_at) VALUES ('bm-cc-1', ?, NULL, ?, ?, ?, ?, ?, ?)`)
      .run(projectId, study.title, study.titleNorm, study.doi, study.doiNorm, now, now);
    sqlite.prepare(`INSERT INTO record_tags (id, project_id, record_id, tag, created_at) VALUES ('tag-cc-b-0', ?, 'bm-cc-1', 'benchmark', ?), ('tag-cc-c-0', ?, 'bm-cc-1', 'citation_chasing_benchmark', ?)`)
      .run(projectId, now, projectId, now);
    sqlite.prepare(`INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, quote_checks_json, outcome_status, created_at) VALUES ('sr-cc1-0', ?, ?, ?, 'bm-cc-1', 'STAGE_1', '{}', '{}', 'INCLUDE', '[]', 'ASSESSED', ?)`)
      .run(projectId, existingS1RunId, existingCallId, now);

    // Seed v1.2.0 re-pilot with boundary timestamps around 2026-11-01T22:59:59.999Z
    sqlite.prepare(`UPDATE protocol_versions SET version_number = 4 WHERE id = ?`).run(pv2Id);
    sqlite.prepare(`INSERT INTO samples (id, project_id, sample_type, stage, seed, target_size, population_size, created_at) VALUES ('samp-s2-pilot', ?, 'STAGE2_PILOT', 'STAGE_2', 'pilot-bnd', 2, 2, '2026-10-30T00:00:00Z')`)
      .run(projectId);
    sqlite.prepare(
      `INSERT INTO protocol_versions (
         id, project_id, version_number, semver, status, parent_version_id,
         criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json,
         content_sha256, change_note, created_at, frozen_at
       )
       SELECT 'pv-120', project_id, 2, '1.2.0', 'FROZEN', ?,
              criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json,
              'sha-120', 'Stage 2 re-pilot', '2026-11-01T00:00:00Z', '2026-11-01T01:00:00Z'
       FROM protocol_versions WHERE id = ?`
    ).run(pv1Id, pv1Id);
    sqlite.prepare(`INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, provider, model_id, thinking_level, service_tier, concurrency, min_delay_ms, budget_cap_usd, status, total_jobs, completed_jobs, prompt_sha256, schema_sha256, created_at) VALUES ('run-p1', ?, ?, 'STAGE_2', 'PILOT', 'GEMINI', 'gemini-3-flash', 'HIGH', 'flex', 1, 0, 10, 'COMPLETED', 2, 2, 'p', 's', '2026-10-30T10:00:00Z')`)
      .run(projectId, pv1Id);
    sqlite.prepare(`INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, provider, model_id, thinking_level, service_tier, source_run_id, concurrency, min_delay_ms, budget_cap_usd, status, total_jobs, completed_jobs, prompt_sha256, schema_sha256, created_at) VALUES ('run-p2', ?, 'pv-120', 'STAGE_2', 'PILOT', 'GEMINI', 'gemini-3-flash', 'HIGH', 'standard', 'run-p1', 1, 0, 10, 'COMPLETED', 2, 2, 'p', 's', '2026-11-01T10:00:00Z')`)
      .run(projectId);

    for (const [idx, spec] of [
      { id: 'rec-before', createdAt: '2026-11-01T22:30:00.000Z', dec: 'INCLUDE' }, // 23:30 CET on 2026-11-01 (included atTheTime)
      { id: 'rec-after', createdAt: '2026-11-01T23:30:00.000Z', dec: 'EXCLUDE' },  // 00:30 CET on 2026-11-02 (excluded from atTheTime)
    ].entries()) {
      sqlite.prepare(`INSERT INTO records (id, project_id, canonical_into_id, title, title_norm, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?, ?)`)
        .run(spec.id, projectId, `Boundary ${idx}`, `boundary${idx}`, now, now);
      sqlite.prepare(`INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, quote_checks_json, outcome_status, created_at) VALUES (?, ?, 'run-p2', ?, ?, 'STAGE_2', '{}', '{}', 'INCLUDE', '[]', 'ASSESSED', '2026-11-01T11:00:00Z')`)
        .run(`sr-bnd-${idx}`, projectId, existingCallId, spec.id);
      sqlite.prepare(`INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, protocol_version_id, created_at) VALUES (?, ?, ?, 'STAGE_2', 'STANDARD', ?, 'Boundary test', 'pv-120', ?)`)
        .run(`hd-bnd-${idx}`, projectId, spec.id, spec.dec, spec.createdAt);
    }

    const summaryRes = getReportsSummary(container, projectId, pv2Id);
    expect(summaryRes.ok).toBe(true);
    if (!summaryRes.ok) return;

    const bm = summaryRes.value.validationSummary.benchmarkRecall!;
    expect(bm.stage1Included).toBe(41);
    expect(bm.totalBenchmarks).toBe(46);
    expect(bm.databaseTotal).toBe(40);
    expect(bm.databaseRecalled).toBe(40);
    expect(bm.nonDatabaseTarget).toBe(6);
    expect(bm.citationChasingRecovered).toBe(1);

    const rp = summaryRes.value.validationSummary.stage2Agreement.repilot!;
    expect(rp.adjudicationCutoffDateLocal).toBe('2026-11-01');
    expect(rp.atTheTime.n).toBe(1);
    expect(rp.atTheTime.agreementCount).toBe(1);
    expect(rp.againstFinal.n).toBe(2);
    expect(rp.againstFinal.agreementCount).toBe(1);
    expect(rp.againstFinal.disagreementCount).toBe(1);

    const panelHtml = renderToStaticMarkup(
      React.createElement(ValidationSummaryPanel, { summary: summaryRes.value.validationSummary })
    );
    expect(panelHtml).toContain('41/46 (89.1%;');
    expect(panelHtml).toContain('40/40 database + 1/6 citation chasing');
    expect(panelHtml).toContain('Stage 2 re-pilot (v1.2.0, at the time ≤ 2026-11-01)');
    expect(panelHtml).toContain('1/1 (100.0%');
    expect(panelHtml).toContain('Stage 2 re-pilot (v1.2.0, against final)');
    expect(panelHtml).toContain('1/2 (50.0%');

    const valRes = exportValidationResults(container, projectId);
    expect(valRes.ok).toBe(true);
    if (!valRes.ok) return;
    expect(valRes.value.csv).toContain('Total Benchmark Recall (Full Set),Full benchmark set (46),46,5,0.8913');
    expect(valRes.value.csv).toContain('At the time (human decisions up to 2026-11-01)');
    expect(valRes.value.csv).toContain('Against final human decisions');
    expect(valRes.value.csv).toContain('ec-after (AI INCLUDE vs Human EXCLUDE)');
  });
});
