import type { ScreeningRepositoryPort } from '../ports/screening-ports';
import { createProject, type ProjectUseCaseDeps } from '../use-cases/project-use-cases';
import {
  createDraftFromParent,
  freezeProtocol,
  seedProtocolFromDocs,
  updateProtocolDraft,
  type ProtocolUseCaseDeps,
} from '../use-cases/protocol-use-cases';
import { initProjectStageSettings } from '../use-cases/stage-settings-use-cases';

export type M529SetupContainer = ProjectUseCaseDeps &
  ProtocolUseCaseDeps &
  Parameters<typeof initProjectStageSettings>[0] & {
    readonly screening: ScreeningRepositoryPort;
    readonly sqlite: { prepare: (sql: string) => { run: (snapJson: string, id: string) => unknown } };
  };

export function unwrap<T>(res: { ok: boolean; value?: T; error?: unknown }): T {
  if (!res.ok || res.value === undefined) {
    throw new Error(`Unwrap failed: ${JSON.stringify(res)}`);
  }
  return res.value;
}

export function setupArgonModelAndPricing(container: Pick<M529SetupContainer, 'screening'>) {
  container.screening.insertApiModelsSnapshot([
    {
      modelId: 'gemini-4-argon',
      name: 'models/gemini-4-argon',
      displayName: 'Gemini 4 Argon',
      description: 'Argon',
      supportedGenerationMethods: ['generateContent', 'countTokens'],
      inputTokenLimit: 1048576,
      outputTokenLimit: 32768,
    },
  ]);
  container.screening.upsertPricing({
    modelId: 'gemini-4-argon',
    inputUsdPerMtok: 0.625,
    outputUsdPerMtok: 5.0,
    cachedInputUsdPerMtok: 0.0625,
    updatedAt: '2026-10-01T00:00:00.000Z',
  });
}

export const yieldTick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export async function buildFastScheme1ToScheme2Project(container: M529SetupContainer) {
  const project = unwrap(createProject(container, { name: 'M5.29 Fast Cross-Scheme Project' }));
  initProjectStageSettings(container, project.id);

  const seed = unwrap(seedProtocolFromDocs(container, project.id));
  const v100Raw = unwrap(freezeProtocol(container, project.id, seed.id));
  await yieldTick();

  const d140 = unwrap(createDraftFromParent(container, project.id, v100Raw.id, { bumpKind: 'minor', changeNote: 'v1.1.0 S1+S2' }));
  unwrap(updateProtocolDraft(container, project.id, d140.id, {
    prompts: {
      ...d140.prompts,
      stage1: { ...d140.prompts.stage1, userPrompt: `${d140.prompts.stage1.userPrompt}\n# v1.1.0` },
      stage2: { ...d140.prompts.stage2, userPrompt: `${d140.prompts.stage2.userPrompt}\n# v1.1.0` },
    },
  }));
  const v140Raw = unwrap(freezeProtocol(container, project.id, d140.id));
  await yieldTick();

  for (const id of [v100Raw.id, v140Raw.id]) {
    const p = container.protocols.findById(project.id, id)!;
    const snapNoS4 = { stage1: p.stageSettingsSnapshot!.stage1, stages24: p.stageSettingsSnapshot!.stages24 };
    container.sqlite
      .prepare('UPDATE protocol_versions SET stage_settings_snapshot_json = ?, hash_scheme = 1 WHERE id = ?')
      .run(JSON.stringify(snapNoS4), id);
  }

  const v140 = container.protocols.findById(project.id, v140Raw.id)!;
  const d141 = unwrap(createDraftFromParent(container, project.id, v140.id, { bumpKind: 'patch', changeNote: 'Stage 4 streaming' }));
  unwrap(updateProtocolDraft(container, project.id, d141.id, {
    prompts: {
      ...d141.prompts,
      stage4: { ...d141.prompts.stage4, userPrompt: `${d141.prompts.stage4.userPrompt}\n# v1.4.1 extraction instruction` },
    },
  }));
  await yieldTick();

  return { project, v140, d141 };
}

export async function buildScheme1ToScheme2Project(container: M529SetupContainer) {
  const project = unwrap(createProject(container, { name: 'M5.29 Cross-Scheme Project' }));
  initProjectStageSettings(container, project.id);

  // v1.0.0 -> v1.1.0 -> v1.2.0 -> v1.3.0 -> v1.4.0 (all scheme 1, no stage4 snapshot)
  const seed = unwrap(seedProtocolFromDocs(container, project.id));
  const v100 = unwrap(freezeProtocol(container, project.id, seed.id));
  await yieldTick();
  const d110 = unwrap(createDraftFromParent(container, project.id, v100.id, { bumpKind: 'minor', changeNote: 'v1.1.0' }));
  const v110 = unwrap(freezeProtocol(container, project.id, d110.id));
  await yieldTick();
  const d120 = unwrap(createDraftFromParent(container, project.id, v110.id, { bumpKind: 'minor', changeNote: 'v1.2.0' }));
  const v120 = unwrap(freezeProtocol(container, project.id, d120.id));
  await yieldTick();

  // v1.3.0: update Stage 3 prompt (Stage 3 own here)
  const d130 = unwrap(createDraftFromParent(container, project.id, v120.id, { bumpKind: 'minor', changeNote: 'v1.3.0 S3 prompt' }));
  unwrap(updateProtocolDraft(container, project.id, d130.id, {
    prompts: {
      ...d130.prompts,
      stage3: { ...d130.prompts.stage3, userPrompt: `${d130.prompts.stage3.userPrompt}\n# v1.3.0 clarification` },
    },
  }));
  const v130Raw = unwrap(freezeProtocol(container, project.id, d130.id));
  await yieldTick();

  // v1.4.0: inherit S3 from v1.3.0, update Stage 1 & Stage 2 prompts slightly vs leave S3 identical
  const d140 = unwrap(createDraftFromParent(container, project.id, v130Raw.id, { bumpKind: 'minor', changeNote: 'v1.4.0' }));
  unwrap(updateProtocolDraft(container, project.id, d140.id, {
    prompts: {
      ...d140.prompts,
      stage1: { ...d140.prompts.stage1, userPrompt: `${d140.prompts.stage1.userPrompt}\n# v1.4.0` },
      stage2: { ...d140.prompts.stage2, userPrompt: `${d140.prompts.stage2.userPrompt}\n# v1.4.0` },
    },
  }));
  const v140Raw = unwrap(freezeProtocol(container, project.id, d140.id));
  await yieldTick();

  // Convert v1.2.0..v1.4.0 to authentic Scheme-1 frozen rows (no stage4 in snapshot, hash_scheme = 1)
  for (const id of [v120.id, v130Raw.id, v140Raw.id]) {
    const p = container.protocols.findById(project.id, id)!;
    const snapNoS4 = { stage1: p.stageSettingsSnapshot!.stage1, stages24: p.stageSettingsSnapshot!.stages24 };
    container.sqlite
      .prepare('UPDATE protocol_versions SET stage_settings_snapshot_json = ?, hash_scheme = 1 WHERE id = ?')
      .run(JSON.stringify(snapNoS4), id);
  }

  const v130 = container.protocols.findById(project.id, v130Raw.id)!;
  const v140 = container.protocols.findById(project.id, v140Raw.id)!;

  // v1.4.1 (scheme 2): created from scheme-1 v1.4.0, changes ONLY Stage 4 prompt + acquires stage4 (65,536 + streaming)
  const d141 = unwrap(createDraftFromParent(container, project.id, v140.id, { bumpKind: 'patch', changeNote: 'v1.4.1 Stage 4 streaming' }));
  unwrap(updateProtocolDraft(container, project.id, d141.id, {
    prompts: {
      ...d141.prompts,
      stage4: { ...d141.prompts.stage4, userPrompt: `${d141.prompts.stage4.userPrompt}\n# v1.4.1 extraction instruction` },
    },
  }));

  return { project, v120, v130, v140, d141 };
}
