import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import { writeWorkerHeartbeat } from '@/worker';
import {
  previewStage1Run,
  startStage1Run,
} from '../use-cases/run-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';

async function setupTestProject() {
  const container = await createContainer({ dbPath: ':memory:' });
  const projRes = createProject(container, {
    name: 'M4.1.2 Usage and Calibration Project',
    description: 'Testing missing usage warning and output token calibration',
  });
  if (!projRes.ok) throw new Error('Failed to create test project');
  const projectId = projRes.value.id;

  const seedRes = seedProtocolFromDocs(container, projectId);
  if (!seedRes.ok) throw new Error('Failed to seed protocol');
  const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
  if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
  const protocolVersionId = freezeRes.value.id;

  container.screening.insertApiModelsSnapshot([{
    modelId: 'gemini-3.8-flash', name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash',
    description: 'Flash model', supportedGenerationMethods: ['generateContent', 'countTokens'],
    inputTokenLimit: 1048576, outputTokenLimit: 65536,
  }]);

  writeWorkerHeartbeat(container, { pid: 1234, startedAt: container.clock.nowIso(), geminiKeyAvailable: true });

  return { container, projectId, protocolVersionId };
}

describe('M4.1.2 Application - Missing Usage and Output Calibration', () => {
  it('records USAGE_MISSING warning and prices from counted input + allowances when LLM response omits usage', async () => {
    const { container, projectId, protocolVersionId } = await setupTestProject();

    createManualRecord(container, projectId, {
      title: 'A paper for missing usage test',
      authors: 'Author Test',
      year: '2026',
      doi: '10.1000/missing-usage',
      abstract: 'Sample abstract',
    });

    const mockLlmNoUsage = {
      generate: async () => ({
        status: 'completed' as const,
        inputTokens: 0,
        outputTokens: 0,
        thinkingTokens: 0,
        cachedTokens: 0,
        rawResponseText: JSON.stringify({
          criteria: {
            EC1: { reasoning: 'Not violated', status: 'NOT_VIOLATED', quote: '' },
            EC2: { reasoning: 'Not violated', status: 'NOT_VIOLATED', quote: '' },
            EC3: { reasoning: 'Not violated', status: 'NOT_VIOLATED', quote: '' },
          },
          twin_label: 'DT_SELF',
          abstract_missing: false,
          confidence: 'HIGH',
        }),
        durationMs: 50,
      }),
    };

    const depsWithMock = {
      ...container,
      sleep: async () => {},
      llmProvider: mockLlmNoUsage,
    };

    const previewRes = previewStage1Run(depsWithMock, projectId, {
      protocolVersionId,
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW',
      temperature: 0,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(previewRes.ok).toBe(true);
    if (!previewRes.ok) return;

    const startRes = await startStage1Run(depsWithMock, projectId, {
      protocolVersionId,
      runKind: 'PRODUCTION',
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW',
      temperature: 0,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      targetScope: 'ALL_UNSCREENED',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      departureReason: 'Test departure',
      confirmedEstimate: {
        estimatedCostUsd: previewRes.value.estimatedCostUsd,
        confirmationHash: previewRes.value.confirmationHash!,
      },
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;

    const stepRes = await executeStage1RunStep(depsWithMock, projectId, startRes.value.id, 1);
    expect(stepRes.ok).toBe(true);

    const calls = depsWithMock.screening.listLlmCallsByRun(projectId, startRes.value.id);
    expect(calls.length).toBe(1);
    const call = calls[0]!;
    expect(call.warning).toBe('USAGE_MISSING');
    expect(call.costUsd).toBeGreaterThan(0);

    container.close();
  });

  it('calibrates pause only on output + thinking tokens, not on high input tokens', async () => {
    const { container, projectId, protocolVersionId } = await setupTestProject();

    for (let i = 0; i < 11; i++) {
      createManualRecord(container, projectId, {
        title: `Paper ${i} for output calibration test`,
        authors: 'Author',
        year: '2026',
        doi: `10.1234/out-cal-${i}`,
        abstract: 'Abstract content',
      });
    }

    const mockHighInputLlm = {
      generate: async () => ({
        status: 'completed' as const,
        inputTokens: 100_000,
        outputTokens: 50,
        thinkingTokens: 10,
        cachedTokens: 0,
        rawResponseText: JSON.stringify({
          criteria: {
            EC1: { reasoning: 'Not violated', status: 'NOT_VIOLATED', quote: '' },
            EC2: { reasoning: 'Not violated', status: 'NOT_VIOLATED', quote: '' },
            EC3: { reasoning: 'Not violated', status: 'NOT_VIOLATED', quote: '' },
          },
          twin_label: 'DT_SELF',
          abstract_missing: false,
          confidence: 'HIGH',
        }),
        durationMs: 40,
        usageJson: JSON.stringify({ promptTokens: 100_000, candidatesTokenCount: 60 }),
      }),
    };

    const depsHighInput = {
      ...container,
      llmProvider: mockHighInputLlm,
    };

    const startRes = await startStage1Run(depsHighInput, projectId, {
      protocolVersionId,
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      targetScope: 'ALL_UNSCREENED',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 100,
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;

    const stepRes = await executeStage1RunStep(depsHighInput, projectId, startRes.value.id, 10);
    expect(stepRes.ok).toBe(true);
    if (!stepRes.ok) return;

    expect(stepRes.value.run.status).toBe('RUNNING');

    container.close();
  });
});
