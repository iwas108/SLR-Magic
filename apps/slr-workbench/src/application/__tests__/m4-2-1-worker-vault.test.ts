import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { previewStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { writeWorkerHeartbeat } from '@/worker';
import { evaluateRetryDecision } from '@/domain/screening/retry-policy';
import type { LlmGenerateResponse, LlmProviderPort } from '../ports';
import { GEMINI_TEMPERATURE } from '@/domain/screening/types';

describe('M4.2.1: Worker Key & Vault Locked Handling', () => {
  async function setupProject() {
    const container = await createContainer({ dbPath: ':memory:' });
    container.vaultSession.setUnlocked('pass', { GEMINI_API_KEY: 'test-secret-key-12345' });

    container.screening.insertApiModelsSnapshot([
      { modelId: 'gemini-3.8-flash', name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', description: 'Flash model', supportedGenerationMethods: ['generateContent', 'countTokens'], inputTokenLimit: 1048576, outputTokenLimit: 65536 },
    ]);

    const projRes = createProject(container, { name: 'M4.2.1 Test Project' });
    if (!projRes.ok) throw new Error('project create failed');
    const projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('seed failed');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('freeze failed');
    const protocolId = freezeRes.value.id;

    createManualRecord(container, projectId, {
      title: 'Digital Twin Robotics Study',
      abstract: 'A paper on twin robotics for testing.',
    });

    return { container, projectId, protocolId };
  }

  it('1. Worker heartbeat reports geminiKeyAvailable correctly based on unlocked secrets', async () => {
    const container = await createContainer({ dbPath: ':memory:' });

    // Without unlocked vault -> geminiKeyAvailable: false
    const beatWithoutKey = writeWorkerHeartbeat(container, {
      pid: 1234,
      startedAt: container.clock.nowIso(),
    });
    expect(beatWithoutKey.geminiKeyAvailable).toBe(false);

    // With unlocked secrets over IPC -> geminiKeyAvailable: true
    container.vaultSession.setUnlocked('ipc', { GEMINI_API_KEY: 'secret-gemini-key' });
    const beatWithKey = writeWorkerHeartbeat(container, {
      pid: 1234,
      startedAt: container.clock.nowIso(),
    });
    expect(beatWithKey.geminiKeyAvailable).toBe(true);

    container.close();
  });

  it('2. Gemini run start is refused when worker is offline or has no key, but preview succeeds', async () => {
    const { container, projectId, protocolId } = await setupProject();

    // Preview succeeds without worker
    const preview = previewStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH',
      serviceTier: 'flex',
      temperature: 1.0,
      maxOutputTokens: 16384,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    const runInput = {
      stage: 'STAGE_1' as const, protocolVersionId: protocolId, runKind: 'PILOT' as const, provider: 'GEMINI' as const,
      modelId: 'gemini-3.8-flash', thinkingLevel: 'HIGH' as const, serviceTier: 'flex' as const, temperature: 1.0,
      maxOutputTokens: 16384, concurrency: 1, minDelayMs: 0, budgetCapUsd: 1.0, targetScope: 'ALL_UNSCREENED' as const,
      confirmedEstimate: { estimatedCostUsd: preview.value.estimatedCostUsd, confirmationHash: preview.value.confirmationHash ?? '' },
    };

    // Start without worker heartbeat -> refused
    const startWithoutWorker = await startStage1Run(container, projectId, runInput);
    expect(startWithoutWorker.ok).toBe(false);
    if (!startWithoutWorker.ok) {
      expect(startWithoutWorker.error).toContain('The worker has no Gemini key: unlock the vault, then restart the worker from the top bar');
    }

    // Worker online but no key -> refused
    writeWorkerHeartbeat(container, { pid: 2222, startedAt: container.clock.nowIso(), geminiKeyAvailable: false });
    const startNoKey = await startStage1Run(container, projectId, runInput);
    expect(startNoKey.ok).toBe(false);
    if (!startNoKey.ok) {
      expect(startNoKey.error).toContain('The worker has no Gemini key: unlock the vault, then restart the worker from the top bar');
    }

    // Worker online with key -> allowed
    writeWorkerHeartbeat(container, { pid: 2222, startedAt: container.clock.nowIso(), geminiKeyAvailable: true });
    const startWithKey = await startStage1Run(container, projectId, runInput);
    expect(startWithKey.ok).toBe(true);

    container.close();
  });

  it('3. VAULT_LOCKED pauses the run, leaves job QUEUED with 0 attempts, and writes status not_sent', async () => {
    const { container, projectId, protocolId } = await setupProject();

    // Start worker with key
    writeWorkerHeartbeat(container, { pid: 3333, startedAt: container.clock.nowIso(), geminiKeyAvailable: true });

    const preview = previewStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      targetScope: 'ALL_UNSCREENED',
    });
    if (!preview.ok) return;

    const runRes = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(runRes.ok).toBe(true);
    if (!runRes.ok) return;

    // Provider throws/returns VAULT_LOCKED
    const vaultLockedProvider: LlmProviderPort = {
      async generate(): Promise<LlmGenerateResponse> {
        return {
          status: 'not_sent',
          errorCode: 'VAULT_LOCKED',
          errorMessage: 'Worker has no Gemini key (vault locked)',
          retryable: false,
          rawResponseText: '',
          inputTokens: 0,
          outputTokens: 0,
          thinkingTokens: 0,
          durationMs: 0,
        };
      },
      async listApiModels() { return []; },
    };

    const execContainer = { ...container, llmProvider: vaultLockedProvider };
    await executeStage1RunStep(execContainer, projectId, runRes.value.id, 5);

    // Run is PAUSED
    const pausedRun = container.screening.findRunById(projectId, runRes.value.id);
    expect(pausedRun?.status).toBe('PAUSED');

    // Job is QUEUED with 0 attempts
    const jobs = container.screening.listJobsByRun(projectId, runRes.value.id);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.status).toBe('QUEUED');
    expect(jobs[0]?.attempts).toBe(0);
    expect(jobs[0]?.lastError).toBe('Worker has no Gemini key (vault locked)');

    // llm_calls has status not_sent and errorCode VAULT_LOCKED (never 500)
    const calls = container.screening.listLlmCallsByRun(projectId, runRes.value.id);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.status).toBe('not_sent');
    expect(calls[0]?.errorCode).toBe('VAULT_LOCKED');
    expect(calls[0]?.errorCode).not.toBe('500');

    // Audit event RUN_PAUSED_VAULT_LOCKED exists
    const events = container.auditEvents.listByProject(projectId);
    const pauseEvent = events.find((e) => e.eventType === 'RUN_PAUSED_VAULT_LOCKED');
    expect(pauseEvent).toBeDefined();

    container.close();
  });

  it('4. Terminal message for error 500 is not "Flex capacity unavailable"', () => {
    // Attempt 3 on Flex with 500
    const decision500 = evaluateRetryDecision({
      attemptNumber: 3,
      maxAttempts: 3,
      errorCodeOrStatus: '500',
      serviceTier: 'flex',
    });
    expect(decision500.shouldRetry).toBe(false);
    expect(decision500.terminalReason).not.toContain('Flex capacity unavailable');
    expect(decision500.terminalReason).toContain('error 500');

    // Attempt 3 on Flex with 503 capacity error
    const decision503 = evaluateRetryDecision({
      attemptNumber: 3,
      maxAttempts: 3,
      errorCodeOrStatus: '503',
      serviceTier: 'flex',
    });
    expect(decision503.shouldRetry).toBe(false);
    expect(decision503.terminalReason).toBe('Flex capacity unavailable');
  });

  it('5. No secret appears in heartbeat, logs or llm_calls', async () => {
    const { container, projectId, protocolId } = await setupProject();
    const secretKey = 'test-secret-key-12345';

    writeWorkerHeartbeat(container, {
      pid: 4444,
      startedAt: container.clock.nowIso(),
      geminiKeyAvailable: true,
    });

    const storedBeat = container.appSettings.get<Record<string, unknown>>('worker.heartbeat');
    const beatJson = JSON.stringify(storedBeat);
    expect(beatJson).not.toContain(secretKey);

    const runRes = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    if (!runRes.ok) return;

    await executeStage1RunStep(container, projectId, runRes.value.id, 5);
    const calls = container.screening.listLlmCallsByRun(projectId, runRes.value.id);
    const callsJson = JSON.stringify(calls);
    expect(callsJson).not.toContain(secretKey);

    container.close();
  });

  it('6. GEMINI_TEMPERATURE domain constant is 1.0', () => {
    expect(GEMINI_TEMPERATURE).toBe(1.0);
  });
});
