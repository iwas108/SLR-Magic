import type { ModelProfile } from '@slr-magic/contracts';
import type { EnabledStagesConfig } from '@/domain/project/workflow-config';
import {
  GEMINI_TEMPERATURE,
  type BatchFallbackTier,
  type LlmProviderName,
  type RunKind,
  type RunThinkingLevel,
  type ServiceTier,
} from '@/domain/screening/types';
import type { StageSettingsMapUi } from './newRunFormHelpers';
import type { RunStageUi, RunTargetScopeUi } from '@/ui/types';

export interface NewRunFormState {
  stage: RunStageUi;
  protocolVersionId: string;
  runKind: RunKind;
  provider: LlmProviderName;
  modelId: string;
  modelProfileId: string;
  modelProfiles: ModelProfile[];
  enabledStages: EnabledStagesConfig;
  thinkingLevel: RunThinkingLevel;
  serviceTier: ServiceTier;
  batchFallbackTier: BatchFallbackTier;
  temperature: string;
  maxOutputTokens: string;
  stream: boolean;
  targetScope: RunTargetScopeUi;
  maxRecords: string;
  sampleSeed: string;
  concurrency: string;
  minDelayMs: string;
  budgetCapUsd: string;
  confirmCostOpen: boolean;
  departureReason: string;
  primaryRunId: string;
  autoSwitchedMessage: string | null;
  userPickedProtocol: boolean;
  stageSettingsData: StageSettingsMapUi | null;
}

export function createInitialNewRunFormState(
  initialStage: RunStageUi | undefined,
  defaultProtocolId: string
): NewRunFormState {
  return {
    stage: initialStage ?? 'STAGE_1',
    protocolVersionId: defaultProtocolId,
    runKind: 'PILOT',
    provider: 'GEMINI',
    modelId: '',
    modelProfileId: '',
    modelProfiles: [],
    enabledStages: { stage1: true, stage2: true, stage3: true, stage4: true },
    thinkingLevel: 'LOW',
    serviceTier: 'standard',
    batchFallbackTier: 'flex',
    temperature: String(GEMINI_TEMPERATURE),
    maxOutputTokens: '4096',
    stream: initialStage === 'STAGE_4',
    targetScope: 'ALL_UNSCREENED',
    maxRecords: '10',
    sampleSeed: `pilot-${new Date().toISOString().slice(0, 10)}-s1`,
    concurrency: '2',
    minDelayMs: '0',
    budgetCapUsd: '2.00',
    confirmCostOpen: false,
    departureReason: '',
    primaryRunId: '',
    autoSwitchedMessage: null,
    userPickedProtocol: false,
    stageSettingsData: null,
  };
}

export type NewRunFormAction =
  | { type: 'PATCH'; patch: Partial<NewRunFormState> }
  | { type: 'SET_FIELD'; field: keyof NewRunFormState; value: NewRunFormState[keyof NewRunFormState] };

export function newRunFormReducer(state: NewRunFormState, action: NewRunFormAction): NewRunFormState {
  if (action.type === 'PATCH') {
    return { ...state, ...action.patch };
  }
  return { ...state, [action.field]: action.value };
}
