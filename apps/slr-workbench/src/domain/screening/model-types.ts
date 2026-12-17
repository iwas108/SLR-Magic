import type { RunThinkingLevel, ServiceTier } from './types';

export type ThinkingMode = 'levels' | 'none';

export interface ModelSpec {
  readonly id?: string;
  readonly modelId: string;
  readonly version?: number;
  readonly allowedThinkingLevels: readonly ('minimal' | 'low' | 'medium' | 'high')[] | null;
  readonly defaultThinkingLevel: ('minimal' | 'low' | 'medium' | 'high') | null;
  readonly thinkingMode?: ThinkingMode;
  readonly flexSupported: 'yes' | 'no' | 'unknown';
  readonly outputAllowanceTokens: number;
  readonly streamingOutputTokenLimit?: number | null;
  readonly thinkingAllowanceByLevel: Readonly<Record<string, number>>;
  readonly sourceUrl: string;
  readonly retrievedAt: string;
  readonly createdAt?: string;
}

export interface ModelPrice {
  readonly modelId: string;
  readonly tier: ServiceTier;
  readonly effectiveFrom: string;
  readonly inputUsdPerMtok: number;
  readonly outputUsdPerMtok: number;
  readonly cachedInputUsdPerMtok: number | null;
  readonly tier2ThresholdTokens: number | null;
  readonly tier2InputUsdPerMtok: number | null;
  readonly tier2OutputUsdPerMtok: number | null;
  readonly tier2CachedInputUsdPerMtok: number | null;
  readonly sourceUrl: string;
  readonly retrievedAt: string;
}

export interface PricingEntry {
  readonly modelId: string;
  readonly inputUsdPerMtok: number;
  readonly outputUsdPerMtok: number;
  readonly cachedInputUsdPerMtok: number;
  readonly updatedAt: string;
}

export type ConnectionTestStatus = 'completed' | 'incomplete' | 'error';
export type ConnectionTestErrorStage = 'count' | 'generate';

export interface ConnectionTestRecord {
  readonly id: string;
  readonly model: string;
  readonly serviceTier: ServiceTier;
  readonly temperature: number;
  readonly thinkingLevel: RunThinkingLevel | null;
  readonly maxOutputTokens: number;
  readonly countedInputTokens: number | null;
  readonly status: ConnectionTestStatus;
  readonly errorStage: ConnectionTestErrorStage | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly interactionId: string | null;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly thinkingTokens: number | null;
  readonly cachedTokens: number | null;
  readonly usageJson: string | null;
  readonly rawRequestJson: string | null;
  readonly rawResponseText: string | null;
  readonly costUsd: number | null;
  readonly durationMs: number | null;
  readonly sdkVersion: string | null;
  readonly createdAt: string;
}

export interface ApiModelSnapshot {
  readonly id: string;
  readonly modelId: string;
  readonly name: string;
  readonly displayName: string | null;
  readonly description: string | null;
  readonly supportedGenerationMethods: readonly string[];
  readonly inputTokenLimit: number | null;
  readonly outputTokenLimit: number | null;
  readonly streamingOutputTokenLimit?: number | null;
  readonly thinking?: boolean | null;
  readonly baseModelId?: string | null;
  readonly version?: string | null;
  readonly temperature?: number | null;
  readonly maxTemperature?: number | null;
  readonly topP?: number | null;
  readonly topK?: number | null;
  readonly retrievedAt: string;
}

export type ModelAvailabilityStatus = 'READY' | 'NEEDS_DATA' | 'UNLISTED';

export function isThinkingMode(val: unknown): val is ThinkingMode {
  return val === 'levels' || val === 'none';
}

export function isModelAvailabilityStatus(val: unknown): val is ModelAvailabilityStatus {
  return val === 'READY' || val === 'NEEDS_DATA' || val === 'UNLISTED';
}
