import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import {
  freezeProtocol,
  seedProtocolFromDocs,
} from '../use-cases/protocol-use-cases';
import {
  getEffectiveProjectStageSettings,
  initProjectStageSettings,
} from '../use-cases/stage-settings-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import {
  GET as stageSettingsGetRoute,
  POST as stageSettingsPostRoute,
} from '@/app/api/projects/[id]/stage-settings/route';

describe('M4.1.7: Protocol model settings removal and stage settings snapshot', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    (globalThis as unknown as { __slrContainerPromise?: Promise<AppContainer> }).__slrContainerPromise =
      Promise.resolve(container);
  });

  afterEach(() => {
    delete (globalThis as unknown as { __slrContainerPromise?: Promise<AppContainer> }).__slrContainerPromise;
    container?.close();
  });

  it('seeder output has no model fields (suggestedModel or thinkingLevel)', () => {
    const projRes = createProject(container, { name: 'Seeder Test Project' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    expect(seedRes.ok).toBe(true);
    if (!seedRes.ok) return;
    const protocol = seedRes.value;

    const stages = ['stage1', 'stage2', 'stage3', 'stage4'] as const;
    for (const stageKey of stages) {
      const promptPair = protocol.prompts[stageKey] as unknown as Record<string, unknown>;
      expect('suggestedModel' in promptPair).toBe(false);
      expect('thinkingLevel' in promptPair).toBe(false);
      expect(promptPair.suggestedModel).toBeUndefined();
      expect(promptPair.thinkingLevel).toBeUndefined();
      expect(typeof promptPair.systemPrompt).toBe('string');
      expect(typeof promptPair.userPrompt).toBe('string');
    }

    const stored = container.protocols.findById(projectId, protocol.id);
    expect(stored).not.toBeNull();
    if (!stored) return;
    for (const stageKey of stages) {
      const promptPair = stored.prompts[stageKey] as unknown as Record<string, unknown>;
      expect('suggestedModel' in promptPair).toBe(false);
      expect('thinkingLevel' in promptPair).toBe(false);
    }
  });

  it('freeze stores the snapshot, and is refused without stored stage settings', () => {
    // 1. Create project with skipStageSettings to simulate missing stored settings
    const projWithoutSettings = createProject(container, {
      name: 'Unconfigured Project',
      skipStageSettings: true,
    });
    expect(projWithoutSettings.ok).toBe(true);
    if (!projWithoutSettings.ok) return;
    const p1Id = projWithoutSettings.value.id;

    const seed1 = seedProtocolFromDocs(container, p1Id);
    expect(seed1.ok).toBe(true);
    if (!seed1.ok) return;

    // Missing settings error in getEffectiveProjectStageSettings
    const missingRes = getEffectiveProjectStageSettings(container, p1Id, 'STAGE_1');
    expect(missingRes.ok).toBe(false);

    // Missing repo branch
    const freezeNoRepo = freezeProtocol(
      { ...container, screening: undefined } as unknown as AppContainer,
      p1Id,
      seed1.value.id
    );
    expect(freezeNoRepo.ok).toBe(false);

    // Freeze must be refused without stored settings
    const freezeWithoutSettings = freezeProtocol(container, p1Id, seed1.value.id);
    expect(freezeWithoutSettings.ok).toBe(false);
    if (!freezeWithoutSettings.ok) {
      expect(freezeWithoutSettings.error).toContain('stage settings');
    }

    // Only one stage group present
    container.screening.saveProjectStageSettings(p1Id, 'STAGE_1', {
      modelId: 'gemini-3.8-flash',
      serviceTier: 'flex',
      thinkingLevel: 'HIGH',
      maxOutputTokens: 16384,
    });
    const freezePartial = freezeProtocol(container, p1Id, seed1.value.id);
    expect(freezePartial.ok).toBe(false);

    // 2. Initialize settings and verify freeze succeeds with snapshot
    const initRes1 = initProjectStageSettings(container, p1Id);
    expect(initRes1.stage1).toBeDefined();
    // Repeat init uses existing
    const initRes2 = initProjectStageSettings(container, p1Id);
    expect(initRes2.stage1.id).toBe(initRes1.stage1.id);

    const freezeWithSettings = freezeProtocol(container, p1Id, seed1.value.id);
    expect(freezeWithSettings.ok).toBe(true);
    if (!freezeWithSettings.ok) return;

    const frozen = freezeWithSettings.value;
    expect(frozen.status).toBe('FROZEN');
    expect(frozen.stageSettingsSnapshot).not.toBeNull();

    const snapshot = frozen.stageSettingsSnapshot!;
    expect(snapshot.stage1.stageGroup).toBe('STAGE_1');
    expect(snapshot.stage1.modelId).toBe('gemini-3.8-flash');
    expect(snapshot.stage1.serviceTier).toBe('flex');
    expect(snapshot.stage1.thinkingLevel).toBe('HIGH');
    expect(snapshot.stage1.maxOutputTokens).toBe(16384);
    expect(snapshot.stage1.version).toBe(1);

    expect(snapshot.stages24.stageGroup).toBe('STAGES_2_4');
    expect(snapshot.stages24.modelId).toBe('gemini-4-argon');
    expect(snapshot.stages24.serviceTier).toBe('flex');
    expect(snapshot.stages24.thinkingLevel).toBe('HIGH');
    expect(snapshot.stages24.maxOutputTokens).toBe(32768);
    expect(snapshot.stages24.version).toBe(1);

    // Verify stored row has snapshot
    const storedFrozen = container.protocols.findById(p1Id, frozen.id);
    expect(storedFrozen?.stageSettingsSnapshot).toEqual(snapshot);
  });

  it('run is refused if project stage settings are missing', async () => {
    const proj = createProject(container, {
      name: 'Run Check Project',
      skipStageSettings: true,
    });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const pId = proj.value.id;

    const seed = seedProtocolFromDocs(container, pId);
    expect(seed.ok).toBe(true);
    if (!seed.ok) return;

    const runRes = await startStage1Run(container, pId, {
      protocolVersionId: seed.value.id,
      stage: 'STAGE_1',
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-model',
      thinkingLevel: 'LOW',
      temperature: 0,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 1,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(runRes.ok).toBe(false);
  });

  it('stage settings GET returns the exact same id and createdAt on repeat calls', async () => {
    const projRes = createProject(container, { name: 'Repeat GET Project' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const projectId = projRes.value.id;

    // Use cases level
    const s1First = getEffectiveProjectStageSettings(container, projectId, 'STAGE_1');
    const s1Second = getEffectiveProjectStageSettings(container, projectId, 'STAGE_1');
    expect(s1First.ok).toBe(true);
    expect(s1Second.ok).toBe(true);
    if (s1First.ok && s1Second.ok) {
      expect(s1First.value.id).toBe(s1Second.value.id);
      expect(s1First.value.createdAt).toBe(s1Second.value.createdAt);
      expect(s1First.value.version).toBe(1);
    }

    const s24First = getEffectiveProjectStageSettings(container, projectId, 'STAGES_2_4');
    const s24Second = getEffectiveProjectStageSettings(container, projectId, 'STAGES_2_4');
    expect(s24First.ok).toBe(true);
    expect(s24Second.ok).toBe(true);
    if (s24First.ok && s24Second.ok) {
      expect(s24First.value.id).toBe(s24Second.value.id);
      expect(s24First.value.createdAt).toBe(s24Second.value.createdAt);
      expect(s24First.value.version).toBe(1);
    }

    // Route level GET
    const req1 = new Request(`http://127.0.0.1/api/projects/${projectId}/stage-settings`);
    const resp1 = await stageSettingsGetRoute(req1, { params: Promise.resolve({ id: projectId }) });
    const json1 = (await resp1.json()) as {
      stage1: { id: string; createdAt: string; version: number };
      stages24: { id: string; createdAt: string; version: number };
    };

    const req2 = new Request(`http://127.0.0.1/api/projects/${projectId}/stage-settings`);
    const resp2 = await stageSettingsGetRoute(req2, { params: Promise.resolve({ id: projectId }) });
    const json2 = (await resp2.json()) as {
      stage1: { id: string; createdAt: string; version: number };
      stages24: { id: string; createdAt: string; version: number };
    };

    expect(json1.stage1.id).toBe(json2.stage1.id);
    expect(json1.stage1.createdAt).toBe(json2.stage1.createdAt);
    expect(json1.stage1.version).toBe(1);

    expect(json1.stages24.id).toBe(json2.stages24.id);
    expect(json1.stages24.createdAt).toBe(json2.stages24.createdAt);
    expect(json1.stages24.version).toBe(1);

    // Route level POST with action 'init'
    const postReq = new Request(`http://127.0.0.1/api/projects/${projectId}/stage-settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'init' }),
    });
    const postResp = await stageSettingsPostRoute(postReq, { params: Promise.resolve({ id: projectId }) });
    const postJson = (await postResp.json()) as { ok: boolean };
    expect(postJson.ok).toBe(true);
  });
});
