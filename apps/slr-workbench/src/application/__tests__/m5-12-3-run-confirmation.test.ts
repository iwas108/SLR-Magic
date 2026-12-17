import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import {
  seedProtocolFromDocs,
  freezeProtocol,
  createDraftFromParent,
  updateProtocolDraft,
} from '../use-cases/protocol-use-cases';
import { previewStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import { buildCanonicalRunSettings, computeRunConfirmationHash } from '../use-cases/run-cost-guard';
import { drawStage2Pilot } from '../use-cases/stage2-pilot-helper';
import { setupRecordsWithFiles, setupStage2ReferenceDecisions } from './m5-3-stage2-setup';

function unwrap<T>(res: { ok: boolean; value?: T; error?: unknown }): T {
  if (!res.ok || res.value === undefined) {
    throw new Error(`Unwrap failed: ${JSON.stringify(res)}`);
  }
  return res.value;
}

describe('M5.12.3 Application - Run Cost Confirmation Token Parity', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m512-3-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    container.screening.insertApiModelsSnapshot([
      {
        modelId: 'gemini-3.8-flash',
        name: 'models/gemini-3.8-flash',
        displayName: 'Gemini 3.8 Flash',
        description: 'Fast multimodal model',
        inputTokenLimit: 1048576,
        outputTokenLimit: 8192,
        supportedGenerationMethods: ['generateContent'],
      },
    ]);
  });

  afterEach(() => {
    container?.close();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch { /* ignore */ }
  });

  it('preview -> start with persisted pilot sample unchanged succeeds on v1.2.0, even with past pilot usage', async () => {
    const project = unwrap(createProject(container, { name: 'Confirmation Parity Project' }));
    const seed = unwrap(seedProtocolFromDocs(container, project.id));
    const v100 = unwrap(freezeProtocol(container, project.id, seed.id));

    const draft110 = unwrap(
      createDraftFromParent(container, project.id, v100.id, {
        bumpKind: 'minor',
        changeNote: 'Baseline v1.1.0',
      })
    );
    const v110 = unwrap(freezeProtocol(container, project.id, draft110.id));

    // Setup 60 records with files and Stage 1 inclusion decisions
    const records = setupRecordsWithFiles(container, project.id, 60);
    setupStage2ReferenceDecisions(container, project.id, records, 20);

    // Draw Stage 2 pilot sample
    const draw = unwrap(
      drawStage2Pilot(container, project.id, {
        seed: 'pilot-parity-seed',
        overrideReason: 'Testing pilot parity',
      })
    );
    expect(draw.sample.targetSize).toBe(60);

    // Execute Stage 2 pilot run on v1.1.0 (creates past usage stats for Stage 2)
    const run110 = unwrap(
      await startStage1Run(container, project.id, {
        protocolVersionId: v110.id,
        stage: 'STAGE_2',
        runKind: 'PILOT',
        provider: 'MOCK',
        modelId: 'mock-stage2',
        thinkingLevel: 'LOW',
        concurrency: 1,
        minDelayMs: 0,
        budgetCapUsd: 10,
        targetScope: 'STAGE2_PILOT_82',
      })
    );
    expect(run110.sampleId).toBe(draw.sample.id);

    // Insert 20 completed LLM calls for Stage 2 so past usage measures 520 tokens/page (5200 tokens / 10 pages)
    const jobs = container.screening.listJobsByRun(project.id, run110.id);
    const nowIso = new Date().toISOString();
    for (let i = 1; i <= 20; i++) {
      const rec = records[i - 1]!;
      const job = jobs[i - 1] ?? jobs[0]!;
      container.screening.insertLlmCall(project.id, {
        id: `call-pilot-${i}`, projectId: project.id, runId: run110.id,
        jobId: job.id, recordId: rec.id,
        provider: 'GEMINI', attemptNumber: 1, modelId: 'gemini-3.8-flash',
        thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null,
        interactionId: `int-${i}`, serviceTier: 'standard', temperature: 0.2, maxOutputTokens: 4096,
        inputMethod: 'inline', pdfSha256: `sha-${rec.id}`, fileUri: null, requestHash: `hash-${i}`,
        rawResponseText: '{}', rawRequestJson: '{}', inputTokens: 5200, outputTokens: 350,
        thinkingTokens: 0, cachedTokens: 0, usageJson: '{"total_input_tokens": 5200}',
        costUsd: 0.005, warning: null, durationMs: 1200, sdkVersion: '2.30.0', createdAt: nowIso,
      });
    }

    // Create v1.2.0 with revised Stage 2 prompt
    const draft120 = unwrap(
      createDraftFromParent(container, project.id, v110.id, {
        bumpKind: 'minor',
        changeNote: 'Stage 2 prompt revised for v1.2.0',
      })
    );
    unwrap(
      updateProtocolDraft(container, project.id, draft120.id, {
        prompts: {
          ...draft120.prompts,
          stage2: {
            systemPrompt: `${v110.prompts.stage2.systemPrompt}\nExtra guidelines.`,
            userPrompt: v110.prompts.stage2.userPrompt,
          },
        },
      })
    );
    const v120 = unwrap(freezeProtocol(container, project.id, draft120.id));

    // Ensure worker heartbeat is active for Gemini checks
    const heartbeat = {
      pid: 1234,
      status: 'IDLE' as const,
      startedAt: nowIso,
      lastBeatAt: nowIso,
      activeRunId: null,
      activeJobId: null,
      geminiKeyAvailable: true,
    };
    container.appSettings.set('worker.heartbeat', heartbeat, nowIso);

    // Preview Stage 2 run on v1.2.0 with persisted pilot sample
    const previewRes = await previewStage1Run(container, project.id, {
      protocolVersionId: v120.id,
      stage: 'STAGE_2',
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW',
      temperature: 0.2,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      targetScope: 'STAGE2_PILOT_82',
    });
    expect(previewRes.ok).toBe(true);
    const preview = unwrap(previewRes);
    expect(preview.confirmationHash).toBeDefined();
    // Measured tokens per page from past usage is 520
    expect(preview.assumedPdfTokensPerPage).toBe(520);

    // Start Stage 2 run with exact same parameters unchanged -> MUST SUCCEED
    const startRes = await startStage1Run(container, project.id, {
      protocolVersionId: v120.id,
      stage: 'STAGE_2',
      runKind: 'PILOT',
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW',
      temperature: 0.2,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      targetScope: 'STAGE2_PILOT_82',
      departureReason: 'Pilot run test settings',
      confirmedEstimate: {
        estimatedCostUsd: preview.estimatedCostUsd,
        confirmationHash: preview.confirmationHash!,
      },
    });
    if (!startRes.ok) throw new Error(JSON.stringify(startRes));
    expect(startRes.ok).toBe(true);
    const startedRun = unwrap(startRes);
    expect(startedRun.stage).toBe('STAGE_2');
    expect(startedRun.sampleId).toBe(draw.sample.id);
  });

  it('fails with confirmation mismatch error when any setting is modified after preview', async () => {
    const project = unwrap(createProject(container, { name: 'Modification Detection Project' }));
    const seed = unwrap(seedProtocolFromDocs(container, project.id));
    const v100 = unwrap(freezeProtocol(container, project.id, seed.id));

    const nowIso = new Date().toISOString();
    container.appSettings.set('worker.heartbeat', {
      online: true,
      lastHeartbeatAt: Date.now(),
      geminiKeyAvailable: true,
    }, nowIso);

    const previewRes = await previewStage1Run(container, project.id, {
      protocolVersionId: v100.id,
      stage: 'STAGE_1',
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW',
      temperature: 0.2,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      targetScope: 'ALL_UNSCREENED',
    });
    const preview = unwrap(previewRes);

    const baseStart = {
      protocolVersionId: v100.id,
      stage: 'STAGE_1' as const,
      runKind: 'PRODUCTION' as const,
      provider: 'GEMINI' as const,
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW' as const,
      temperature: 0.2,
      serviceTier: 'standard' as const,
      maxOutputTokens: 4096,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      targetScope: 'ALL_UNSCREENED' as const,
      departureReason: 'Testing departures',
      confirmedEstimate: {
        estimatedCostUsd: preview.estimatedCostUsd,
        confirmationHash: preview.confirmationHash!,
      },
    };

    const cases = [
      { name: 'temperature', patch: { temperature: 0.8 } },
      { name: 'serviceTier', patch: { serviceTier: 'flex' as const } },
      { name: 'maxOutputTokens', patch: { maxOutputTokens: 2048 } },
      { name: 'thinkingLevel', patch: { thinkingLevel: 'HIGH' as const } },
      { name: 'estimatedCostUsd', patch: { confirmedEstimate: { estimatedCostUsd: 99.99, confirmationHash: preview.confirmationHash! } } },
    ];
    for (const c of cases) {
      const res = await startStage1Run(container, project.id, { ...baseStart, ...c.patch });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain('Run settings were modified after cost estimation');
      }
    }
  });

  it('buildCanonicalRunSettings normalizes parameters and produces identical hash at preview and start', () => {
    const projectId = 'proj-canonical-test';
    const spec = container.screening.findModelSpec('gemini-3.8-flash');
    const prices = container.screening.findModelPrices('gemini-3.8-flash');
    const activePrice = prices[0] ?? null;

    const settings = buildCanonicalRunSettings({
      deps: container,
      projectId,
      protocolVersionId: 'pv-canonical-1',
      stage: 'STAGE_2',
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW',
      temperature: 0.1,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      spec,
      activePrice,
      recordIds: ['rec-b', 'rec-a', 'rec-c'],
      promptSha256: 'prompt-sha',
      schemaSha256: 'schema-sha',
      estimatedCostUsd: 0.123456,
    });

    const hash1 = computeRunConfirmationHash(settings);
    // Hash again with shuffled recordIds order: sorting ensures deterministic equality
    const hash2 = computeRunConfirmationHash({
      ...settings,
      recordIds: ['rec-c', 'rec-b', 'rec-a'],
    });
    expect(hash1).toBe(hash2);
  });
});
