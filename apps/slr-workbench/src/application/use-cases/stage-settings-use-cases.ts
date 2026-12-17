import stageDefaults from '../../../config/stage-settings-defaults.json';
import {
  getEffectiveModelOutputTokenLimit,
  isStageGroup,
  type ProjectStageSettings,
  type RunThinkingLevel,
  type ServiceTier,
  type StageGroup,
  type StageSettingsInput,
} from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import {
  getModelProfileById,
  listModelProfiles,
  setProjectStageModelProfileId,
} from './model-profiles-use-cases';
import type { ScreeningUseCaseDeps } from './screening-dto';

import type { ScreeningRepositoryPort } from '../ports/screening-ports';

export function getEffectiveProjectStageSettings(
  deps: { readonly screening: ScreeningRepositoryPort },
  projectId: string,
  stageGroup: StageGroup
): Result<ProjectStageSettings> {
  const existing = deps.screening.getProjectStageSettings(projectId, stageGroup);
  if (!existing) {
    if (stageGroup === 'STAGE_4') {
      const s4Defaults = stageDefaults.STAGE_4;
      const created = deps.screening.saveProjectStageSettings(
        projectId,
        'STAGE_4',
        {
          modelId: s4Defaults.modelId,
          serviceTier: s4Defaults.serviceTier as ServiceTier,
          thinkingLevel: s4Defaults.thinkingLevel as RunThinkingLevel,
          maxOutputTokens: s4Defaults.maxOutputTokens,
          stream: s4Defaults.stream,
          changeReason: 'Default Stage 4 streaming settings (M5.26)',
        },
        'system'
      );
      return ok(created);
    }
    return err(
      'NOT_FOUND',
      `Project stage settings for ${stageGroup} are not configured. Store stage settings before running or freezing.`
    );
  }
  return ok(existing);
}

export function initProjectStageSettings(
  deps: { readonly screening: ScreeningRepositoryPort },
  projectId: string,
  changedBy = 'researcher',
  changeReason = 'Researcher decision 22 Oct 2026'
): { stage1: ProjectStageSettings; stages24: ProjectStageSettings; stage4: ProjectStageSettings } {
  const existing1 = deps.screening.getProjectStageSettings(projectId, 'STAGE_1');
  const existing24 = deps.screening.getProjectStageSettings(projectId, 'STAGES_2_4');
  const existing4 = deps.screening.getProjectStageSettings(projectId, 'STAGE_4');

  const s1Defaults = stageDefaults.STAGE_1;
  const s24Defaults = stageDefaults.STAGES_2_4;
  const s4Defaults = stageDefaults.STAGE_4;

  const stage1 = existing1 ?? deps.screening.saveProjectStageSettings(
    projectId,
    'STAGE_1',
    {
      modelId: s1Defaults.modelId,
      serviceTier: s1Defaults.serviceTier as ServiceTier,
      thinkingLevel: s1Defaults.thinkingLevel as RunThinkingLevel,
      maxOutputTokens: s1Defaults.maxOutputTokens,
      stream: s1Defaults.stream,
      changeReason,
    },
    changedBy
  );

  const stages24 = existing24 ?? deps.screening.saveProjectStageSettings(
    projectId,
    'STAGES_2_4',
    {
      modelId: s24Defaults.modelId,
      serviceTier: s24Defaults.serviceTier as ServiceTier,
      thinkingLevel: s24Defaults.thinkingLevel as RunThinkingLevel,
      maxOutputTokens: s24Defaults.maxOutputTokens,
      stream: s24Defaults.stream,
      changeReason,
    },
    changedBy
  );

  const stage4 = existing4 ?? deps.screening.saveProjectStageSettings(
    projectId,
    'STAGE_4',
    {
      modelId: s4Defaults.modelId,
      serviceTier: s4Defaults.serviceTier as ServiceTier,
      thinkingLevel: s4Defaults.thinkingLevel as RunThinkingLevel,
      maxOutputTokens: s4Defaults.maxOutputTokens,
      stream: s4Defaults.stream,
      changeReason,
    },
    changedBy
  );

  return { stage1, stages24, stage4 };
}

export function updateProjectStageSettings(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  stageGroup: StageGroup,
  input: StageSettingsInput,
  changedBy = 'researcher'
): Result<ProjectStageSettings> {
  if (!isStageGroup(stageGroup)) {
    return err('VALIDATION_ERROR', `Invalid stage group: ${stageGroup}`);
  }

  const matchedProfile = input.modelProfileId
    ? getModelProfileById(deps, input.modelProfileId)
    : listModelProfiles(deps).find(
        (p) =>
          p.provider !== 'GEMINI' &&
          p.modelId === input.modelId &&
          (!input.provider || p.provider === input.provider)
      ) ?? null;

  if (matchedProfile && matchedProfile.provider !== 'GEMINI') {
    const maxAllowed = Math.max(matchedProfile.maxOutputTokens, 65536);
    if (!Number.isInteger(input.maxOutputTokens) || input.maxOutputTokens < 128 || input.maxOutputTokens > maxAllowed) {
      return err(
        'VALIDATION_ERROR',
        `${matchedProfile.label} allows between 128 and ${maxAllowed} output tokens.`
      );
    }
    const saved = deps.screening.saveProjectStageSettings(
      projectId,
      stageGroup,
      input,
      changedBy
    );
    setProjectStageModelProfileId(deps, projectId, stageGroup, matchedProfile.id);
    return ok(saved);
  }

  if (!input.modelId.startsWith('mock-')) {
    const apiModel = deps.screening.findLatestApiModel(input.modelId);
    if (!apiModel || !apiModel.outputTokenLimit) {
      return err('VALIDATION_ERROR', 'Output limit unknown for this model; refresh models');
    }
    const modelSpec = deps.screening.findModelSpec(input.modelId);
    const effectiveStream = input.serviceTier === 'batch' ? false : (input.stream ?? (stageGroup === 'STAGE_4'));
    const allowedLimit = getEffectiveModelOutputTokenLimit(
      apiModel.outputTokenLimit,
      modelSpec,
      effectiveStream
    );
    if (input.maxOutputTokens > allowedLimit) {
      const modelName = apiModel.displayName || input.modelId;
      return err(
        'VALIDATION_ERROR',
        `${modelName} allows at most ${allowedLimit} output tokens.`
      );
    }
  }

  const saved = deps.screening.saveProjectStageSettings(
    projectId,
    stageGroup,
    input,
    changedBy
  );
  if (input.modelProfileId === null || matchedProfile) {
    setProjectStageModelProfileId(
      deps,
      projectId,
      stageGroup,
      matchedProfile ? matchedProfile.id : null
    );
  }

  return ok(saved);
}

export function listProjectStageSettingsHistory(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  stageGroup: StageGroup
): ProjectStageSettings[] {
  return deps.screening.listProjectStageSettingsVersions(projectId, stageGroup);
}
