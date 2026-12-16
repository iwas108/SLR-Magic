import type { LlmBackendKind } from '@slr-magic/contracts';

export interface DiscoveredModelSummary {
  readonly modelId: string;
  readonly name: string;
  readonly displayName: string | null;
  readonly description: string | null;
}

export interface ModelProfileTestResult {
  readonly ok: boolean;
  readonly status: 'completed' | 'incomplete' | 'error' | 'not_sent';
  readonly provider: LlmBackendKind;
  readonly modelId: string;
  readonly responseText: string;
  readonly reasoningTrace: string | null;
  readonly strippedReasoningChars: number;
  readonly durationMs: number;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly thinkingTokens: number | null;
  readonly tokensPerSecond: number;
  readonly costUsd: number;
  readonly isLocal: boolean;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
}
