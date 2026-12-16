import type { LlmProviderName, RunThinkingLevel, ScreeningStage, ServiceTier } from './types';

export type StageGroup = 'STAGE_1' | 'STAGES_2_4' | 'STAGE_4';

export interface ProjectStageSettings {
  readonly id: string;
  readonly projectId: string;
  readonly stageGroup: StageGroup;
  readonly version: number;
  readonly modelId: string;
  readonly serviceTier: ServiceTier;
  readonly thinkingLevel: RunThinkingLevel;
  readonly maxOutputTokens: number;
  readonly stream: boolean;
  readonly changedBy: string;
  readonly changeReason: string | null;
  readonly createdAt: string;
}

export interface StageSettingsInput {
  readonly modelId: string;
  readonly serviceTier: ServiceTier;
  readonly thinkingLevel: RunThinkingLevel;
  readonly maxOutputTokens: number;
  readonly stream?: boolean;
  readonly changeReason?: string | null;
  readonly provider?: LlmProviderName;
  readonly modelProfileId?: string | null;
}

export function isStageGroup(val: unknown): val is StageGroup {
  return val === 'STAGE_1' || val === 'STAGES_2_4' || val === 'STAGE_4';
}

export function getStageGroupByStage(stage: ScreeningStage): StageGroup {
  if (stage === 'STAGE_1') return 'STAGE_1';
  if (stage === 'STAGE_4') return 'STAGE_4';
  return 'STAGES_2_4';
}

export function getEffectiveModelOutputTokenLimit(
  apiOutputTokenLimit: number,
  modelSpec: { readonly streamingOutputTokenLimit?: number | null } | null | undefined,
  stream: boolean
): number {
  if (stream && typeof modelSpec?.streamingOutputTokenLimit === 'number' && modelSpec.streamingOutputTokenLimit > 0) {
    return modelSpec.streamingOutputTokenLimit;
  }
  return apiOutputTokenLimit;
}

export const GEMINI_TEMPERATURE = 1.0;
