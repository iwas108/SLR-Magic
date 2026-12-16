import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { controlStage1Run, listProjectRunsOverview, previewStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import { generateUlid } from '@/domain/shared/ulid';
import type { LlmGenerateRequest, LlmGenerateResponse } from '@/application/ports/screening-llm-types';

function uid(): string {
  return generateUlid(Date.now(), crypto.randomBytes(10));
}

function makeStage1Json(quote = 'Empirical STM32 edge twin') {
  return JSON.stringify({
    criteria: {
      EC1: { reasoning: 'Primary study.', status: 'NOT_VIOLATED', quote },
      EC2: { reasoning: 'Physical asset.', status: 'NOT_VIOLATED', quote: '' },
      EC3: { reasoning: 'Twin model.', status: 'NOT_VIOLATED', quote: '' },
    },
    twin_label: 'DT_SELF',
    abstract_missing: false,
    confidence: 'HIGH',
  });
}

describe('Repair-rate pause guard and live cost preview scaling', () => {
  it('pauses live runs when repair rate exceeds 5%, exposes pause warning, allows resume, and scales preview cost', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const proj2 = createProject(container, { name: 'Repair Guard Project', description: 'Testing guard' });
    if (!proj2.ok) throw new Error('Proj2 failed');
    const pid2 = proj2.value.id;
    const s2 = seedProtocolFromDocs(container, pid2);
    if (!s2.ok) throw new Error('Seed2 failed');
    const f2 = freezeProtocol(container, pid2, s2.value.id);
    if (!f2.ok) throw new Error('Freeze2 failed');
    const pv2 = f2.value;

    const rIds2: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      const r = createManualRecord(container, pid2, {
        title: `Guard Paper ${i + 1}`, authors: 'Author', year: '2026', abstract: 'Empirical STM32 edge twin',
      });
      if (!r.ok || !r.value.recordId) throw new Error('Rec failed');
      rIds2.push(r.value.recordId);
    }

    const histRunId = uid();
    const histJobs = Array.from({ length: 20 }, (_, i) => ({
      id: `hj-${i}`, projectId: pid2, runId: histRunId, recordId: rIds2[0]!,
      status: 'SUCCEEDED' as const, attempts: 1, lastError: null,
      createdAt: '2026-11-28T09:00:00Z', updatedAt: '2026-11-28T09:05:00Z',
    }));
    container.screening.insertRunWithJobs(
      pid2,
      {
        id: histRunId, projectId: pid2, protocolVersionId: pv2.id, stage: 'STAGE_1', runKind: 'PILOT',
        provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'LOW', serviceTier: 'flex',
        temperature: 1.0, maxOutputTokens: 4096, stream: false, concurrency: 1, minDelayMs: 0,
        budgetCapUsd: 10, spentUsd: 0.2, status: 'COMPLETED', totalJobs: 20, completedJobs: 20, failedJobs: 0,
        promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null,
        createdAt: '2026-11-28T09:00:00Z', startedAt: '2026-11-28T09:00:00Z', finishedAt: '2026-11-28T09:05:00Z',
      },
      histJobs
    );
    for (let i = 0; i < 20; i += 1) {
      container.screening.insertLlmCall(pid2, {
        id: uid(), projectId: pid2, runId: histRunId, jobId: `hj-${i}`, recordId: rIds2[0]!,
        attemptNumber: i < 2 ? 2 : 1, provider: 'GEMINI', modelId: 'gemini-4-argon', thinkingLevel: 'LOW',
        status: 'completed', errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'flex',
        temperature: 1.0, maxOutputTokens: 4096, inputMethod: 'text_only', pdfSha256: null, fileUri: null,
        requestHash: `hr-${i}`, rawResponseText: makeStage1Json(),
        rawRequestJson: i < 2 ? '{"notice":"[VALIDATOR REPAIR NOTICE]"}' : '{}',
        inputTokens: 1000, outputTokens: 300, thinkingTokens: 200, cachedTokens: 0,
        usageJson: '{"totalTokenCount":1500}', costUsd: 0.01, durationMs: 100, sdkVersion: '2.30.0',
        createdAt: '2026-11-28T09:01:00Z',
      });
    }

    const flexPreview = previewStage1Run(container, pid2, {
      stage: 'STAGE_1', protocolVersionId: pv2.id, provider: 'GEMINI', modelId: 'gemini-4-argon',
      thinkingLevel: 'LOW', serviceTier: 'flex', temperature: 1.0, maxOutputTokens: 4096, targetScope: 'ALL_UNSCREENED',
    });
    const batchPreview = previewStage1Run(container, pid2, {
      stage: 'STAGE_1', protocolVersionId: pv2.id, provider: 'GEMINI', modelId: 'gemini-4-argon',
      thinkingLevel: 'LOW', serviceTier: 'batch', temperature: 1.0, maxOutputTokens: 4096, targetScope: 'ALL_UNSCREENED',
    });
    expect(flexPreview.ok && batchPreview.ok).toBe(true);
    if (flexPreview.ok && batchPreview.ok) {
      expect(flexPreview.value.repairCallRate).toBeCloseTo(2 / 18, 4);
      expect(flexPreview.value.estimatedRepairCalls).toBe(1);
      expect(batchPreview.value.repairCallRate).toBe(0);
      expect(batchPreview.value.estimatedRepairCalls).toBe(0);
    }

    let callCounter = 0;
    container.llmProvider.generate = async (req: LlmGenerateRequest): Promise<LlmGenerateResponse> => {
      callCounter += 1;
      if (req.recordId === rIds2[9] && req.attemptNumber === 1) {
        return {
          status: 'completed', rawResponseText: '{malformed',
          inputTokens: 500, outputTokens: 50, thinkingTokens: 50, cachedTokens: 0,
          durationMs: 10, usageJson: '{"totalTokenCount":600}',
        };
      }
      return {
        status: 'completed', rawResponseText: makeStage1Json(),
        inputTokens: 500, outputTokens: 100, thinkingTokens: 100, cachedTokens: 0,
        durationMs: 10, usageJson: '{"totalTokenCount":700}',
      };
    };

    const runRes = await startStage1Run(container, pid2, {
      stage: 'STAGE_1', protocolVersionId: pv2.id, runKind: 'PILOT', targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK', modelId: 'mock-stage1-v2', thinkingLevel: 'LOW',
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, skipPreRunBackup: true,
    });
    expect(runRes.ok).toBe(true);
    if (!runRes.ok) return;

    await executeStage1RunStep(container, pid2, runRes.value.id, 12);
    const pausedRun = container.screening.findRunById(pid2, runRes.value.id)!;
    expect(pausedRun.status).toBe('PAUSED');
    expect(pausedRun.completedJobs).toBe(10);
    expect(callCounter).toBe(11);

    const pausedOverview = listProjectRunsOverview(container, pid2, runRes.value.id);
    expect(pausedOverview.ok).toBe(true);
    if (pausedOverview.ok) {
      expect(pausedOverview.value.activeRunStopReason).toContain('1 of 11 calls (9.1%) required a schema repair retry');
      expect(pausedOverview.value.activeRunTelemetry?.repairCalls).toBe(1);
    }

    const resumeRes = controlStage1Run(container, pid2, runRes.value.id, 'RESUME');
    expect(resumeRes.ok).toBe(true);
    await executeStage1RunStep(container, pid2, runRes.value.id, 10);
    const finishedRun = container.screening.findRunById(pid2, runRes.value.id)!;
    expect(finishedRun.status).toBe('COMPLETED');
    expect(finishedRun.completedJobs).toBe(12);

    const finishedOverview = listProjectRunsOverview(container, pid2, runRes.value.id);
    if (finishedOverview.ok) {
      expect(finishedOverview.value.activeRunStopReason).toBeNull();
    }
    container.close();
  });
});
