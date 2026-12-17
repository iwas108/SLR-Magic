import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import { testGeminiConnection } from '../use-cases/gemini-connection-test';
import {
  getEffectiveProjectStageSettings,
  updateProjectStageSettings,
  listProjectStageSettingsHistory,
} from '../use-cases/stage-settings-use-cases';
import { previewStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { MockLlmProvider } from '../../../test-support/llm/mock-llm-provider';

describe('M4.1.5 - Model Specs Versioning, Connection Tiers & Stage Settings', () => {
  it('Item 2: refuses model without default thinking level in connection test as "needs data"', async () => {
    const container = await createContainer({ dbPath: ':memory:' });

    // Seed a model spec with no default thinking level and thinkingMode = 'levels'
    container.screening.upsertModelSpec({
      modelId: 'gemini-3.1-flash-lite',
      allowedThinkingLevels: null,
      defaultThinkingLevel: null,
      thinkingMode: 'levels',
      flexSupported: 'unknown',
      outputAllowanceTokens: 1000,
      thinkingAllowanceByLevel: {},
      sourceUrl: 'test',
      retrievedAt: '2026-10-22',
    });

    const res = await testGeminiConnection(container, 'gemini-3.1-flash-lite');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.stage).toBe('count');
      expect(res.error).toContain('has no default thinking level configured (needs data)');
    }

    const recent = container.screening.listRecentConnectionTests(1);
    expect(recent[0]?.status).toBe('error');
    expect(recent[0]?.errorCode).toBe('NEEDS_DATA');

    container.close();
  });

  it('Item 4 & 7: seeds gemini-4-argon, updates gemini-3.8-flash flex and cached prices, and versions model_specs edits', async () => {
    const container = await createContainer({ dbPath: ':memory:' });

    // M4.1.6: check gemini-3.8-flash version 1 unchanged, version 2 is latest
    const flashV1 = container.screening.findModelSpec('gemini-3.8-flash', 1);
    expect(flashV1).not.toBeNull();
    expect(flashV1?.version).toBe(1);
    expect(flashV1?.flexSupported).toBe('unknown');
    expect(flashV1?.sourceUrl).toBe('assumption, editable');

    const flashV2 = container.screening.findModelSpec('gemini-3.8-flash', 2);
    expect(flashV2).not.toBeNull();
    expect(flashV2?.version).toBe(2);
    expect(flashV2?.flexSupported).toBe('yes');
    expect(flashV2?.sourceUrl).toBe('Google pricing page, Flex section, retrieved 2026-10-22');
    expect(flashV2?.retrievedAt).toBe('2026-10-22');
    expect(flashV2?.createdAt).toBe('2026-10-22');

    const flashSpec = container.screening.findModelSpec('gemini-3.8-flash');
    expect(flashSpec).not.toBeNull();
    expect(flashSpec?.version).toBe(2);
    expect(flashSpec?.flexSupported).toBe('yes');

    // Check gemini-3.8-flash flex cached prices
    const flashPrices = container.screening.findModelPrices('gemini-3.8-flash');
    const flex2026 = flashPrices.find((p) => p.tier === 'flex' && p.effectiveFrom === '2026-10-21');
    expect(flex2026?.cachedInputUsdPerMtok).toBe(0.0375);
    const flex2027 = flashPrices.find((p) => p.tier === 'flex' && p.effectiveFrom === '2027-01-01');
    expect(flex2027?.cachedInputUsdPerMtok).toBe(0.075);

    // Check gemini-4-argon seeded
    const argonSpec = container.screening.findModelSpec('gemini-4-argon');
    expect(argonSpec).not.toBeNull();
    expect(argonSpec?.flexSupported).toBe('yes');
    expect(argonSpec?.defaultThinkingLevel).toBe('medium');

    const argonPrices = container.screening.findModelPrices('gemini-4-argon');
    expect(argonPrices.length).toBeGreaterThanOrEqual(4);
    const stdNov = argonPrices.find((p) => p.tier === 'standard' && p.effectiveFrom === '2026-10-22');
    expect(stdNov?.inputUsdPerMtok).toBe(2.0);
    expect(stdNov?.outputUsdPerMtok).toBe(10.0);
    expect(stdNov?.cachedInputUsdPerMtok).toBe(0.1);
    const stdDec = argonPrices.find((p) => p.tier === 'standard' && p.effectiveFrom === '2026-12-01');
    expect(stdDec?.inputUsdPerMtok).toBe(4.0);
    expect(stdDec?.outputUsdPerMtok).toBe(20.0);

    // Versioning test: update argon spec and verify version increments
    expect(argonSpec?.version).toBe(1);
    const updatedArgon = container.screening.upsertModelSpec({
      ...argonSpec!,
      outputAllowanceTokens: 4096,
      sourceUrl: 'Updated test allowance',
    });
    expect(updatedArgon.version).toBe(2);

    const latestArgon = container.screening.findModelSpec('gemini-4-argon');
    expect(latestArgon?.version).toBe(2);
    expect(latestArgon?.outputAllowanceTokens).toBe(4096);

    const v1Argon = container.screening.findModelSpec('gemini-4-argon', 1);
    expect(v1Argon?.version).toBe(1);
    expect(v1Argon?.outputAllowanceTokens).toBe(2048);

    const allArgonVersions = container.screening.listModelSpecVersions('gemini-4-argon');
    expect(allArgonVersions).toHaveLength(2);

    container.close();
  });

  it('Item 5: runs connection test with flex tier choice and records service_tier', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    container.vaultSession.setUnlocked('pass', { GEMINI_API_KEY: 'test-key' });

    let capturedTier: string | undefined;
    const mockLlm = new MockLlmProvider();
    const originalGenerate = mockLlm.generate.bind(mockLlm);
    mockLlm.generate = async (req) => {
      capturedTier = req.serviceTier;
      return originalGenerate(req);
    };

    const deps = { ...container, llmProvider: mockLlm };
    const res = await testGeminiConnection(deps, 'gemini-3.8-flash', 'flex');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(capturedTier).toBe('flex');
    expect(res.value.serviceTier).toBe('flex');

    const recent = container.screening.listRecentConnectionTests(1);
    expect(recent[0]?.serviceTier).toBe('flex');
    expect(recent[0]?.status).toBe('completed');

    container.close();
  });

  it('Item 6: manages stage group settings, preselection, output capping, and departure reason', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    container.vaultSession.setUnlocked('pass', { GEMINI_API_KEY: 'test-key' });

    const projRes = createProject(container, { name: 'Stage Settings Project' });
    if (!projRes.ok) throw new Error('project create failed');
    const projectId = projRes.value.id;

    // Default stage settings
    const s1Res = getEffectiveProjectStageSettings(container, projectId, 'STAGE_1');
    expect(s1Res.ok).toBe(true);
    if (!s1Res.ok) throw new Error(s1Res.error);
    expect(s1Res.value.modelId).toBe('gemini-3.8-flash');
    expect(s1Res.value.serviceTier).toBe('flex');
    expect(s1Res.value.thinkingLevel).toBe('HIGH');
    expect(s1Res.value.maxOutputTokens).toBe(16384);

    const s24Res = getEffectiveProjectStageSettings(container, projectId, 'STAGES_2_4');
    expect(s24Res.ok).toBe(true);
    if (!s24Res.ok) throw new Error(s24Res.error);
    expect(s24Res.value.modelId).toBe('gemini-4-argon');
    expect(s24Res.value.serviceTier).toBe('flex');
    expect(s24Res.value.thinkingLevel).toBe('HIGH');
    expect(s24Res.value.maxOutputTokens).toBe(32768);

    // Seed protocol and record
    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('seed failed');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('freeze failed');
    const protocolId = freezeRes.value.id;

    createManualRecord(container, projectId, {
      title: 'Digital Twin Robotics',
      abstract: 'A paper on twin robots.',
    });

    // Output token limit capping test
    container.screening.insertApiModelsSnapshot([
      {
        modelId: 'gemini-4-argon',
        name: 'models/gemini-4-argon',
        displayName: 'Gemini 4 Argon',
        description: 'Argon model',
        supportedGenerationMethods: ['generateContent', 'countTokens'],
        inputTokenLimit: 1048576,
        outputTokenLimit: 32768,
      },
      {
        modelId: 'gemini-3.8-flash',
        name: 'models/gemini-3.8-flash',
        displayName: 'Gemini 3.8 Flash',
        description: 'Flash model',
        supportedGenerationMethods: ['generateContent', 'countTokens'],
        inputTokenLimit: 1048576,
        outputTokenLimit: 65536,
      },
    ]);

    const cappedPreview = previewStage1Run(container, projectId, {
      stage: 'STAGE_2',
      protocolVersionId: protocolId,
      provider: 'MOCK',
      modelId: 'gemini-4-argon',
      thinkingLevel: 'HIGH',
      serviceTier: 'flex',
      maxOutputTokens: 65536, // Exceeds 32768
      targetScope: 'ALL_UNSCREENED',
    });
    expect(cappedPreview.ok).toBe(true);

    // Departure reason requirement test: start run with departed settings without reason -> fails
    const departedWithoutReason = await startStage1Run(container, projectId, {
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW', // Departed from HIGH
      serviceTier: 'standard', // Departed from flex
      maxOutputTokens: 4096, // Departed from 16384
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 1.0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(departedWithoutReason.ok).toBe(false);
    if (!departedWithoutReason.ok) {
      expect(departedWithoutReason.error).toContain('Departure from project stage settings requires a typed reason');
    }

    // Start with departure reason -> succeeds and records reason & versions
    const departedWithReason = await startStage1Run(container, projectId, {
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW',
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 1.0,
      targetScope: 'ALL_UNSCREENED',
      departureReason: 'Testing lower cost baseline on pilot',
    });
    expect(departedWithReason.ok).toBe(true);

    const runs = container.screening.listRuns(projectId);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.departureReason).toBe('Testing lower cost baseline on pilot');
    expect(runs[0]?.projectStageSettingsVersion).toBe(1);
    expect(runs[0]?.modelSpecVersion).toBeGreaterThanOrEqual(1);

    // Update project stage settings versioning
    const updateRes = updateProjectStageSettings(
      container,
      projectId,
      'STAGE_1',
      {
        modelId: 'gemini-4-argon',
        serviceTier: 'flex',
        thinkingLevel: 'HIGH',
        maxOutputTokens: 20000,
        changeReason: 'Upgrading stage 1 to Argon',
      },
      'researcher'
    );
    expect(updateRes.ok).toBe(true);
    if (!updateRes.ok) return;

    expect(updateRes.value.version).toBe(2);
    expect(updateRes.value.modelId).toBe('gemini-4-argon');

    const history = listProjectStageSettingsHistory(container, projectId, 'STAGE_1');
    expect(history).toHaveLength(2);
    expect(history[0]?.changeReason).toBe('Upgrading stage 1 to Argon');

    // Refuse maxOutputTokens above model limit (M4.1.9)
    const refusedLimit = updateProjectStageSettings(
      container,
      projectId,
      'STAGE_1',
      {
        modelId: 'gemini-4-argon',
        serviceTier: 'flex',
        thinkingLevel: 'HIGH',
        maxOutputTokens: 50000,
        changeReason: 'Setting above limit',
      },
      'researcher'
    );
    expect(refusedLimit.ok).toBe(false);
    if (!refusedLimit.ok) {
      expect(refusedLimit.error).toContain('Argon allows at most 32768 output tokens');
    }

    container.close();
  });
});
