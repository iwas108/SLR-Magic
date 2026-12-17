import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import {
  getEffectiveProjectStageSettings,
  updateProjectStageSettings,
} from '../use-cases/stage-settings-use-cases';
import { previewStage1Run, startStage1Run } from '../use-cases/run-use-cases';
import { GEMINI_TEMPERATURE } from '@/domain/screening/types';

describe('M4.2: New Run Form and Run Settings Validations', () => {
  async function setupProjectWithProtocol() {
    const container = await createContainer({ dbPath: ':memory:' });
    container.vaultSession.setUnlocked('pass', { GEMINI_API_KEY: 'test-key' });

    // Seed API models snapshot for model specs & limits
    container.screening.insertApiModelsSnapshot([
      { modelId: 'gemini-3.8-flash', name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', description: 'Flash model', supportedGenerationMethods: ['generateContent', 'countTokens'], inputTokenLimit: 1048576, outputTokenLimit: 65536 },
      { modelId: 'gemini-4-argon', name: 'models/gemini-4-argon', displayName: 'Gemini 4 Argon', description: 'Argon model', supportedGenerationMethods: ['generateContent', 'countTokens'], inputTokenLimit: 1048576, outputTokenLimit: 32768 },
    ]);

    const projRes = createProject(container, { name: 'M4.2 Test Project' });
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

  it('1. Gemini defaults come from stored settings, and a change in settings is reflected', async () => {
    const { container, projectId } = await setupProjectWithProtocol();

    // Stored settings version 1
    const s1SettingsRes = getEffectiveProjectStageSettings(container, projectId, 'STAGE_1');
    expect(s1SettingsRes.ok).toBe(true);
    if (!s1SettingsRes.ok) return;
    expect(s1SettingsRes.value.modelId).toBe('gemini-3.8-flash');
    expect(s1SettingsRes.value.serviceTier).toBe('flex');
    expect(s1SettingsRes.value.thinkingLevel).toBe('HIGH');
    expect(s1SettingsRes.value.maxOutputTokens).toBe(16384);
    expect(s1SettingsRes.value.version).toBe(1);

    // Update settings to version 2
    const updateRes = updateProjectStageSettings(
      container,
      projectId,
      'STAGE_1',
      {
        modelId: 'gemini-3.8-flash',
        serviceTier: 'standard',
        thinkingLevel: 'LOW',
        maxOutputTokens: 8192,
        changeReason: 'Changed default to standard tier and low thinking',
      },
      'researcher'
    );
    expect(updateRes.ok).toBe(true);
    if (!updateRes.ok) return;
    expect(updateRes.value.version).toBe(2);

    const refetched = getEffectiveProjectStageSettings(container, projectId, 'STAGE_1');
    expect(refetched.ok).toBe(true);
    if (!refetched.ok) return;
    expect(refetched.value.serviceTier).toBe('standard');
    expect(refetched.value.thinkingLevel).toBe('LOW');
    expect(refetched.value.maxOutputTokens).toBe(8192);

    container.close();
  });

  it('2. GEMINI_TEMPERATURE is 1.0 by default in domain', () => {
    expect(GEMINI_TEMPERATURE).toBe(1.0);
  });

  it('3. An empty/undefined/non-numeric temperature is refused for Gemini runs', async () => {
    const { container, projectId, protocolId } = await setupProjectWithProtocol();

    const previewWithoutTemp = previewStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH',
      serviceTier: 'flex',
      temperature: undefined as unknown as number,
      maxOutputTokens: 16384,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(previewWithoutTemp.ok).toBe(false);
    if (!previewWithoutTemp.ok) {
      expect(previewWithoutTemp.error).toContain('Temperature is required for Gemini runs.');
    }

    const startWithoutTemp = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH',
      serviceTier: 'flex',
      temperature: NaN,
      maxOutputTokens: 16384,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 1.0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(startWithoutTemp.ok).toBe(false);
    if (!startWithoutTemp.ok) {
      expect(startWithoutTemp.error).toContain('Temperature is required for Gemini runs.');
    }

    container.close();
  });

  it('4. Temperature departure (e.g. 0.5) requires a departure reason', async () => {
    const { container, projectId, protocolId } = await setupProjectWithProtocol();

    // Start with temperature 0.5 without departure reason -> refused
    const departedWithoutReason = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH',
      serviceTier: 'flex',
      maxOutputTokens: 16384,
      temperature: 0.5, // Departed from GEMINI_TEMPERATURE (1.0)
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 1.0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(departedWithoutReason.ok).toBe(false);
    if (!departedWithoutReason.ok) {
      expect(departedWithoutReason.error).toContain('Departure from project stage settings requires a typed reason.');
    }

    // Start with temperature 0.5 WITH departure reason -> allowed
    const departedWithReason = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH',
      serviceTier: 'flex',
      maxOutputTokens: 16384,
      temperature: 0.5,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 1.0,
      targetScope: 'ALL_UNSCREENED',
      departureReason: 'Testing lower temperature for deterministic outputs',
    });
    expect(departedWithReason.ok).toBe(true);

    container.close();
  });

  it('5. Empty/invalid max output tokens is refused', async () => {
    const { container, projectId, protocolId } = await setupProjectWithProtocol();

    const previewWithoutTokens = previewStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH',
      serviceTier: 'flex',
      temperature: 1.0,
      maxOutputTokens: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(previewWithoutTokens.ok).toBe(false);
    if (!previewWithoutTokens.ok) {
      expect(previewWithoutTokens.error).toContain('Max output tokens must be a positive number for Gemini runs.');
    }

    const startWithoutTokens = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'HIGH',
      serviceTier: 'flex',
      temperature: 1.0,
      maxOutputTokens: -10,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 1.0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(startWithoutTokens.ok).toBe(false);
    if (!startWithoutTokens.ok) {
      expect(startWithoutTokens.error).toContain('Max output tokens must be a positive number for Gemini runs.');
    }

    container.close();
  });

  it('6. CUSTOM_LIMIT target scope with missing/non-positive maxRecords is refused', async () => {
    const { container, projectId, protocolId } = await setupProjectWithProtocol();

    const previewInvalidScope = previewStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      targetScope: 'CUSTOM_LIMIT',
      maxRecords: 0,
    });
    expect(previewInvalidScope.ok).toBe(false);
    if (!previewInvalidScope.ok) {
      expect(previewInvalidScope.error).toContain('Max records must be a positive number when custom limit is selected.');
    }

    const startInvalidScope = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'CUSTOM_LIMIT',
      maxRecords: 0,
    });
    expect(startInvalidScope.ok).toBe(false);
    if (!startInvalidScope.ok) {
      expect(startInvalidScope.error).toContain('Max records must be a positive number when custom limit is selected.');
    }

    container.close();
  });

  it('7. Preview includes output and thinking allowances as assumptions', async () => {
    const { container, projectId, protocolId } = await setupProjectWithProtocol();

    const previewRes = previewStage1Run(container, projectId, {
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
    expect(previewRes.ok).toBe(true);
    if (!previewRes.ok) return;

    // gemini-3.8-flash spec has outputAllowanceTokens = 1000 and thinkingAllowance HIGH = 3000
    expect(previewRes.value.outputAllowanceTokens).toBe(1000);
    expect(previewRes.value.thinkingAllowanceTokens).toBe(3000);

    // Mock run without model spec gets fallback allowances (320 and 120)
    const mockPreview = previewStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      targetScope: 'ALL_UNSCREENED',
    });
    expect(mockPreview.ok).toBe(true);
    if (!mockPreview.ok) return;
    expect(mockPreview.value.outputAllowanceTokens).toBe(320);
    expect(mockPreview.value.thinkingAllowanceTokens).toBe(120);

    container.close();
  });
});
