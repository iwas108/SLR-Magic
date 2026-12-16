import { createContainer } from '@/infra/container';
import { MockBatchProvider } from '@/test-support/llm/mock-batch-provider';
import { generateUlid } from '@/domain/shared/ulid';
import { seedProtocolFromDocs, freezeProtocol } from '@/application/use-cases/protocol-use-cases';
import { initProjectStageSettings } from '@/application/use-cases/stage-settings-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import type { LlmProviderPort } from '@/application/ports';

let seq = 1;
export function testBatchUlid(): string {
  const bytes = new Uint8Array(10);
  bytes[0] = (seq >> 8) & 0xff;
  bytes[1] = seq & 0xff;
  seq++;
  return generateUlid(Date.now(), bytes);
}

export async function setupBatchTestEnv(options?: { readonly clockIso?: string }) {
  const mockBatch = new MockBatchProvider();
  const fakeLlm: LlmProviderPort = {
    async generate(req) {
      return {
        status: 'completed',
        rawResponseText: JSON.stringify({
          hardware_units: { status: 'NR', items: [] },
          runtime_measurements: { status: 'NR', items: [] },
          resource_budget: { status: 'NR', items: [] },
          models: { status: 'NR', items: [] },
          protocols: { status: 'NR', items: [] },
          physical_footprint: { status: 'NR', items: [] },
          trial_duration: { status: 'NR', value: '', unit: '', single_run: false, location: '', evidence_ids: [] },
          evidence: [],
        }),
        inputTokens: 500,
        outputTokens: 300,
        thinkingTokens: 100,
        cachedTokens: 0,
        durationMs: 25,
        streamed: Boolean(req.stream),
        segments: 1,
      };
    },
  };

  const container = await createContainer({
    dbPath: ':memory:',
    llmProvider: fakeLlm,
    batchLlmProvider: mockBatch,
  });

  if (options?.clockIso) {
    const fixedIso = options.clockIso;
    const fixedMs = Date.parse(fixedIso);
    (container as { clock: typeof container.clock }).clock = {
      nowIso: () => fixedIso,
      nowMs: () => fixedMs,
      randomBytes: container.clock.randomBytes,
    };
  }

  container.vaultSession.setUnlocked('test-pw', { GEMINI_API_KEY: 'test-fake-key' });
  container.appSettings.set(
    'worker.heartbeat',
    {
      pid: 1234,
      status: 'IDLE',
      startedAt: container.clock.nowIso(),
      lastBeatAt: container.clock.nowIso(),
      geminiKeyAvailable: true,
      activeRunId: null,
      activeJobId: null,
      inFlightCalls: 0,
    },
    container.clock.nowIso()
  );

  const project = {
    id: testBatchUlid(),
    name: 'M5.38 Batch Test Project',
    description: 'Batch API tests',
    createdAt: container.clock.nowIso(),
    updatedAt: container.clock.nowIso(),
  };
  container.projects.insert(project);
  initProjectStageSettings(container, project.id);

  container.screening.upsertModelSpec({
    modelId: 'gemini-4-argon',
    allowedThinkingLevels: ['low', 'medium', 'high'],
    defaultThinkingLevel: 'medium',
    thinkingMode: 'levels',
    flexSupported: 'yes',
    outputAllowanceTokens: 2000,
    streamingOutputTokenLimit: 65536,
    thinkingAllowanceByLevel: { low: 500, medium: 1500, high: 3000 },
    sourceUrl: 'https://ai.google.dev/gemini-api/docs/models',
    retrievedAt: '2026-11-23',
  });
  container.screening.insertApiModelsSnapshot([
    {
      name: 'models/gemini-4-argon',
      modelId: 'gemini-4-argon',
      displayName: 'Gemini 4 Argon',
      description: 'Gemini 4 Argon',
      inputTokenLimit: 1048576,
      outputTokenLimit: 65536,
      supportedGenerationMethods: ['generateContent'],
    },
  ]);
  for (const tier of ['standard', 'flex', 'batch'] as const) {
    const mult = tier === 'standard' ? 1 : 0.5;
    for (const [effectiveFrom, inRate, outRate] of [
      ['2026-10-21', 2.0, 10.0],
      ['2026-12-01', 4.0, 20.0],
    ] as const) {
      container.screening.upsertModelPrice({
        modelId: 'gemini-4-argon',
        tier,
        effectiveFrom,
        inputUsdPerMtok: inRate * mult,
        outputUsdPerMtok: outRate * mult,
        cachedInputUsdPerMtok: null,
        tier2ThresholdTokens: null,
        tier2InputUsdPerMtok: null,
        tier2OutputUsdPerMtok: null,
        tier2CachedInputUsdPerMtok: null,
        sourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
        retrievedAt: '2026-11-23',
      });
    }
  }

  const seeded = seedProtocolFromDocs(container, project.id);
  if (!seeded.ok) throw new Error('Failed to seed protocol');
  const frozen = freezeProtocol(container, project.id, seeded.value.id);
  if (!frozen.ok) throw new Error('Failed to freeze protocol');

  const rec1 = createManualRecord(container, project.id, {
    title: 'Digital Twin Edge Study 1',
    authors: 'Smith J',
    year: '2025',
    venue: 'IEEE IoT',
    abstract: 'Digital twin on edge gateway with latency measurements.',
  });
  const rec2 = createManualRecord(container, project.id, {
    title: 'Digital Twin Edge Study 2',
    authors: 'Doe A',
    year: '2025',
    venue: 'ACM',
    abstract: 'Edge digital twin for predictive maintenance.',
  });
  if (!rec1.ok || !rec2.ok) throw new Error('Failed to create manual records');

  return { container, mockBatch, project, protocol: frozen.value, rec1: rec1.value, rec2: rec2.value };
}
