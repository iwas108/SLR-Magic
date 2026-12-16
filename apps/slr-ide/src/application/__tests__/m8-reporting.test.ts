import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import type {
  ExclusionCode,
  QaBand,
  ScreeningDecision,
  StageResult,
} from '@/domain/screening/types';
import type { CodingDerivedVariables } from '@/domain/coding/types';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import {
  exportEvidenceQuotes,
  exportMethodsLog,
  exportScreeningLong,
  getPrismaFlowDiagram,
  getReplicationBundle,
} from '../use-cases/reporting-use-cases';

describe('M8 Reporting, PRISMA 2020 Flow, and Replication Bundle', () => {
  let container: AppContainer;
  const projectId = 'proj-m8-test';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    container.projects.insert({
      id: projectId,
      name: 'M8 Digital Twin Systematic Review',
      description: 'Digital Twin in Agriculture PRISMA 2020 Reporting',
      createdAt: container.clock.nowIso(),
      updatedAt: container.clock.nowIso(),
    });
  });

  afterEach(() => {
    container.close();
  });

  it('computes PRISMA 2020 flow, exports CSVs, methods log, and builds verifiable replication bundle', async () => {
    const now = container.clock.nowIso();
    const searchId = 's1-scopus';
    const batchId = 'b1-scopus';

    // 1. Searches & Batches
    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO searches (id, project_id, source_db, search_arm, prisma_column, platform_interface, search_date, hits_reported, created_at)
         VALUES (?, ?, 'Scopus', 'S1', 'DATABASES', 'Scopus Advanced', '2026-10-01', 50, ?)`
      )
      .run(searchId, projectId, now);

    container.dbHandle.sqlite
      .prepare(
        `INSERT INTO import_batches (id, project_id, search_id, format, file_name, file_sha256, rows_in_file, rows_invalid, rows_dup_within_file, rows_dup_existing, rows_inserted, created_at)
         VALUES (?, ?, ?, 'SCOPUS_CSV', 'scopus_results.csv', 'hash123', 6, 0, 1, 0, 5, ?)`
      )
      .run(batchId, projectId, searchId, now);

    // 2. 5 Canonical Records & Source rows
    for (let i = 1; i <= 5; i++) {
      const recId = `rec-${i}`;
      const rowId = `row-${i}`;
      container.dbHandle.sqlite
        .prepare(`INSERT INTO source_rows (id, project_id, batch_id, row_index, raw_title, raw_row_json, created_at) VALUES (?, ?, ?, ?, ?, '{}', ?)`)
        .run(rowId, projectId, batchId, i, `Digital Twin Study ${i}`, now);
      container.dbHandle.sqlite
        .prepare(`INSERT INTO records (id, project_id, title, title_norm, authors, year, doi, doi_norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(recId, projectId, `Digital Twin Study ${i}`, `digitaltwinstudy${i}`, `Author ${i}`, 2020 + i, `10.1000/dt.${i}`, `10.1000/dt.${i}`, now, now);
      container.dbHandle.sqlite
        .prepare(`INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, created_at) VALUES (?, ?, ?, ?, ?, 'PRIMARY', ?)`)
        .run(`rs-${i}`, projectId, batchId, rowId, recId, now);
    }

    container.dbHandle.sqlite
      .prepare(`INSERT INTO source_rows (id, project_id, batch_id, row_index, raw_title, raw_row_json, created_at) VALUES ('row-dup', ?, ?, 6, 'Digital Twin Study 1 duplicate', '{}', ?)`)
      .run(projectId, batchId, now);
    container.dbHandle.sqlite
      .prepare(`INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, matched_by, created_at) VALUES ('rs-dup-1', ?, ?, 'row-dup', 'rec-1', 'DUP_WITHIN_FILE', 'DOI', ?)`)
      .run(projectId, batchId, now);

    // 3. Protocol, Runs, Jobs, LLM calls
    const seedRes = seedProtocolFromDocs(container, projectId);
    const pvId = seedRes.ok ? seedRes.value.id : 'pv-1';
    const insertRun = (id: string, stage: string, totalJobs: number) => {
      container.dbHandle.sqlite
        .prepare(`INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, spent_usd, status, total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, created_at, started_at, finished_at) VALUES (?, ?, ?, ?, 'AI_SCREENING', 'GEMINI', 'gemini-1.5-flash', 'LOW', 5, 100, 10.0, 0.045, 'COMPLETED', ?, ?, 0, 'sha-prompt', 'sha-schema', ?, ?, ?)`)
        .run(id, projectId, pvId, stage, totalJobs, totalJobs, now, now, now);
    };
    insertRun('run-s1', 'STAGE_1', 5);
    insertRun('run-s2', 'STAGE_2', 2);
    insertRun('run-s3', 'STAGE_3', 1);

    const insertCall = (runId: string, jobId: string, llmId: string, recId: string) => {
      container.dbHandle.sqlite
        .prepare(`INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'COMPLETED', ?, ?)`)
        .run(jobId, projectId, runId, recId, now, now);
      container.dbHandle.sqlite
        .prepare(`INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cost_usd, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, 1, 'GEMINI', 'gemini-1.5-flash', 'LOW', 'req-hash', 'response', 300, 40, 0, 0.009, 450, ?)`)
        .run(llmId, projectId, runId, jobId, recId, now);
    };
    insertCall('run-s1', 'j-s1-1', 'llm-s1-1', 'rec-1');
    insertCall('run-s1', 'j-s1-2', 'llm-s1-2', 'rec-2');
    insertCall('run-s1', 'j-s1-3', 'llm-s1-3', 'rec-3');
    insertCall('run-s1', 'j-s1-4', 'llm-s1-4', 'rec-4');
    insertCall('run-s1', 'j-s1-5', 'llm-s1-5', 'rec-5');
    insertCall('run-s2', 'j-s2-1', 'llm-s2-1', 'rec-1');
    insertCall('run-s2', 'j-s2-2', 'llm-s2-2', 'rec-2');
    insertCall('run-s3', 'j-s3-1', 'llm-s3-1', 'rec-1');

    // 4. Stage Results Helper
    const emptyDerived = {} as unknown as StageResult['derived'];
    const insertRes = (
      id: string,
      runId: string,
      llmId: string,
      recId: string,
      stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
      decision: ScreeningDecision,
      primaryCode: ExclusionCode | null = null,
      qaBand: QaBand | null = null,
      quote: string | null = null
    ) => {
      container.screening.insertStageResult(projectId, {
        id, projectId, runId, llmCallId: llmId, recordId: recId, stage,
        payload: (quote ? { evidence: [{ criterion: primaryCode ?? 'EC-1', quote }] } : { evidence: [] }) as unknown as StageResult['payload'],
        derived: emptyDerived,
        decision, primaryCode, allCodes: primaryCode ? [primaryCode] : [],
        qaTotal: qaBand ? 9.0 : null, qaBand,
        needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: now,
      });
    };

    insertRes('res-s1-1', 'run-s1', 'llm-s1-1', 'rec-1', 'STAGE_1', 'INCLUDE', null, null, 'Evaluated on real farm sensors.');
    insertRes('res-s1-2', 'run-s1', 'llm-s1-2', 'rec-2', 'STAGE_1', 'INCLUDE', null, null, 'Real greenhouse deployment.');
    insertRes('res-s1-3', 'run-s1', 'llm-s1-3', 'rec-3', 'STAGE_1', 'INCLUDE', null, null, 'Field validated tractor IoT.');
    insertRes('res-s1-4', 'run-s1', 'llm-s1-4', 'rec-4', 'STAGE_1', 'EXCLUDE', 'EC-1');
    insertRes('res-s1-5', 'run-s1', 'llm-s1-5', 'rec-5', 'STAGE_1', 'EXCLUDE', 'EC-2');

    // 5. Fulltext retrieval & files
    const insertFile = (id: string, recId: string, revId: string) => {
      container.fulltexts.insertFileWithTextsAndEvent(
        projectId,
        { id, projectId, recordId: recId, relativePath: `files/${recId}.pdf`, fileName: `${recId}.pdf`, fileSha256: `sha-${recId}`, sizeBytes: 1024, pageCount: 10, matchedBy: 'FILENAME_DOI', createdAt: now },
        [],
        { id: revId, projectId, recordId: recId, status: 'RETRIEVED', source: 'FOLDER_MATCH', notRetrievedReason: null, fileId: id, detailJson: '{}', createdAt: now }
      );
    };
    insertFile('file-1', 'rec-1', 'rev-1');
    insertFile('file-2', 'rec-2', 'rev-2');
    container.fulltexts.insertRetrievalEvent(projectId, { id: 'rev-3', projectId, recordId: 'rec-3', status: 'NOT_RETRIEVED', source: 'MANUAL', notRetrievedReason: 'NO_ACCESS', fileId: null, detailJson: '{}', createdAt: now });

    // 6. Stage 2 & 3
    insertRes('res-s2-1', 'run-s2', 'llm-s2-1', 'rec-1', 'STAGE_2', 'INCLUDE', null, null, 'Paper has 10 pages.');
    insertRes('res-s2-2', 'run-s2', 'llm-s2-2', 'rec-2', 'STAGE_2', 'EXCLUDE', 'EC-6');
    insertRes('res-s3-1', 'run-s3', 'llm-s3-1', 'rec-1', 'STAGE_3', 'INCLUDE', null, 'HIGH');

    // 7. Stage 4 Coding
    container.coding.insertCodingRecord(projectId, {
      id: 'code-rec-1', projectId, recordId: 'rec-1', protocolVersionId: null, coderType: 'AI', coderId: 'gemini-1.5-pro', codebookVersion: 'v1.0.0', codebookSha256: 'cbhash', promptTemplateId: 's4-tpl', promptHash: 'prhash', llmAuditLogId: null,
      payload: { evidence: [{ id: 'ev-1', quote: 'System achieves 95ms latency on Raspberry Pi 4.', location: 'Page 5' }], fields: { latency: { codes: ['R'], evidence_ids: ['ev-1'] } } },
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {} as unknown as CodingDerivedVariables,
      status: 'VALID', supersededBy: null, createdAt: now,
    });

    // --- ASSERTIONS ---
    const flowRes = getPrismaFlowDiagram(container, projectId);
    expect(flowRes.ok).toBe(true);
    if (!flowRes.ok) return;

    expect(flowRes.value.metrics.databasesSearchedCount).toBe(1);
    expect(flowRes.value.metrics.databaseHitsReported).toBe(50);
    expect(flowRes.value.metrics.databaseRecordsScreened).toBe(5);
    expect(flowRes.value.metrics.databaseDuplicatesRemoved).toBe(1);
    expect(flowRes.value.metrics.stage1Screened).toBe(5);
    expect(flowRes.value.metrics.stage1Excluded).toBe(2);
    expect(flowRes.value.metrics.fulltextReportsSought).toBe(3);
    expect(flowRes.value.metrics.fulltextReportsNotRetrieved).toBe(1);
    expect(flowRes.value.metrics.fulltextReportsAssessed).toBe(2);
    expect(flowRes.value.metrics.fulltextReportsExcluded).toBe(1);
    expect(flowRes.value.metrics.totalStudiesIncluded).toBe(1);
    expect(flowRes.value.metrics.studiesCodedInStage4).toBe(1);
    expect(flowRes.value.metrics.reconciliation.isConsistent).toBe(true);
    expect(flowRes.value.svg).toContain('Identification of studies via databases and registers');
    expect(flowRes.value.svg).not.toContain('PRISMA 2020 Flow Diagram');

    const sLongRes = exportScreeningLong(container, projectId);
    expect(sLongRes.ok).toBe(true);
    if (!sLongRes.ok) return;
    expect(sLongRes.value.fileName).toBe('m8-digital-twin-systematic-review-screening_long.csv');
    expect(sLongRes.value.csv).toContain('Record_ID,Identification_Arm,Title,Authors,Year,DOI,DOI_Source,Stage1_Decision,Stage1_Reason');
    expect(sLongRes.value.csv).toContain('rec-1,DATABASES,Digital Twin Study 1');

    const quotesRes = exportEvidenceQuotes(container, projectId);
    expect(quotesRes.ok).toBe(true);
    if (!quotesRes.ok) return;
    expect(quotesRes.value.fileName).toBe('m8-digital-twin-systematic-review-evidence_quotes.csv');
    expect(quotesRes.value.csv).toContain('rec-1,STAGE_4,Page 5,CODED,System achieves 95ms latency on Raspberry Pi 4.,');

    const logRes = exportMethodsLog(container, projectId);
    expect(logRes.ok).toBe(true);
    if (!logRes.ok) return;
    expect(logRes.value.fileName).toBe('m8-digital-twin-systematic-review-methods_log.json');
    expect(logRes.value.json).toContain('"runId": "run-s1"');

    const bundleRes = await getReplicationBundle(container, projectId);
    expect(bundleRes.ok).toBe(true);
    if (!bundleRes.ok) return;
    expect(bundleRes.value.manifest.counts.canonicalRecords).toBe(5);
    expect(bundleRes.value.bundleFiles['prisma_2020_flow.pdf']).toBeDefined();
    expect(bundleRes.value.bundleFiles['replication_manifest.json']).toBeDefined();
  });

  it('returns NOT_FOUND for non-existent projects', async () => {
    const res1 = getPrismaFlowDiagram(container, 'missing-proj');
    expect(res1.ok).toBe(false);
    if (!res1.ok) expect(res1.code).toBe('NOT_FOUND');

    const res2 = exportScreeningLong(container, 'missing-proj');
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.code).toBe('NOT_FOUND');

    const res3 = exportEvidenceQuotes(container, 'missing-proj');
    expect(res3.ok).toBe(false);
    if (!res3.ok) expect(res3.code).toBe('NOT_FOUND');

    const res4 = exportMethodsLog(container, 'missing-proj');
    expect(res4.ok).toBe(false);
    if (!res4.ok) expect(res4.code).toBe('NOT_FOUND');

    const res5 = await getReplicationBundle(container, 'missing-proj');
    expect(res5.ok).toBe(false);
    if (!res5.ok) expect(res5.code).toBe('NOT_FOUND');
  });

  it('reports Consistent (not protocol discrepancy) when v1.1.0 is selected alongside an earlier v1.0.0 pilot run', () => {
    const now = container.clock.nowIso();
    container.dbHandle.sqlite
      .prepare(`INSERT INTO searches (id, project_id, source_db, search_arm, prisma_column, platform_interface, search_date, hits_reported, created_at) VALUES ('s1', ?, 'Scopus', 'S1', 'DATABASES', 'Web', '2026-10-01', 1, ?)`)
      .run(projectId, now);
    container.dbHandle.sqlite
      .prepare(`INSERT INTO import_batches (id, project_id, search_id, format, file_name, file_sha256, rows_in_file, rows_invalid, rows_dup_within_file, rows_dup_existing, rows_inserted, created_at) VALUES ('b1', ?, 's1', 'SCOPUS_CSV', 's.csv', 'h', 1, 0, 0, 0, 1, ?)`)
      .run(projectId, now);
    container.dbHandle.sqlite
      .prepare(`INSERT INTO source_rows (id, project_id, batch_id, row_index, raw_title, raw_row_json, created_at) VALUES ('row1', ?, 'b1', 1, 'Study 1', '{}', ?)`)
      .run(projectId, now);
    container.dbHandle.sqlite
      .prepare(`INSERT INTO records (id, project_id, title, title_norm, authors, year, doi, doi_norm, created_at, updated_at) VALUES ('rec-1', ?, 'Study 1', 'study1', 'A', 2025, '10.1/1', '10.1/1', ?, ?)`)
      .run(projectId, now, now);
    container.dbHandle.sqlite
      .prepare(`INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, created_at) VALUES ('rs1', ?, 'b1', 'row1', 'rec-1', 'PRIMARY', ?)`)
      .run(projectId, now);

    // Seed v1.0.0 and freeze it, then insert a v1.1.0 frozen version
    const seedRes = seedProtocolFromDocs(container, projectId);
    expect(seedRes.ok).toBe(true);
    if (!seedRes.ok) return;
    const pv10 = seedRes.value;
    container.dbHandle.sqlite.prepare(`UPDATE protocol_versions SET status = 'FROZEN', frozen_at = ? WHERE id = ?`).run(now, pv10.id);
    container.protocols.insert(projectId, {
      ...pv10,
      id: 'pv-1-1-0',
      versionNumber: 2,
      semver: '1.1.0',
      status: 'FROZEN',
      frozenAt: '2026-10-02T00:00:00Z',
      createdAt: '2026-10-02T00:00:00Z',
    });

    // Pilot run on v1.0.0
    container.dbHandle.sqlite
      .prepare(`INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, spent_usd, status, total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, created_at) VALUES ('run-pilot-10', ?, ?, 'STAGE_1', 'PILOT', 'MOCK', 'mock', 'LOW', 1, 0, 1, 0, 'COMPLETED', 1, 1, 0, 'p', 's', ?)`)
      .run(projectId, pv10.id, now);

    // Production run on v1.1.0 excluding rec-1
    container.dbHandle.sqlite
      .prepare(`INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, spent_usd, status, total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, created_at) VALUES ('run-prod-11', ?, 'pv-1-1-0', 'STAGE_1', 'PRODUCTION', 'MOCK', 'mock', 'LOW', 1, 0, 1, 0, 'COMPLETED', 1, 1, 0, 'p', 's', ?)`)
      .run(projectId, now);
    container.dbHandle.sqlite
      .prepare(`INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at) VALUES ('j11', ?, 'run-prod-11', 'rec-1', 'COMPLETED', ?, ?)`)
      .run(projectId, now, now);
    container.dbHandle.sqlite
      .prepare(`INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cost_usd, duration_ms, created_at) VALUES ('c11', ?, 'run-prod-11', 'j11', 'rec-1', 1, 'MOCK', 'mock', 'LOW', 'h', '{}', 10, 10, 0, 0, 1, ?)`)
      .run(projectId, now);
    container.screening.insertStageResult(projectId, {
      id: 'sr-11', projectId, runId: 'run-prod-11', llmCallId: 'c11', recordId: 'rec-1', stage: 'STAGE_1',
      payload: { evidence: [] } as unknown as StageResult['payload'],
      derived: {} as unknown as StageResult['derived'],
      decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'],
      qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: now,
    });

    const flowRes = getPrismaFlowDiagram(container, projectId, 'pv-1-1-0');
    expect(flowRes.ok).toBe(true);
    if (!flowRes.ok) return;
    expect(flowRes.value.metrics.reconciliation.status).toBe('Consistent');
    expect(flowRes.value.metrics.reconciliation.isConsistent).toBe(true);
    expect(flowRes.value.metrics.uncountedProtocolRuns).toEqual([{ semver: '1.0.0', runCount: 1 }]);
  });
});
