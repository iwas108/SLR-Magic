import type { ModelProfile } from '@slr-magic/contracts';
import type { ProjectStageSettings, RunThinkingLevel, ServiceTier } from '@/domain/screening/types';
import type { StageGroupKey, StageSettingsApiResponse } from './stageSettingsApi';

export interface StageSettingsState {
  resolvedProjectId: string;
  projectName: string | null;
  savedNotice: string | null;
  stage1: ProjectStageSettings | null;
  stages24: ProjectStageSettings | null;
  stage4: ProjectStageSettings | null;
  stageProfiles: Record<string, ModelProfile | undefined>;
  profiles: ModelProfile[];
  history1: ProjectStageSettings[];
  history24: ProjectStageSettings[];
  history4: ProjectStageSettings[];
  loading: boolean;
  saving: boolean;
  error: string | null;
  activeGroup: StageGroupKey;
  selectedProfileId: string;
  editModelId: string;
  editTier: ServiceTier;
  editThinking: RunThinkingLevel;
  editTokens: number;
  editStream: boolean;
  changeReason: string;
}

export type StageSettingsAction =
  | { type: 'SET_PROJECT_ID'; projectId: string }
  | { type: 'SET_LOADED'; stageData: StageSettingsApiResponse | null; profiles: ModelProfile[] }
  | { type: 'SET_LOADING'; loading: boolean }
  | { type: 'SET_SAVING'; saving: boolean }
  | { type: 'SET_ERROR'; error: string | null }
  | { type: 'SET_SAVED_NOTICE'; notice: string | null }
  | { type: 'SELECT_GROUP'; group: StageGroupKey }
  | { type: 'SELECT_PROFILE'; profileId: string }
  | { type: 'SET_FIELD'; field: 'editModelId' | 'editTier' | 'editThinking' | 'editTokens' | 'editStream' | 'changeReason'; value: unknown };

export function createInitialStageSettingsState(projectId: string): StageSettingsState {
  return {
    resolvedProjectId: projectId,
    projectName: null,
    savedNotice: null,
    stage1: null,
    stages24: null,
    stage4: null,
    stageProfiles: {},
    profiles: [],
    history1: [],
    history24: [],
    history4: [],
    loading: true,
    saving: false,
    error: null,
    activeGroup: 'STAGE_1',
    selectedProfileId: '',
    editModelId: '',
    editTier: 'flex',
    editThinking: 'HIGH',
    editTokens: 16384,
    editStream: false,
    changeReason: '',
  };
}

function getGroupFromState(s: StageSettingsState, group: StageGroupKey): ProjectStageSettings | null {
  if (group === 'STAGE_1') return s.stage1;
  if (group === 'STAGE_4') return s.stage4;
  return s.stages24;
}

function applyActiveGroupDraft(
  state: StageSettingsState,
  cfg: ProjectStageSettings | null,
  profileId: string,
): StageSettingsState {
  if (!cfg) return { ...state, selectedProfileId: profileId };
  return {
    ...state,
    selectedProfileId: profileId,
    editModelId: cfg.modelId,
    editTier: cfg.serviceTier,
    editThinking: cfg.thinkingLevel,
    editTokens: cfg.maxOutputTokens,
    editStream: Boolean(cfg.stream),
  };
}

export function stageSettingsReducer(
  state: StageSettingsState,
  action: StageSettingsAction,
): StageSettingsState {
  switch (action.type) {
    case 'SET_PROJECT_ID':
      return { ...state, resolvedProjectId: action.projectId };
    case 'SET_LOADING':
      return { ...state, loading: action.loading };
    case 'SET_SAVING':
      return { ...state, saving: action.saving };
    case 'SET_ERROR':
      return { ...state, error: action.error };
    case 'SET_SAVED_NOTICE':
      return { ...state, savedNotice: action.notice };
    case 'SET_LOADED': {
      const { stageData, profiles } = action;
      if (!stageData) return { ...state, profiles, loading: false };
      const stageProfiles = stageData.stageProfiles ?? {};
      const next: StageSettingsState = {
        ...state,
        profiles,
        projectName: stageData.projectName ?? null,
        stage1: stageData.stage1,
        stages24: stageData.stages24,
        stage4: stageData.stage4,
        stageProfiles,
        history1: stageData.history1 ?? [],
        history24: stageData.history24 ?? [],
        history4: stageData.history4 ?? [],
        loading: false,
      };
      const activeCfg = getGroupFromState(next, state.activeGroup);
      return applyActiveGroupDraft(next, activeCfg, stageProfiles[state.activeGroup]?.id ?? '');
    }
    case 'SELECT_GROUP': {
      const curr = getGroupFromState(state, action.group);
      return applyActiveGroupDraft(
        { ...state, activeGroup: action.group },
        curr,
        state.stageProfiles[action.group]?.id ?? '',
      );
    }
    case 'SELECT_PROFILE': {
      const found = state.profiles.find((p) => p.id === action.profileId);
      if (!found) return { ...state, selectedProfileId: action.profileId };
      return {
        ...state,
        selectedProfileId: action.profileId,
        editModelId: found.modelId,
        editTokens: found.maxOutputTokens,
        editTier: found.provider !== 'GEMINI' ? 'standard' : state.editTier,
      };
    }
    case 'SET_FIELD': {
      if (action.field === 'editTier' && action.value === 'batch') {
        return {
          ...state,
          editTier: 'batch',
          editStream: false,
          editTokens: Math.min(state.editTokens || 32768, 32768),
        };
      }
      return { ...state, [action.field]: action.value };
    }
  }
}
