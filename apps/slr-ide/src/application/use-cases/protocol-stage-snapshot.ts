import stageDefaults from '../../../config/stage-settings-defaults.json';
import type {
  ProtocolStageGroupSnapshot,
  ProtocolStageSettingsSnapshot,
} from '@/domain/protocol/protocol-version';
import type { RunThinkingLevel, ServiceTier } from '@/domain/screening/types';
import type { ScreeningRepositoryPort } from '../ports/screening-ports';

export function resolveStage4GroupSnapshot(
  screening: ScreeningRepositoryPort | undefined,
  projectId: string
): ProtocolStageGroupSnapshot {
  const s4Project = screening?.getProjectStageSettings(projectId, 'STAGE_4');
  if (s4Project) {
    return {
      stageGroup: 'STAGE_4',
      modelId: s4Project.modelId,
      serviceTier: s4Project.serviceTier,
      thinkingLevel: s4Project.thinkingLevel,
      maxOutputTokens: s4Project.maxOutputTokens,
      stream: s4Project.stream ?? true,
      settingsVersionId: s4Project.id,
      version: s4Project.version,
    };
  }
  return {
    stageGroup: 'STAGE_4',
    modelId: stageDefaults.STAGE_4.modelId,
    serviceTier: stageDefaults.STAGE_4.serviceTier as ServiceTier,
    thinkingLevel: stageDefaults.STAGE_4.thinkingLevel as RunThinkingLevel,
    maxOutputTokens: stageDefaults.STAGE_4.maxOutputTokens,
    stream: stageDefaults.STAGE_4.stream,
    settingsVersionId: `${projectId}-stage4-v1`,
    version: 1,
  };
}

export function fillMissingStage4Snapshot(
  screening: ScreeningRepositoryPort | undefined,
  projectId: string,
  snapshot: ProtocolStageSettingsSnapshot | null | undefined
): ProtocolStageSettingsSnapshot | null {
  if (snapshot) {
    if (snapshot.stage4) return snapshot;
    return { ...snapshot, stage4: resolveStage4GroupSnapshot(screening, projectId) };
  }
  const s1 = screening?.getProjectStageSettings(projectId, 'STAGE_1');
  const s24 = screening?.getProjectStageSettings(projectId, 'STAGES_2_4');
  if (!s1 || !s24) return null;
  return {
    stage1: {
      stageGroup: 'STAGE_1',
      modelId: s1.modelId,
      serviceTier: s1.serviceTier,
      thinkingLevel: s1.thinkingLevel,
      maxOutputTokens: s1.maxOutputTokens,
      stream: s1.stream,
      settingsVersionId: s1.id,
      version: s1.version,
    },
    stages24: {
      stageGroup: 'STAGES_2_4',
      modelId: s24.modelId,
      serviceTier: s24.serviceTier,
      thinkingLevel: s24.thinkingLevel,
      maxOutputTokens: s24.maxOutputTokens,
      stream: s24.stream,
      settingsVersionId: s24.id,
      version: s24.version,
    },
    stage4: resolveStage4GroupSnapshot(screening, projectId),
  };
}
