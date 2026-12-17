import { err, ok, type Result } from '../shared/result';
import type {
  LlmProviderName,
  RunKind,
  RunThinkingLevel,
  ScreeningStage,
  ServiceTier,
} from './types';

export interface ValidatedCreateRunParams {
  readonly stage: ScreeningStage;
  readonly runKind: RunKind;
  readonly provider: LlmProviderName;
  readonly modelId: string;
  readonly thinkingLevel: RunThinkingLevel;
  readonly temperature: number;
  readonly serviceTier: ServiceTier;
  readonly maxOutputTokens: number;
  readonly concurrency: number;
  readonly minDelayMs: number;
  readonly budgetCapUsd: number;
}

export function validateCreateRunInput(input: {
  readonly protocolStatus: 'DRAFT' | 'FROZEN';
  readonly stage: ScreeningStage;
  readonly runKind: RunKind;
  readonly provider: LlmProviderName;
  readonly modelId: string;
  readonly thinkingLevel: string;
  readonly temperature?: number;
  readonly serviceTier?: string;
  readonly maxOutputTokens?: number;
  readonly concurrency: number;
  readonly minDelayMs: number;
  readonly budgetCapUsd: number;
  readonly targetRecordCount: number;
}): Result<ValidatedCreateRunParams> {
  if (input.protocolStatus !== 'FROZEN') {
    return err(
      'CONFLICT',
      'Runs can only execute against a FROZEN protocol version. Freeze the protocol first.'
    );
  }
  const modelId = input.modelId.trim();
  if (!modelId) return err('VALIDATION_ERROR', 'Model ID is required (no silent defaults).');
  const thinkingNorm = input.thinkingLevel.trim().toUpperCase();
  if (
    thinkingNorm !== 'MINIMAL' &&
    thinkingNorm !== 'LOW' &&
    thinkingNorm !== 'MEDIUM' &&
    thinkingNorm !== 'HIGH'
  ) {
    return err(
      'VALIDATION_ERROR',
      "Thinking level must be explicitly set to 'MINIMAL', 'LOW', 'MEDIUM', or 'HIGH'."
    );
  }
  const temperature = input.temperature ?? 1.0;
  if (typeof temperature !== 'number' || temperature < 0 || temperature > 2.0) {
    return err('VALIDATION_ERROR', 'Temperature must be a number between 0.0 and 2.0.');
  }
  const serviceTierNorm = (input.serviceTier ?? 'flex').trim().toLowerCase();
  if (serviceTierNorm !== 'standard' && serviceTierNorm !== 'flex') {
    return err('VALIDATION_ERROR', "Service tier must be 'standard' or 'flex'.");
  }
  const defaultMaxOutput = input.stage === 'STAGE_1' ? 4096 : 16384;
  const maxOutputTokens = input.maxOutputTokens ?? defaultMaxOutput;
  if (!Number.isInteger(maxOutputTokens) || maxOutputTokens < 512 || maxOutputTokens > 65536) {
    return err('VALIDATION_ERROR', 'Max output tokens must be an integer between 512 and 65,536.');
  }
  if (!Number.isInteger(input.concurrency) || input.concurrency < 1 || input.concurrency > 10) {
    return err('VALIDATION_ERROR', 'Concurrency must be an integer between 1 and 10.');
  }
  if (!Number.isInteger(input.minDelayMs) || input.minDelayMs < 0) {
    return err('VALIDATION_ERROR', 'Minimum delay (ms) must be a non-negative integer.');
  }
  const requiresPositiveBudget =
    input.provider !== 'OLLAMA' &&
    input.provider !== 'LOCAL_OPENAI' &&
    input.provider !== 'MOCK';
  if (
    typeof input.budgetCapUsd !== 'number' ||
    Number.isNaN(input.budgetCapUsd) ||
    (requiresPositiveBudget && input.budgetCapUsd <= 0) ||
    input.budgetCapUsd < 0
  ) {
    return err(
      'VALIDATION_ERROR',
      'Budget cap (USD) must be greater than 0 for cloud LLM runs (or >= 0 for local/Mock runs).'
    );
  }
  if (input.targetRecordCount <= 0) {
    return err('VALIDATION_ERROR', 'No target canonical records match the selected run scope.');
  }
  return ok({
    stage: input.stage,
    runKind: input.runKind,
    provider: input.provider,
    modelId,
    thinkingLevel: thinkingNorm as RunThinkingLevel,
    temperature,
    serviceTier: serviceTierNorm as ServiceTier,
    maxOutputTokens,
    concurrency: input.concurrency,
    minDelayMs: input.minDelayMs,
    budgetCapUsd: input.budgetCapUsd,
  });
}
