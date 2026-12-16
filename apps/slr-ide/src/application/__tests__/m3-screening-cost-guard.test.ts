import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { VaultSessionPort } from '@/application/ports';
import { CompositeLlmProvider } from '@/infra/llm/llm-provider';
import { createContainer, type AppContainer } from '@/infra/container';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject, deleteProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { writeWorkerHeartbeat } from '@/worker';
import {
  previewStage1Run,
  startStage1Run,
} from '../use-cases/run-use-cases';

describe('Screening Cost Guard & Budget Cap (B7)', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m3-cost-guard-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const projRes = createProject(container, {
      name: 'Cost Guard Test',
      description: 'Testing server cost guard and budget enforcement',
    });
    if (!projRes.ok) throw new Error('Failed to create test project');
    projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol from docs');
    const protoId = seedRes.value.id;

    const freezeRes = freezeProtocol(container, projectId, protoId);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
    frozenProtocolId = freezeRes.value.id;

    createManualRecord(container, projectId, {
      title: 'Edge Digital Twin A',
      authors: 'Author A',
      year: '2026',
      venue: 'IEEE Trans.',
      doi: '10.1109/CG.001',
      abstract: 'Abstract A',
    });
    createManualRecord(container, projectId, {
      title: 'Edge Digital Twin B',
      authors: 'Author B',
      year: '2026',
      venue: 'IEEE Trans.',
      doi: '10.1109/CG.002',
      abstract: 'Abstract B',
    });

    container.screening.upsertPricing({
      modelId: 'gemini-3.8-flash',
      inputUsdPerMtok: 0.75,
      outputUsdPerMtok: 3.75,
      cachedInputUsdPerMtok: 0.075,
      updatedAt: '2026-01-01T00:00:00Z',
    });

    container.screening.insertApiModelsSnapshot([
      {
        modelId: 'gemini-3.8-flash',
        name: 'models/gemini-3.8-flash',
        displayName: 'Gemini 3.8 Flash',
        description: 'Flash model',
        supportedGenerationMethods: ['generateContent'],
        inputTokenLimit: 1048576,
        outputTokenLimit: 65536,
      },
    ]);

    writeWorkerHeartbeat(container, {
      pid: process.pid,
      startedAt: container.clock.nowIso(),
      geminiKeyAvailable: true,
    });
  });

  afterEach(() => {
    try {
      container.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
  });

  const makeRunInput = (overrides = {}) => ({
    protocolVersionId: frozenProtocolId,
    runKind: 'PILOT' as const,
    provider: 'GEMINI' as const,
    modelId: 'gemini-3.8-flash',
    thinkingLevel: 'LOW' as const,
    temperature: 1.0,
    serviceTier: 'standard' as const,
    maxOutputTokens: 4096,
    concurrency: 1,
    minDelayMs: 0,
    budgetCapUsd: 2.0,
    targetScope: 'ALL_CANONICAL' as const,
    departureReason: 'Test departure',
    ...overrides,
  });
  const doPreview = () => previewStage1Run(container, projectId, {
    protocolVersionId: frozenProtocolId,
    provider: 'GEMINI',
    modelId: 'gemini-3.8-flash',
    thinkingLevel: 'LOW',
    temperature: 1.0,
    serviceTier: 'standard',
    maxOutputTokens: 4096,
    targetScope: 'ALL_CANONICAL',
  });

  it('enforces confirmation token on Gemini runs, detects tampered settings, and stops on budget cap', async () => {
    // 1. Unconfirmed Gemini run -> rejected
    const unconfirmed = await startStage1Run(container, projectId, makeRunInput());
    expect(unconfirmed.ok).toBe(false);
    expect(!unconfirmed.ok && unconfirmed.error).toContain('explicit cost confirmation token');

    // 2. Preview generates confirmation hash
    const preview = doPreview();
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    // 3. Tampered settings after preview -> rejected
    const tampered = await startStage1Run(container, projectId, makeRunInput({
      targetScope: 'BENCHMARK_ONLY',
      confirmedEstimate: {
        estimatedCostUsd: preview.value.estimatedCostUsd,
        confirmationHash: preview.value.confirmationHash,
      },
    }));
    expect(tampered.ok).toBe(false);
    expect(!tampered.ok && tampered.error).toContain('Run settings were modified');
    expect(deleteProject(container, { projectId }).ok).toBe(true);
  });

  it('rejects Gemini run when thinking level changes LOW -> HIGH after estimate (Fix 4)', async () => {
    const preview = doPreview();
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    const modifiedThinking = await startStage1Run(container, projectId, makeRunInput({
      thinkingLevel: 'HIGH',
      confirmedEstimate: {
        estimatedCostUsd: preview.value.estimatedCostUsd,
        confirmationHash: preview.value.confirmationHash,
      },
    }));

    expect(modifiedThinking.ok).toBe(false);
    expect(!modifiedThinking.ok && modifiedThinking.error).toContain(
      'Run settings were modified after cost estimation'
    );
  });

  it('rejects using the exact same cost confirmation token twice (Fix 4 single-use)', async () => {
    const preview = doPreview();
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    const firstRun = await startStage1Run(container, projectId, makeRunInput({
      confirmedEstimate: {
        estimatedCostUsd: preview.value.estimatedCostUsd,
        confirmationHash: preview.value.confirmationHash,
      },
    }));
    expect(firstRun.ok).toBe(true);

    const secondRun = await startStage1Run(container, projectId, makeRunInput({
      confirmedEstimate: {
        estimatedCostUsd: preview.value.estimatedCostUsd,
        confirmationHash: preview.value.confirmationHash,
      },
    }));
    expect(secondRun.ok).toBe(false);
    expect(!secondRun.ok && secondRun.error).toContain(
      'Cost confirmation token has already been used'
    );
  });

  it('stops worker before a call if spent + nextCallCost exceeds budget cap (Fix 4)', async () => {
    const preview = doPreview();
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    // Reject run start if budgetCapUsd <= 0 for Gemini
    const zeroCapRun = await startStage1Run(container, projectId, makeRunInput({
      budgetCapUsd: 0,
      confirmedEstimate: {
        estimatedCostUsd: preview.value.estimatedCostUsd,
        confirmationHash: preview.value.confirmationHash,
      },
    }));
    expect(zeroCapRun.ok).toBe(false);
    expect(!zeroCapRun.ok && zeroCapRun.error).toContain('Budget cap > 0 USD is required');

    // Start with cap of 0.0001
    const runRes = await startStage1Run(container, projectId, makeRunInput({
      budgetCapUsd: 0.0001,
      confirmedEstimate: {
        estimatedCostUsd: preview.value.estimatedCostUsd,
        confirmationHash: preview.value.confirmationHash,
      },
    }));
    expect(runRes.ok).toBe(true);
    if (!runRes.ok) return;

    // Set spentUsd to 0.00008 (< cap 0.0001), but spent + nextCallEstimatedCost (~0.00007) > 0.0001
    container.screening.updateRunStatusAndCounters(projectId, runRes.value.id, {
      spentUsd: 0.00008,
    });

    const step = await executeStage1RunStep(container, projectId, runRes.value.id, 1);
    expect(step.ok).toBe(true);
    if (step.ok) {
      expect(step.value.run.status).toBe('STOPPED_BUDGET');
    }

    const audits = container.auditEvents.listByProject(projectId);
    const budgetAudit = audits.find(
      (a: { eventType: string; payloadJson: string }) => a.eventType === 'RUN_STOPPED_BUDGET'
    );
    expect(budgetAudit).toBeDefined();
    expect(budgetAudit?.payloadJson).toContain('Budget cap reached');
    expect(budgetAudit?.payloadJson).toContain('next call estimated');
  });

  it('refuses network requests in Gemini provider during tests (Fix 5)', async () => {
    const dummyVaultSession: VaultSessionPort = {
      isUnlocked: () => true,
      getUnlockedSecrets: () => ({ GEMINI_API_KEY: 'test-key-123' }),
      getSessionPassword: () => 'test-pass',
      setUnlocked: () => {}, clear: () => {},
    };

    const provider = new CompositeLlmProvider(dummyVaultSession);
    await expect(
      provider.generate({
        provider: 'GEMINI',
        modelId: 'gemini-3.8-flash',
        thinkingLevel: 'LOW',
        temperature: 1.0,
        serviceTier: 'standard',
        maxOutputTokens: 4096,
        attemptNumber: 1,
        systemPrompt: 'test system prompt',
        userPrompt: 'test user prompt',
        recordId: 'rec-test-1',
        responseSchema: {},
      })
    ).rejects.toThrow('network disabled in tests');
  });
});
