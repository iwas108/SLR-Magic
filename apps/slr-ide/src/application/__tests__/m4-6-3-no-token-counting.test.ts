import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { previewStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { writeWorkerHeartbeat } from '@/worker';
import { generateUlid } from '@/domain/shared/ulid';
import { computeCallCostUsd } from '@/domain/screening/prompt-and-cost';

function testId(): string {
  return generateUlid(Date.now(), crypto.randomBytes(10));
}

const VALID_STAGE1_JSON = JSON.stringify({
  criteria: {
    EC1: { reasoning: 'ok', status: 'NOT_VIOLATED', quote: '' },
    EC2: { reasoning: 'ok', status: 'NOT_VIOLATED', quote: '' },
    EC3: { reasoning: 'ok', status: 'NOT_VIOLATED', quote: '' },
  },
  twin_label: 'DT_SELF',
  abstract_missing: false,
  confidence: 'HIGH',
});

async function setupProjectWithRecords(recordCount = 6) {
  const container = await createContainer({ dbPath: ':memory:' });
  const projRes = createProject(container, { name: 'M4.6.3 Project', description: 'M4.6.3 tests' });
  if (!projRes.ok) throw new Error('Failed to create project');
  const projectId = projRes.value.id;

  const seedRes = seedProtocolFromDocs(container, projectId);
  if (!seedRes.ok) throw new Error('Failed to seed protocol');
  const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
  if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
  const protocolVersionId = freezeRes.value.id;

  container.screening.insertApiModelsSnapshot([{
    modelId: 'gemini-3.8-flash',
    name: 'models/gemini-3.8-flash',
    displayName: 'Gemini 3.8 Flash',
    description: 'Flash model',
    supportedGenerationMethods: ['generateContent'],
    inputTokenLimit: 1048576,
    outputTokenLimit: 65536,
  }]);
  writeWorkerHeartbeat(container, { pid: 12345, startedAt: container.clock.nowIso(), geminiKeyAvailable: true });

  const recordIds: string[] = [];
  for (let i = 0; i < recordCount; i += 1) {
    const recRes = createManualRecord(container, projectId, {
      title: `Edge Digital Twin Study ${i + 1}`,
      authors: `Author ${i + 1}`,
      year: '2026',
      doi: `10.1000/m463-${i + 1}`,
      abstract: `Abstract for study ${i + 1} evaluating edge digital twin latency and synchronization.`,
      searchArm: i % 2 === 0 ? 'S1' : 'S2',
    });
    if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create record');
    recordIds.push(recRes.value.recordId);
  }
  return { container, projectId, protocolVersionId, recordIds };
}

describe('M4.6.3: Remove pre-run token counting; cost from API usage data', () => {
  it('1. Starts a Gemini (mocked provider) run directly after preview without token counting', async () => {
    const { container, projectId, protocolVersionId } = await setupProjectWithRecords(3);
    const previewRes = previewStage1Run(container, projectId, {
      protocolVersionId, stage: 'STAGE_1', provider: 'GEMINI', modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH', serviceTier: 'flex', temperature: 1.0, maxOutputTokens: 16384, targetScope: 'ALL_UNSCREENED',
    });
    expect(previewRes.ok).toBe(true);
    if (!previewRes.ok) return;

    expect(previewRes.value.confirmationHash).toBeTruthy();
    expect(previewRes.value.confirmationBlockedReason).toBeNull();
    expect(previewRes.value.estimateSource).toBe('TEXT_LENGTH');
    expect(previewRes.value.estimateSourceLabel).toBe('from text length');
    expect(previewRes.value.estimatedCostUsd).toBeGreaterThan(0);

    const startRes = await startStage1Run(container, projectId, {
      protocolVersionId, stage: 'STAGE_1', runKind: 'PILOT', provider: 'GEMINI', modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH', serviceTier: 'flex', temperature: 1.0, maxOutputTokens: 16384,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 2.0, targetScope: 'ALL_UNSCREENED',
      confirmedEstimate: { estimatedCostUsd: previewRes.value.estimatedCostUsd, confirmationHash: previewRes.value.confirmationHash! },
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;

    expect(startRes.value.status).toBe('RUNNING');
    expect(startRes.value.countedInputTokens).toBeNull();

    const runStarted = container.auditEvents.listByProject(projectId).find((a) => a.eventType === 'RUN_STARTED');
    expect(runStarted).toBeDefined();
    const payload = JSON.parse(runStarted!.payloadJson) as Record<string, unknown>;
    expect(payload.estimateSource).toBe('TEXT_LENGTH');
    expect(payload.estimateSourceLabel).toBe('from text length');
    container.close();
  });

  it('2. Estimate source selection: uses text length when < 20 past calls, and past usage mean when >= 20 past calls', async () => {
    const { container, projectId, protocolVersionId, recordIds } = await setupProjectWithRecords(2);
    const pastRunId = testId();
    const pastJobId = testId();
    container.screening.insertRunWithJobs(projectId, {
      id: pastRunId, projectId, protocolVersionId, stage: 'STAGE_1', runKind: 'PILOT', provider: 'GEMINI',
      modelId: 'gemini-3.8-flash', thinkingLevel: 'HIGH', temperature: 1.0, serviceTier: 'flex', maxOutputTokens: 16384,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 5.0, spentUsd: 0.05, status: 'COMPLETED', totalJobs: 20, completedJobs: 20,
      failedJobs: 0, promptSha256: 'a'.repeat(64), schemaSha256: 'b'.repeat(64), modelDataSha256: 'c'.repeat(64),
      pdfTokensPerPage: 560, createdAt: '2026-10-20T00:00:00Z', startedAt: '2026-10-20T00:00:00Z', finishedAt: '2026-10-20T00:10:00Z',
    }, [{
      id: pastJobId, projectId, runId: pastRunId, recordId: recordIds[0]!, status: 'SUCCEEDED',
      attempts: 1, lastError: null, createdAt: '2026-10-20T00:00:00Z', updatedAt: '2026-10-20T00:01:00Z',
    }]);

    const insertPastCall = (index: number) => container.screening.insertLlmCall(projectId, {
      id: testId(), projectId, runId: pastRunId, jobId: pastJobId, recordId: recordIds[0]!, attemptNumber: 1,
      provider: 'GEMINI', modelId: 'gemini-3.8-flash', thinkingLevel: 'HIGH', serviceTier: 'flex', temperature: 1.0,
      maxOutputTokens: 16384, status: 'completed', errorCode: null, errorMessage: null, interactionId: `past-${index}`,
      inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: `hash-${index}`, rawResponseText: '{}',
      rawRequestJson: '{}', inputTokens: 2000, outputTokens: 600, thinkingTokens: 1400, cachedTokens: 0,
      usageJson: JSON.stringify({ total_input_tokens: 2000, total_output_tokens: 600, total_thought_tokens: 1400 }),
      warning: null, costUsd: 0.002, durationMs: 100, sdkVersion: '2.30.0', createdAt: `2026-10-20T00:01:${String(index).padStart(2, '0')}Z`,
    });

    for (let i = 0; i < 19; i += 1) insertPastCall(i);

    const preview19 = previewStage1Run(container, projectId, {
      protocolVersionId, stage: 'STAGE_1', provider: 'GEMINI', modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH', serviceTier: 'flex', temperature: 1.0, maxOutputTokens: 16384, targetScope: 'ALL_UNSCREENED',
    });
    expect(preview19.ok).toBe(true);
    if (!preview19.ok) return;
    expect(preview19.value.estimateSource).toBe('TEXT_LENGTH');
    expect(preview19.value.estimateSourceLabel).toBe('from text length');
    expect(preview19.value.pastCallCount).toBe(19);

    insertPastCall(19);
    const preview20 = previewStage1Run(container, projectId, {
      protocolVersionId, stage: 'STAGE_1', provider: 'GEMINI', modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH', serviceTier: 'flex', temperature: 1.0, maxOutputTokens: 16384, targetScope: 'ALL_UNSCREENED',
    });
    expect(preview20.ok).toBe(true);
    if (!preview20.ok) return;
    expect(preview20.value.estimateSource).toBe('PAST_USAGE');
    expect(preview20.value.estimateSourceLabel).toBe('from 20 past calls');
    expect(preview20.value.pastCallCount).toBe(20);
    expect(preview20.value.estimatedInputTokens).toBe(4000);
    expect(preview20.value.estimatedOutputTokens).toBe(4000);
    container.close();
  });

  it('3. Budget cap stops the run on actual usage when actual call usage is twice the estimate', async () => {
    const { container, projectId, protocolVersionId } = await setupProjectWithRecords(4);
    const previewRes = previewStage1Run(container, projectId, {
      protocolVersionId, stage: 'STAGE_1', provider: 'GEMINI', modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH', serviceTier: 'standard', temperature: 1.0, maxOutputTokens: 16384, targetScope: 'ALL_UNSCREENED',
    });
    expect(previewRes.ok).toBe(true);
    if (!previewRes.ok) return;

    const perRecordEstimatedCost = previewRes.value.estimatedCostUsd / 4;
    const budgetCapUsd = Number((perRecordEstimatedCost * 2.5).toFixed(6));
    const doubleInput = Math.ceil((previewRes.value.estimatedInputTokens / 4) * 2);

    const doubleUsageProvider = {
      generate: async () => ({
        status: 'completed' as const, inputTokens: doubleInput, outputTokens: 2000, thinkingTokens: 6000, cachedTokens: 0,
        usageJson: JSON.stringify({ total_input_tokens: doubleInput, total_output_tokens: 2000, total_thought_tokens: 6000 }),
        rawResponseText: VALID_STAGE1_JSON, durationMs: 25,
      }),
      listApiModels: async () => [],
    };
    const deps = { ...container, llmProvider: doubleUsageProvider };

    const startRes = await startStage1Run(deps, projectId, {
      protocolVersionId, stage: 'STAGE_1', runKind: 'PILOT', provider: 'GEMINI', modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH', serviceTier: 'standard', temperature: 1.0, maxOutputTokens: 16384,
      concurrency: 1, minDelayMs: 0, budgetCapUsd, targetScope: 'ALL_UNSCREENED',
      departureReason: 'Test standard tier budget cap',
      confirmedEstimate: { estimatedCostUsd: previewRes.value.estimatedCostUsd, confirmationHash: previewRes.value.confirmationHash! },
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;

    const stepRes = await executeStage1RunStep(deps, projectId, startRes.value.id, 4);
    expect(stepRes.ok).toBe(true);
    if (!stepRes.ok) return;
    expect(stepRes.value.run.status).toBe('STOPPED_BUDGET');
    expect(stepRes.value.run.completedJobs).toBe(1);

    const calls = deps.screening.listLlmCallsByRun(projectId, startRes.value.id);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.costUsd).toBeGreaterThan(perRecordEstimatedCost * 1.8);
    container.close();
  });

  it('4. Missing usage is costed at the run per-record estimate (never $0), flagged on the run, and pauses after > 5 calls in a row', async () => {
    const { container, projectId, protocolVersionId } = await setupProjectWithRecords(7);
    const previewRes = previewStage1Run(container, projectId, {
      protocolVersionId, stage: 'STAGE_1', provider: 'GEMINI', modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH', serviceTier: 'flex', temperature: 1.0, maxOutputTokens: 16384, targetScope: 'ALL_UNSCREENED',
    });
    expect(previewRes.ok).toBe(true);
    if (!previewRes.ok) return;

    const missingUsageProvider = {
      generate: async () => ({
        status: 'completed' as const, inputTokens: null, outputTokens: null, thinkingTokens: null,
        cachedTokens: null, usageJson: null, rawResponseText: VALID_STAGE1_JSON, durationMs: 20,
      }),
      listApiModels: async () => [],
    };
    const deps = { ...container, llmProvider: missingUsageProvider };

    const startRes = await startStage1Run(deps, projectId, {
      protocolVersionId, stage: 'STAGE_1', runKind: 'PILOT', provider: 'GEMINI', modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH', serviceTier: 'flex', temperature: 1.0, maxOutputTokens: 16384,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 5.0, targetScope: 'ALL_UNSCREENED',
      confirmedEstimate: { estimatedCostUsd: previewRes.value.estimatedCostUsd, confirmationHash: previewRes.value.confirmationHash! },
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;

    const step5 = await executeStage1RunStep(deps, projectId, startRes.value.id, 5);
    expect(step5.ok).toBe(true);
    if (!step5.ok) return;
    expect(step5.value.run.status).toBe('RUNNING');
    expect(step5.value.run.missingUsageCount).toBe(5);

    const step6 = await executeStage1RunStep(deps, projectId, startRes.value.id, 2);
    expect(step6.ok).toBe(true);
    if (!step6.ok) return;
    expect(step6.value.run.status).toBe('PAUSED');
    expect(step6.value.run.completedJobs).toBe(6);
    expect(step6.value.run.missingUsageCount).toBe(6);

    const calls = deps.screening.listLlmCallsByRun(projectId, startRes.value.id);
    expect(calls).toHaveLength(6);
    for (const c of calls) {
      expect(c.warning).toBe('USAGE_MISSING');
      expect(c.usageJson).toBeNull();
      expect(c.costUsd).toBeGreaterThan(0);
    }
    const pauseAudit = deps.auditEvents.listByProject(projectId).find((a) => a.eventType === 'RUN_PAUSED_MISSING_USAGE');
    expect(pauseAudit).toBeDefined();
    container.close();
  });

  it('5. Confirmation hash changes when settings or target record IDs change, and cached tokens use cached rate or fallback to input rate', async () => {
    const { container, projectId, protocolVersionId } = await setupProjectWithRecords(4);
    const baseReq = {
      protocolVersionId, stage: 'STAGE_1' as const, provider: 'GEMINI' as const, modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH' as const, serviceTier: 'flex' as const, temperature: 1.0, maxOutputTokens: 16384,
      targetScope: 'ALL_UNSCREENED' as const,
    };
    const previewAll = previewStage1Run(container, projectId, baseReq);
    const previewHighStd = previewStage1Run(container, projectId, { ...baseReq, serviceTier: 'standard' });
    const previewLimit2 = previewStage1Run(container, projectId, { ...baseReq, targetScope: 'CUSTOM_LIMIT', maxRecords: 2 });

    expect(previewAll.ok && previewHighStd.ok && previewLimit2.ok).toBe(true);
    if (!previewAll.ok || !previewHighStd.ok || !previewLimit2.ok) return;
    expect(previewAll.value.confirmationHash).not.toBe(previewHighStd.value.confirmationHash);
    expect(previewAll.value.confirmationHash).not.toBe(previewLimit2.value.confirmationHash);

    const basePrice = {
      modelId: 'gemini-3.8-flash', tier: 'standard' as const, inputUsdPerMtok: 1.0, outputUsdPerMtok: 2.0,
      tier2ThresholdTokens: null, tier2InputUsdPerMtok: null, tier2OutputUsdPerMtok: null, tier2CachedInputUsdPerMtok: null,
      effectiveFrom: '2026-01-01T00:00:00Z', retrievedAt: '2026-01-01T00:00:00Z', sourceUrl: 'https://ai.google.dev/pricing',
    };
    expect(computeCallCostUsd({
      inputTokens: 100_000, outputTokens: 0, thinkingTokens: 0, cachedTokens: 50_000,
      price: { ...basePrice, cachedInputUsdPerMtok: 0.1 },
    })).toBe(0.055);
    expect(computeCallCostUsd({
      inputTokens: 100_000, outputTokens: 0, thinkingTokens: 0, cachedTokens: 50_000,
      price: { ...basePrice, cachedInputUsdPerMtok: null },
    })).toBe(0.1);
    container.close();
  });
});
