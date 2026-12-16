import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { createContainer } from '@/infra/container';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { recoverStaleJobsAndRequests, STALE_TIMEOUT_STANDARD_MS } from '@/worker/stale-recovery';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { seedProtocolFromDocs, freezeProtocol } from '../use-cases/protocol-use-cases';
import { initProjectStageSettings } from '../use-cases/stage-settings-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import type { LlmProviderPort, LlmGenerateRequest, LlmGenerateResponse } from '@/application/ports';

describe('W2 Timeout and Cut-off handling with Fake Timers', () => {
  it('exercises LLM timeout error with backoff and retry under fake timer/sleeper', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const nowIso = new Date().toISOString();
      const project = { id: 'p-to-1', name: 'Timeout Proj', description: 'desc', createdAt: nowIso, updatedAt: nowIso };
      container.projects.insert(project);
      initProjectStageSettings(container, project.id);
      const seeded = seedProtocolFromDocs(container, project.id);
      if (!seeded.ok) throw new Error('Failed to seed protocol');
      const frozen = freezeProtocol(container, project.id, seeded.value.id);
      if (!frozen.ok) throw new Error('Failed to freeze protocol');

      const recRes = createManualRecord(container, project.id, {
        title: 'Timeout Study Test', authors: 'Author T', year: '2026', venue: 'J', abstract: 'Abs',
      });
      if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create record');

      const runRes = await startStage1Run(container, project.id, {
        protocolVersionId: frozen.value.id, stage: 'STAGE_1', runKind: 'PILOT',
        provider: 'MOCK', modelId: 'mock-stage1-v2', thinkingLevel: 'LOW',
        serviceTier: 'standard', concurrency: 1, minDelayMs: 0, budgetCapUsd: 10,
        targetScope: 'ALL_CANONICAL',
      });
      if (!runRes.ok) throw new Error('Failed to start run');
      const run = runRes.value;

      const validIncludeJson = fs.readFileSync(
        path.resolve('fixtures/llm/stage1-valid-include.json'),
        'utf-8'
      );

      let attemptCount = 0;
      const timeoutMockProvider: LlmProviderPort = {
        async generate(_req: LlmGenerateRequest): Promise<LlmGenerateResponse> {
          attemptCount++;
          if (attemptCount === 1) {
            return {
              status: 'error', errorCode: '504', errorMessage: 'Gateway Timeout connecting to Gemini',
              retryable: true, rawResponseText: '', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, durationMs: 50, sdkVersion: '2.30.0',
            };
          }
          return {
            status: 'completed', rawResponseText: validIncludeJson,
            inputTokens: 100, outputTokens: 50, thinkingTokens: 0, durationMs: 40, sdkVersion: '2.30.0',
          };
        },
      };

      const recordedWaits: number[] = [];
      const sleeper = async (ms: number) => {
        recordedWaits.push(ms);
      };

      const execDeps = { ...container, llmProvider: timeoutMockProvider, sleep: sleeper };
      const stepRes = await executeStage1RunStep(execDeps, project.id, run.id, 10);

      expect(stepRes.ok).toBe(true);
      expect(attemptCount).toBe(2);
      expect(recordedWaits.length).toBeGreaterThanOrEqual(1);

      const jobs = container.screening.listJobsByRun(project.id, run.id);
      expect(jobs[0]?.status).toBe('SUCCEEDED');
    } finally {
      container.close();
    }
  });

  it('handles cut-off (MAX_TOKENS) response cleanly without infinite retry', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const nowIso = new Date().toISOString();
      const project = { id: 'p-cut-1', name: 'Cutoff Proj', description: 'desc', createdAt: nowIso, updatedAt: nowIso };
      container.projects.insert(project);
      initProjectStageSettings(container, project.id);
      const seeded = seedProtocolFromDocs(container, project.id);
      if (!seeded.ok) throw new Error('Failed to seed protocol');
      const frozen = freezeProtocol(container, project.id, seeded.value.id);
      if (!frozen.ok) throw new Error('Failed to freeze protocol');

      const recRes = createManualRecord(container, project.id, {
        title: 'Cutoff Study Test', authors: 'Author C', year: '2026', venue: 'J', abstract: 'Abs',
      });
      if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create record');

      const runRes = await startStage1Run(container, project.id, {
        protocolVersionId: frozen.value.id, stage: 'STAGE_1', runKind: 'PILOT',
        provider: 'MOCK', modelId: 'mock-stage1-v2', thinkingLevel: 'LOW',
        concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, targetScope: 'ALL_CANONICAL',
      });
      if (!runRes.ok) throw new Error('Failed to start run');
      const run = runRes.value;

      let attemptCount = 0;
      const cutoffMockProvider: LlmProviderPort = {
        async generate(): Promise<LlmGenerateResponse> {
          attemptCount++;
          return {
            status: 'incomplete', finishReason: 'MAX_TOKENS', rawResponseText: '{"partial": "hit limit"}',
            inputTokens: 500, outputTokens: 250, thinkingTokens: 50, durationMs: 30, sdkVersion: '2.30.0',
          };
        },
      };

      const recordedWaits: number[] = [];
      const sleeper = async (ms: number) => { recordedWaits.push(ms); };
      const execDeps = { ...container, llmProvider: cutoffMockProvider, sleep: sleeper };
      const stepRes = await executeStage1RunStep(execDeps, project.id, run.id, 10);

      expect(stepRes.ok).toBe(true);
      expect(attemptCount).toBe(1); // Cleanly terminated without retry loop
      expect(recordedWaits).toEqual([]);

      const sResults = container.screening.listStageResultsByRun(project.id, run.id);
      expect(sResults.length).toBe(1);
      expect(sResults[0]?.decision).toBeNull();
      expect(sResults[0]?.needsHuman).toBe(true);
      expect(sResults[0]?.needsHumanReasons).toEqual(['OUTPUT_TOKEN_CUTOFF']);
    } finally {
      container.close();
    }
  });

  it('recovers stale running jobs when timers advance past stale timeout', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const nowIso = new Date().toISOString();
      const project = { id: 'p-stale-1', name: 'Stale Proj', description: 'desc', createdAt: nowIso, updatedAt: nowIso };
      container.projects.insert(project);
      initProjectStageSettings(container, project.id);
      const seeded = seedProtocolFromDocs(container, project.id);
      if (!seeded.ok) throw new Error('Failed to seed protocol');
      const frozen = freezeProtocol(container, project.id, seeded.value.id);
      if (!frozen.ok) throw new Error('Failed to freeze protocol');

      const recRes = createManualRecord(container, project.id, {
        title: 'Stale Study Test', authors: 'Author S', year: '2026', venue: 'J', abstract: 'Abs',
      });
      if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create record');

      const runRes = await startStage1Run(container, project.id, {
        protocolVersionId: frozen.value.id, stage: 'STAGE_1', runKind: 'PILOT',
        provider: 'MOCK', modelId: 'mock-stage1-v2', thinkingLevel: 'LOW',
        serviceTier: 'standard', concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, targetScope: 'ALL_CANONICAL',
      });
      if (!runRes.ok) throw new Error('Failed to start run');
      const run = runRes.value;

      // Claim the queued job with claimedAt = nowIso
      const claimedJob = container.screening.claimNextQueuedJob(project.id, run.id, nowIso, 'worker-1');
      expect(claimedJob).not.toBeNull();
      expect(claimedJob?.status).toBe('RUNNING');

      const res0 = recoverStaleJobsAndRequests(container);
      expect(res0.resetJobs).toBe(0);

      const fakeNowMs = Date.now() + STALE_TIMEOUT_STANDARD_MS + 60_000;
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(fakeNowMs);
      try {
        const res1 = recoverStaleJobsAndRequests(container);
        expect(res1.resetJobs).toBe(1);

        const recoveredJobs = container.screening.listJobsByRun(project.id, run.id);
        expect(recoveredJobs[0]?.status).toBe('QUEUED');
      } finally {
        vi.useRealTimers();
      }
    } finally {
      container.close();
    }
  });
});
