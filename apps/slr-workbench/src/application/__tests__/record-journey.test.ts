import { describe, expect, it } from 'vitest';
import { handleGetJourney } from '@/api/journey-handlers';
import type { JourneyDetailRawData } from '@/application/ports/journey-ports';
import { buildRecordJourneyDetailDto } from '@/application/use-cases/record-journey-detail-builder';
import { createContainer } from '@/infra/container';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

describe('M5.53 Record Journey Application & API integration', () => {
  it('returns PRISMA-reconciled flow, paginated records, source rows, and Stage 0-4 proof with D38 blind lock', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const projectId = 'proj-journey-1';
      const { pv1Id, pv2Id } = seedM551bParityProject(container, projectId);
      const sqlite = container.dbHandle.sqlite;

      // Activate D38 active-sample blind lock on om-1
      sqlite.prepare(`DELETE FROM coding_records WHERE id = 'cod-om-1-ind'`).run();

      // Seed an INVALID source row (record_id = NULL) using an existing batch id
      const batchRow = sqlite
        .prepare(`SELECT id FROM import_batches WHERE project_id = ? LIMIT 1`)
        .get(projectId) as { id: string };
      sqlite.prepare(
        `INSERT INTO source_rows (id, project_id, batch_id, row_index, raw_title, raw_doi, raw_authors, raw_year, raw_row_json, created_at)
         VALUES ('sr-inv-1', ?, ?, 99, 'Malformed Row', NULL, 'Anon', '2025', '{}', '2026-12-01T00:00:00Z')`
      ).run(projectId, batchRow.id);
      sqlite.prepare(
        `INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, matched_by, created_at)
         VALUES ('rs-inv-1', ?, ?, 'sr-inv-1', NULL, 'INVALID', NULL, '2026-12-01T00:00:00Z')`
      ).run(projectId, batchRow.id);

      // 1. Flow view
      const flowRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=flow&protocolVersionId=${pv2Id}`),
        container
      );
      expect(flowRes.status).toBe(200);
      const flow = (await flowRes.json()) as {
        reconciliationStatus: string;
        postImportMergedCount: number;
        prismaMetrics: { reconciliation: { status: string } };
        nodes: Array<{ id: string; count: number }>;
      };
      expect(flow.reconciliationStatus).toBe(flow.prismaMetrics.reconciliation.status);
      expect(flow.postImportMergedCount).toBeGreaterThan(0);
      expect(flow.nodes.some((n) => n.id === 's4_withheld' && n.count === 1)).toBe(true);

      // 2. Records view
      const recRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=records&protocolVersionId=${pv2Id}`),
        container
      );
      expect(recRes.status).toBe(200);
      const recBody = (await recRes.json()) as {
        items: Array<{ recordId: string; codingStatus: string }>;
        total: number;
      };
      expect(recBody.total).toBeGreaterThan(0);
      expect(recBody.items.find((i) => i.recordId === 'om-1')?.codingStatus).toBe('WITHHELD_D38');

      // 3. Sources view (includes INVALID row with recordId = null, and REMOVED_PRE aggregate filter)
      const srcRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=sources&status=INVALID`),
        container
      );
      expect(srcRes.status).toBe(200);
      const srcBody = (await srcRes.json()) as {
        items: Array<{ sourceRowId: string; status: string; recordId: string | null }>;
      };
      expect(srcBody.items.some((s) => s.sourceRowId === 'sr-inv-1' && s.recordId === null)).toBe(true);

      const removedPreRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=sources&status=REMOVED_PRE`),
        container
      );
      expect(removedPreRes.status).toBe(200);
      const removedPreBody = (await removedPreRes.json()) as {
        items: Array<{ sourceRowId: string; status: string }>;
      };
      expect(removedPreBody.items.some((s) => s.sourceRowId === 'sr-inv-1')).toBe(true);
      expect(removedPreBody.items.every((s) => s.status !== 'PRIMARY')).toBe(true);

      // 3b. BLIND_AUDIT human decision must NEVER override STANDARD decision in journey detail
      sqlite.prepare(
        `INSERT INTO human_decisions (id, project_id, protocol_version_id, record_id, stage, mode, decision, primary_code, all_codes_json, rationale, created_at)
         VALUES ('hd-blind-leak-1', ?, ?, 'db-1', 'STAGE_1', 'BLIND_AUDIT', 'EXCLUDE', 'EC-2', '["EC-2"]', 'Blind audit note', '2099-01-01T00:00:00Z')`
      ).run(projectId, pv2Id);

      // 3c. Explicit Stage 3 production run (on inherited pv1Id) + quotes array + human qa_scores_json override
      sqlite.prepare(
        `INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, status, total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, created_at)
         VALUES ('run-s3-jrn', ?, ?, 'STAGE_3', 'PRODUCTION', 'MOCK', 'mock-model', 'LOW', 1, 0, 10, 'COMPLETED', 1, 1, 0, 'p', 's', '2026-12-04T00:00:00Z')`
      ).run(projectId, pv1Id);
      sqlite.prepare(
        `INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at)
         VALUES ('job-s3-jrn', ?, 'run-s3-jrn', 'db-1', 'SUCCEEDED', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z')`
      ).run(projectId);
      sqlite.prepare(
        `INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, request_hash, raw_response_text, input_tokens, output_tokens, cost_usd, duration_ms, created_at)
         VALUES ('call-s3-jrn', ?, 'run-s3-jrn', 'job-s3-jrn', 'db-1', 1, 'MOCK', 'mock-model', 'LOW', 'rh', '{}', 10, 10, 0, 10, '2026-12-04T00:00:00Z')`
      ).run(projectId);
      sqlite.prepare(
        `INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, qa_total, qa_band, needs_human, quote_checks_json, outcome_status, created_at)
         VALUES ('sr-s3-jrn', ?, 'run-s3-jrn', 'call-s3-jrn', 'db-1', 'STAGE_3', ?, '{}', 'INCLUDE', 'NONE', '[]', 6.0, 'HIGH', 0, '[]', 'ASSESSED', '2026-12-04T00:00:00Z')`
      ).run(
        projectId,
        JSON.stringify({
          items: {
            QA1: { score: '0.5', reasoning: 'Partial objective', quotes: [{ quote: 'Real edge greenhouse testbed', location: 'Sec 2' }] },
            QA2: { score: '1', reasoning: 'Clear hardware setup', quote: 'Deployed on Jetson Nano', page: 5 },
          },
        })
      );
      sqlite.prepare(
        `INSERT INTO human_decisions (id, project_id, protocol_version_id, record_id, stage, mode, decision, qa_scores_json, qa_total, qa_band, rationale, created_at)
         VALUES ('hd-s3-override-1', ?, ?, 'db-1', 'STAGE_3', 'STANDARD', 'INCLUDE', '{"QA1":1}', 7.5, 'HIGH', 'Verified full methods in Sec 2', '2026-12-05T00:00:00Z')`
      ).run(projectId, pv2Id);

      // 4. Single-record Stage 0-4 proof (D38 withheld for om-1, coded for db-1)
      const lockedDetailRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?recordId=om-1&protocolVersionId=${pv2Id}`),
        container
      );
      expect(lockedDetailRes.status).toBe(200);
      const lockedDetail = (await lockedDetailRes.json()) as {
        stage4: { status: string; rCount: number | null; hostTier?: string | null; topology?: string | null; coreTriadR?: boolean | null };
      };
      expect(lockedDetail.stage4.status).toBe('WITHHELD_D38');
      expect(lockedDetail.stage4.rCount).toBeNull();
      expect(lockedDetail.stage4.hostTier).toBeUndefined();
      expect(lockedDetail.stage4.topology).toBeUndefined();
      expect(lockedDetail.stage4.coreTriadR).toBeUndefined();

      const codedDetailRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?recordId=db-1&protocolVersionId=${pv2Id}`),
        container
      );
      expect(codedDetailRes.status).toBe(200);
      const codedDetail = (await codedDetailRes.json()) as {
        stage0Sources: unknown[];
        stage1: { effectiveDecision: string; aiRun: { runId: string } | null; humanDecision: { rationale: string | null } | null } | null;
        stage3: { qaTotal: number | null; actor: string; humanRationale: string | null; items: Array<{ code: string; score: string; quote: string | null; page: number | null }> } | null;
        stage4: { status: string; rCount: number | null; hostTier?: string | null; topology?: string | null; coreTriadR?: boolean | null };
      };
      expect(codedDetail.stage0Sources.length).toBeGreaterThan(0);
      expect(codedDetail.stage1).not.toBeNull();
      // BLIND_AUDIT EXCLUDE must NOT overwrite db-1's Stage 1 INCLUDE, and REPEAT_SAMPLE must not leak
      expect(codedDetail.stage1?.effectiveDecision).toBe('INCLUDE');
      expect(codedDetail.stage1?.aiRun?.runId).not.toBe('run-repeat');
      expect(codedDetail.stage1?.humanDecision?.rationale).not.toBe('Blind audit note');
      const qa1 = codedDetail.stage3?.items.find((i) => i.code === 'QA1');
      expect(qa1?.quote).toBe('Real edge greenhouse testbed');
      expect(qa1?.score).toBe('1');
      const qa2 = codedDetail.stage3?.items.find((i) => i.code === 'QA2');
      expect(qa2?.quote).toBe('Deployed on Jetson Nano');
      expect(qa2?.page).toBe(5);
      expect(codedDetail.stage3?.actor).toBe('HUMAN_OVERRIDDEN');
      expect(codedDetail.stage3?.humanRationale).toBe('Verified full methods in Sec 2');
      expect(codedDetail.stage4.status).toBe('CODED');
      expect(typeof codedDetail.stage4.rCount).toBe('number');
      expect(typeof codedDetail.stage4.coreTriadR).toBe('boolean');

      // 4b. Arm-filtered flow must scope Stage 3 & Stage 4 counts to the requested arm (sum equals ALL)
      const omFlowRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=flow&arm=OTHER_METHODS&protocolVersionId=${pv2Id}`),
        container
      );
      expect(omFlowRes.status).toBe(200);
      const omFlow = (await omFlowRes.json()) as { nodes: Array<{ id: string; count: number }> };
      const omCoded = omFlow.nodes.find((n) => n.id === 's4_coded')?.count;
      const omWithheld = omFlow.nodes.find((n) => n.id === 's4_withheld')?.count;
      expect(omWithheld).toBe(1);
      expect(omCoded).toBe(1);

      const dbFlowRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=flow&arm=DATABASES&protocolVersionId=${pv2Id}`),
        container
      );
      expect(dbFlowRes.status).toBe(200);
      const dbFlow = (await dbFlowRes.json()) as { nodes: Array<{ id: string; count: number }> };
      const dbCoded = dbFlow.nodes.find((n) => n.id === 's4_coded')?.count;
      expect(dbFlow.nodes.find((n) => n.id === 's4_withheld')).toBeUndefined();
      expect(dbCoded).toBe(2);
      expect(Number(dbCoded) + Number(omCoded)).toBe(flow.nodes.find((n) => n.id === 's4_coded')?.count);

      // 5. Validation & 404 checks
      const badRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=badview`),
        container
      );
      expect(badRes.status).toBe(400);

      const nfRes = await handleGetJourney(
        'missing-proj',
        new Request(`http://127.0.0.1/api/projects/missing-proj/journey?view=flow`),
        container
      );
      expect(nfRes.status).toBe(404);

      // 6. Source rows arm scoping: DATABASES vs OTHER_METHODS
      const dbSrcRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=sources&arm=DATABASES`),
        container
      );
      const omSrcRes = await handleGetJourney(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=sources&arm=OTHER_METHODS`),
        container
      );
      expect(dbSrcRes.status).toBe(200);
      expect(omSrcRes.status).toBe(200);
      const dbSrc = (await dbSrcRes.json()) as { items: Array<{ prismaColumn: string }>; total: number };
      const omSrc = (await omSrcRes.json()) as { items: Array<{ prismaColumn: string }>; total: number };
      expect(dbSrc.total).toBeGreaterThan(0);
      expect(dbSrc.items.every((r) => r.prismaColumn === 'DATABASES')).toBe(true);
      expect(omSrc.items.every((r) => r.prismaColumn === 'OTHER_METHODS')).toBe(true);
    } finally {
      container.close();
    }
  });

  it('handles Stage 3 NOT_ASSESSED, equal-total human QA override, PRIMARY IN source, and S1 human override over NOT_ASSESSED', () => {
    const emptyLock = {
      preDrawLockActive: false,
      activeSampleLocked: false,
      lockedRecordIds: new Set<string>(),
      reasonByRecordId: new Map(),
    };
    const baseRaw: JourneyDetailRawData = {
      record: { id: 'rec-edge', title: 'Edge', authors: 'A', year: 2026, venue: 'V', doi: null, canonicalIntoId: null, primaryStudyRecordId: null, isBenchmark: false },
      sources: [
        { sourceRowId: 's-dup', batchFileName: 'ieee.csv', batchFileSha256: 'aaa', sourceDb: 'IEEE Xplore', searchArm: 'S1', prismaColumn: 'DATABASES', searchDate: '2026-01-01', rowIndex: 1, rawTitle: 'Edge', rawDoi: null, status: 'DUP_EXISTING', matchedBy: 'DOI' },
        { sourceRowId: 's-pri', batchFileName: 'scopus.csv', batchFileSha256: 'bbb', sourceDb: 'Scopus', searchArm: 'S1', prismaColumn: 'DATABASES', searchDate: '2026-01-01', rowIndex: 2, rawTitle: 'Edge', rawDoi: null, status: 'PRIMARY', matchedBy: null },
      ],
      snowballLinks: [], mergedChildren: [], companionRecords: [], dedupeDecisions: [],
      stageRunsById: new Map(),
      stageResults: [
        {
          id: 'sr-s1', projectId: 'p', runId: 'r1', llmCallId: 'c1', recordId: 'rec-edge', stage: 'STAGE_1',
          payload: {}, derived: {}, decision: null, primaryCode: null, allCodes: [], needsHuman: true,
          needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'], quoteChecks: [], outcomeStatus: 'NOT_ASSESSED',
          errorCode: 'OUTPUT_TOKEN_CUTOFF', qaBand: null, qaTotal: null, createdAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 'sr-s3', projectId: 'p', runId: 'r3', llmCallId: 'c3', recordId: 'rec-edge', stage: 'STAGE_3',
          payload: {}, derived: {}, decision: null, primaryCode: null, allCodes: [], needsHuman: false,
          needsHumanReasons: [], quoteChecks: [], outcomeStatus: 'NOT_ASSESSED',
          errorCode: 'LLM_TIMEOUT', qaBand: null, qaTotal: null, createdAt: '2026-01-02T00:00:00Z',
        },
      ],
      humanDecisions: [
        { id: 'hd-s1', stage: 'STAGE_1', decision: 'NEEDS_HUMAN', primaryReason: null, rationale: 'Check abstract', qaBand: null, qaTotal: null, createdAt: '2026-01-01T01:00:00Z' },
      ],
      referenceDecisions: [], files: [], derivatives: [], retrievalEvents: [], auditEvents: [],
    };
    const dto1 = buildRecordJourneyDetailDto({ raw: baseRaw, codingItem: undefined, blindLockState: emptyLock, activeCodebookSha256: null, supersessionCount: 0 });
    expect(dto1.steps[0]?.summary).toBe('Scopus');
    expect(dto1.steps[2]?.status).toBe('PENDING');
    expect(dto1.stage3?.status).toBe('PENDING');
    expect(dto1.stage3?.actor).toBe('UNSCREENED');

    const overrideRaw: JourneyDetailRawData = {
      ...baseRaw,
      stageResults: [
        {
          id: 'sr-s3-ok', projectId: 'p', runId: 'r3', llmCallId: 'c3', recordId: 'rec-edge', stage: 'STAGE_3',
          payload: { items: { QA1: { score: '1', reasoning: 'ok', quotes: [] }, QA2: { score: '0', reasoning: 'no', quotes: [] } } },
          derived: {}, decision: null, primaryCode: null, allCodes: [], needsHuman: false,
          needsHumanReasons: [], quoteChecks: [], outcomeStatus: 'ASSESSED',
          errorCode: null, qaBand: 'LOW', qaTotal: 1, createdAt: '2026-01-02T00:00:00Z',
        },
      ],
      humanDecisions: [
        { id: 'hd-s3', stage: 'STAGE_3', decision: null, primaryReason: null, qaScoresJson: '{"QA1":"0","QA2":"1"}', rationale: 'Swapped scores', qaBand: 'LOW', qaTotal: 1, createdAt: '2026-01-02T01:00:00Z' },
      ],
    };
    const dto2 = buildRecordJourneyDetailDto({ raw: overrideRaw, codingItem: undefined, blindLockState: emptyLock, activeCodebookSha256: null, supersessionCount: 0 });
    expect(dto2.stage3?.actor).toBe('HUMAN_OVERRIDDEN');
    expect(dto2.stage3?.items.find((i) => i.code === 'QA1')?.score).toBe('0');
    expect(dto2.stage3?.items.find((i) => i.code === 'QA2')?.score).toBe('1');
  });
});
