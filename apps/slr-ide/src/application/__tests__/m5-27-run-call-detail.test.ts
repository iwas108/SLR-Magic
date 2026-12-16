import { describe, expect, it } from 'vitest';
import {
  getLatestRunCallDetailForRecord,
  getRunCallDetail,
} from '@/application/use-cases/run-call-detail-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { listProjectRunsOverview } from '@/application/use-cases/run-use-cases';
import { isRunFeedFilter, isRunFeedSort } from '@/domain/screening/run-call-detail';
import type { Stage1Payload } from '@/domain/screening/types';
import { createContainer } from '@/infra/container';

async function setupFrozenProject(name: string) {
  const container = await createContainer({ dbPath: ':memory:' });
  const projRes = createProject(container, { name, description: 'M5.27 test' });
  if (!projRes.ok) throw new Error('Failed to create project');
  const projectId = projRes.value.id;

  const seedRes = seedProtocolFromDocs(container, projectId);
  if (!seedRes.ok) throw new Error('Failed to seed protocol');
  const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
  if (!freezeRes.ok) throw new Error('Failed to freeze protocol');

  return { container, projectId, protocol: freezeRes.value };
}

describe('M5.27: On-demand run call detail endpoint & Stage 4 feed filters/sort', () => {
  it('returns full untruncated >50 KB JSON, requestHash, protocol hash, attempts, and enforces 404 isolation', async () => {
    const { container, projectId, protocol } = await setupFrozenProject('M5.27 Run Dashboard Project');
    const otherProjRes = createProject(container, { name: 'Other Project', description: 'Other' });
    if (!otherProjRes.ok) throw new Error('Failed to create other project');
    const otherProjectId = otherProjRes.value.id;
    const nowIso = '2026-11-12T10:00:00.000Z';

    const recRes = createManualRecord(container, projectId, {
      title: 'Edge Digital Twin With Large 50KB Response',
      abstract: 'Empirical evaluation of an STM32 microcontroller digital twin.',
      doi: '10.1000/m5.27.1',
      authors: 'Ada Lovelace',
      year: '2026',
    });
    if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create record');
    const recordId = recRes.value.recordId;

    const runId = 'run-stage1-m5-27';
    container.screening.insertRunWithJobs(
      projectId,
      {
        id: runId, projectId, protocolVersionId: protocol.id, stage: 'STAGE_1', runKind: 'PILOT',
        provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'MEDIUM', serviceTier: 'flex',
        temperature: 1.0, maxOutputTokens: 16384, stream: false, concurrency: 5, minDelayMs: 0,
        budgetCapUsd: 10, spentUsd: 0.05, totalJobs: 1, completedJobs: 1, failedJobs: 0, status: 'COMPLETED',
        promptSha256: 'fp_stage1_hash', schemaSha256: 'schema_sha', modelDataSha256: null, pdfTokensPerPage: null,
        createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
      },
      [
        {
          id: 'job-large-1', projectId, runId, recordId, status: 'SUCCEEDED', attempts: 2,
          lastError: null, claimedAt: nowIso, createdAt: nowIso, updatedAt: nowIso,
        },
      ]
    );

    // Attempt 1: failed 503
    container.screening.insertLlmCall(projectId, {
      id: 'call-attempt-1', projectId, runId, jobId: 'job-large-1', recordId, attemptNumber: 1,
      provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'MEDIUM', status: 'error',
      errorCode: '503', errorMessage: 'Service temporarily unavailable', interactionId: 'int-1',
      serviceTier: 'flex', temperature: 1.0, maxOutputTokens: 16384, inputMethod: 'text_only',
      pdfSha256: null, fileUri: null, requestHash: 'req_sha256_attempt_1', rawResponseText: '',
      rawRequestJson: '{}', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cachedTokens: 0,
      usageJson: null, costUsd: 0, warning: null, durationMs: 420, streamed: false, segments: 1,
      sdkVersion: '2.30.0', createdAt: '2026-11-12T10:00:01.000Z',
    });

    // Attempt 2: completed with > 55 KB valid JSON response
    const longReasoning = 'Detailed technical evaluation of closed-loop edge digital twin latency. '.repeat(800);
    const largePayload = {
      criteria: {
        EC1: { status: 'NOT_VIOLATED', reasoning: longReasoning, quote: 'Empirical evaluation of an STM32 microcontroller digital twin.' },
        EC2: { status: 'NOT_VIOLATED', reasoning: 'Physical asset is an industrial drive.', quote: '' },
        EC3: { status: 'NOT_VIOLATED', reasoning: 'Closed-loop state estimator.', quote: '' },
      },
      twin_label: 'DT_SELF',
      abstract_missing: false,
      confidence: 'HIGH',
      z_final_key_marker: 'FINAL_VERIFICATION_MARKER_50KB',
    };
    const rawLargeJson = JSON.stringify(largePayload, null, 2);
    expect(rawLargeJson.length).toBeGreaterThan(52_000);

    container.screening.insertLlmCall(projectId, {
      id: 'call-attempt-2', projectId, runId, jobId: 'job-large-1', recordId, attemptNumber: 2,
      provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'MEDIUM', status: 'completed',
      errorCode: null, errorMessage: null, interactionId: 'int-2', serviceTier: 'flex', temperature: 1.0,
      maxOutputTokens: 16384, inputMethod: 'text_only', pdfSha256: 'pdf_sha_abc123', fileUri: null,
      requestHash: 'req_sha256_attempt_2_verified', rawResponseText: rawLargeJson, rawRequestJson: '{}',
      inputTokens: 1200, outputTokens: 14500, thinkingTokens: 3200, cachedTokens: 400, usageJson: null,
      costUsd: 0.0485, warning: null, durationMs: 2850, streamed: false, segments: 1, sdkVersion: '2.30.0',
      createdAt: '2026-11-12T10:00:05.000Z',
    });

    const verifiedQuoteCheck = {
      criterionCode: 'EC-1' as const,
      quote: 'Empirical evaluation of an STM32 microcontroller digital twin.',
      page: null,
      matchType: 'EXACT' as const,
      quoteVerified: true,
      similarityScore: 1,
    };

    container.screening.insertStageResult(projectId, {
      id: 'sr-large-1', projectId, runId, llmCallId: 'call-attempt-2', recordId, stage: 'STAGE_1',
      payload: largePayload as unknown as Stage1Payload,
      derived: {
        decision: 'INCLUDE', primaryCode: null, allCodes: [], needsHuman: false,
        needsHumanReasons: [], quoteChecks: [verifiedQuoteCheck],
      },
      decision: 'INCLUDE', primaryCode: null, allCodes: [], qaTotal: null, qaBand: null,
      needsHuman: false, needsHumanReasons: [], quoteChecks: [verifiedQuoteCheck],
      createdAt: '2026-11-12T10:00:05.000Z',
    });

    // 1. On-demand call detail by llm_calls.id returns full > 50 KB response & both attempts
    const detailRes = getRunCallDetail(container, projectId, runId, 'call-attempt-2');
    expect(detailRes.ok).toBe(true);
    if (!detailRes.ok) return;
    expect(detailRes.value.callId).toBe('call-attempt-2');
    expect(detailRes.value.rawResponseText.length).toBe(rawLargeJson.length);
    expect(detailRes.value.rawResponseText).toContain('FINAL_VERIFICATION_MARKER_50KB');
    expect(detailRes.value.isValidJson).toBe(true);
    expect(detailRes.value.requestHash).toBe('req_sha256_attempt_2_verified');
    expect(detailRes.value.promptHash).toBeTruthy();
    expect(detailRes.value.protocolSemver).toBe(protocol.semver);
    expect(detailRes.value.protocolHashShort).toBe(protocol.contentSha256.slice(0, 8));
    expect(detailRes.value.pdfSha256).toBe('pdf_sha_abc123');
    expect(detailRes.value.attempts).toHaveLength(2);
    expect(detailRes.value.attempts[0]?.status).toBe('error');
    expect(detailRes.value.attempts[0]?.errorCode).toBe('503');
    expect(detailRes.value.attempts[1]?.status).toBe('completed');

    // 2. One meaning per URL segment: passing a recordId to getRunCallDetail returns NOT_FOUND
    const recordAsCallRes = getRunCallDetail(container, projectId, runId, recordId);
    expect(recordAsCallRes.ok).toBe(false);
    if (!recordAsCallRes.ok) expect(recordAsCallRes.code).toBe('NOT_FOUND');

    // 3. Explicit recordId query resolves the latest call for that record in that run
    const byRecordRes = getLatestRunCallDetailForRecord(container, projectId, runId, recordId);
    expect(byRecordRes.ok).toBe(true);
    if (byRecordRes.ok) expect(byRecordRes.value.callId).toBe('call-attempt-2');

    // 4. Cross-project and non-existent call return NOT_FOUND (404)
    const wrongProjectRes = getRunCallDetail(container, otherProjectId, runId, 'call-attempt-2');
    expect(wrongProjectRes.ok).toBe(false);
    if (!wrongProjectRes.ok) expect(wrongProjectRes.code).toBe('NOT_FOUND');

    const wrongRunRes = getRunCallDetail(container, projectId, 'non-existent-run', 'call-attempt-2');
    expect(wrongRunRes.ok).toBe(false);
    if (!wrongRunRes.ok) expect(wrongRunRes.code).toBe('NOT_FOUND');

    const missingCallRes = getRunCallDetail(container, projectId, runId, 'non-existent-call');
    expect(missingCallRes.ok).toBe(false);
    if (!missingCallRes.ok) expect(missingCallRes.code).toBe('NOT_FOUND');

    expect(getRunCallDetail(container, 'missing-project', runId, 'call-attempt-2').ok).toBe(false);
    expect(getLatestRunCallDetailForRecord(container, projectId, runId, 'missing-record').ok).toBe(false);
  });

  it('supports Stage 4 VALID / INVALID / CUTOFF filters, search by ID or title, and sort by LATENCY / TOKENS', async () => {
    const { container, projectId, protocol } = await setupFrozenProject('Stage 4 Filter Project');
    const nowIso = '2026-11-12T11:00:00.000Z';
    const runId = 'run-stage4-m5-27';

    const records = [
      { key: 'valid', title: 'Alpha Valid Multi-Segment Coding Study', durationMs: 4200, tokens: 45000, segments: 2, status: 'VALID' as const, id: '' },
      { key: 'cutoff', title: 'Beta Cutoff Exhausted Study', durationMs: 9100, tokens: 131072, segments: 2, status: 'CUTOFF' as const, id: '' },
      { key: 'invalid', title: 'Gamma Invalid Schema Study', durationMs: 1500, tokens: 8000, segments: 1, status: 'INVALID' as const, id: '' },
    ];

    for (const r of records) {
      const recRes = createManualRecord(container, projectId, { title: r.title, abstract: 'Full text coded study.', year: '2026' });
      if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create manual record');
      r.id = recRes.value.recordId;
    }

    container.screening.insertRunWithJobs(
      projectId,
      {
        id: runId, projectId, protocolVersionId: protocol.id, stage: 'STAGE_4', runKind: 'PILOT',
        provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'HIGH', serviceTier: 'flex',
        temperature: 1.0, maxOutputTokens: 65536, stream: true, concurrency: 2, minDelayMs: 0,
        budgetCapUsd: 25, spentUsd: 0.25, totalJobs: 3, completedJobs: 2, failedJobs: 1, status: 'COMPLETED',
        promptSha256: 's4', schemaSha256: 's4_schema', modelDataSha256: null, pdfTokensPerPage: null,
        createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
      },
      records.map((r, i) => ({
        id: `job-${r.key}`, projectId, runId, recordId: r.id,
        status: r.status === 'INVALID' ? 'FAILED' : 'SUCCEEDED', attempts: 1,
        lastError: r.status === 'INVALID' ? 'Schema validation failed' : null,
        claimedAt: nowIso, createdAt: nowIso, updatedAt: `2026-11-12T11:00:0${i + 1}.000Z`,
      }))
    );

    for (let i = 0; i < records.length; i++) {
      const r = records[i]!;
      const callId = `call-${r.key}`;
      container.screening.insertLlmCall(projectId, {
        id: callId, projectId, runId, jobId: `job-${r.key}`, recordId: r.id, attemptNumber: 1,
        provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'HIGH',
        status: r.status === 'CUTOFF' ? 'incomplete' : 'completed', errorCode: null, errorMessage: null,
        interactionId: `int-${r.key}`, serviceTier: 'flex', temperature: 1.0, maxOutputTokens: 65536,
        inputMethod: 'files', pdfSha256: `sha-${r.key}`, fileUri: null, requestHash: `req-${r.key}`,
        rawResponseText: r.status === 'INVALID' ? '{"invalid":' : '{"evidence":[],"fields":{"twin_label":{"codes":["DT_SELF"],"evidence_ids":[]}}}',
        rawRequestJson: '{}', inputTokens: 5000, outputTokens: r.tokens, thinkingTokens: 1000, cachedTokens: 0,
        usageJson: null, costUsd: 0.08, warning: r.status === 'CUTOFF' ? 'OUTPUT_TOKEN_CUTOFF' : null,
        durationMs: r.durationMs, streamed: true, segments: r.segments, sdkVersion: '2.30.0',
        createdAt: `2026-11-12T11:00:0${i + 1}.000Z`,
      });

      if (r.status !== 'INVALID') {
        container.screening.insertStageResult(projectId, {
          id: `sr-${r.key}`, projectId, runId, llmCallId: callId, recordId: r.id, stage: 'STAGE_4',
          payload: { evidence: [], fields: {} },
          derived: {
            decision: null, primaryCode: null, allCodes: [], needsHuman: r.status === 'CUTOFF',
            needsHumanReasons: r.status === 'CUTOFF' ? ['OUTPUT_TOKEN_CUTOFF'] : [], quoteChecks: [],
          },
          decision: null, primaryCode: null, allCodes: [], qaTotal: null, qaBand: null,
          needsHuman: r.status === 'CUTOFF', needsHumanReasons: r.status === 'CUTOFF' ? ['OUTPUT_TOKEN_CUTOFF'] : [],
          quoteChecks: [], createdAt: `2026-11-12T11:00:0${i + 1}.000Z`,
        });
      }
    }

    const [validRec, cutoffRec, invalidRec] = records;
    const overview = listProjectRunsOverview(container, projectId, runId);
    expect(overview.ok).toBe(true);
    if (!overview.ok) return;
    expect(overview.value.activeRunTelemetry?.validCount).toBe(1);
    expect(overview.value.activeRunTelemetry?.cutoffCount).toBe(1);
    expect(overview.value.activeRunTelemetry?.invalidCount).toBe(0);
    expect(overview.value.activeRunTelemetry?.notAssessedCount).toBe(1);

    const validItems = container.screening.listRecentRunFeedItems!(projectId, runId, { filter: 'VALID' });
    expect(validItems.map((it) => it.recordId)).toEqual([validRec!.id]);
    expect(validItems[0]?.segments).toBe(2);

    const cutoffItems = container.screening.listRecentRunFeedItems!(projectId, runId, { filter: 'CUTOFF' });
    expect(cutoffItems.map((it) => it.recordId)).toEqual([cutoffRec!.id]);

    const notAssessedItems = container.screening.listRecentRunFeedItems!(projectId, runId, { filter: 'NOT_ASSESSED' });
    expect(notAssessedItems.map((it) => it.recordId)).toEqual([invalidRec!.id]);
    expect(notAssessedItems[0]?.decision).toBeNull();
    expect(notAssessedItems[0]?.outcomeStatus).toBe('NOT_ASSESSED');
    expect(notAssessedItems[0]?.codingStatus).toBe('NOT_ASSESSED');

    const searchBeta = container.screening.listRecentRunFeedItems!(projectId, runId, { query: 'beta cutoff' });
    expect(searchBeta.map((it) => it.recordId)).toEqual([cutoffRec!.id]);

    const sortedByLatency = container.screening.listRecentRunFeedItems!(projectId, runId, { sort: 'LATENCY' });
    expect(sortedByLatency.map((it) => it.recordId)).toEqual([cutoffRec!.id, validRec!.id, invalidRec!.id]);

    expect(isRunFeedFilter('VALID')).toBe(true);
    expect(isRunFeedFilter('UNKNOWN')).toBe(false);
    expect(isRunFeedFilter(123)).toBe(false);
    expect(isRunFeedSort('LATENCY')).toBe(true);
    expect(isRunFeedSort('OTHER')).toBe(false);
    expect(isRunFeedSort(null)).toBe(false);
  });
});
