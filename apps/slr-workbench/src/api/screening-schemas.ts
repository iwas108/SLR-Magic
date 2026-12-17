import { z } from 'zod';

export const RunStageEnum = z.enum(['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4']);
export const RunKindEnum = z.enum(['PRODUCTION', 'PILOT', 'REPEAT_SAMPLE', 'CONNECTION_TEST']);
export const LlmProviderEnum = z.enum([
  'GEMINI',
  'OLLAMA',
  'LOCAL_OPENAI',
  'OPENAI',
  'ANTHROPIC',
  'OPENROUTER',
  'MOCK',
]);
export const ThinkingLevelEnum = z.enum(['MINIMAL', 'LOW', 'MEDIUM', 'HIGH']);
export const ServiceTierEnum = z.enum(['standard', 'flex', 'batch']);
export const BatchFallbackTierEnum = z.enum(['flex', 'standard']);
export const RunTargetScopeEnum = z.enum([
  'ALL_UNSCREENED',
  'RANDOM_SAMPLE',
  'REPEAT_SAMPLE',
  'ALL_CANONICAL',
  'BENCHMARK_ONLY',
  'NOT_ASSESSED_ONLY',
  'CUSTOM_LIMIT',
  'STAGE2_PILOT_82',
  'STAGE3_4_PILOT',
]);
export const ControlRunActionEnum = z.enum(['PAUSE', 'RESUME', 'CANCEL']);
export const ScreeningExclusionCodeEnum = z.enum([
  'EC-1',
  'EC-2',
  'EC-3',
  'EC-4',
  'EC-5',
  'EC-6',
  'EC-7',
  'EC-8',
  'EC-9',
]);
export const Stage3ItemKeyEnum = z.enum([
  'QA1',
  'QA2',
  'QA3',
  'QA4',
  'QA5',
  'QA6',
  'QA7',
  'QA8',
]);
export const HumanDecisionModeEnum = z.enum([
  'STANDARD',
  'BLIND_AUDIT',
  'INTRA_RATER',
]);

export const PostRunsActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('preview_run'),
    stage: RunStageEnum.optional(),
    protocolVersionId: z.string(),
    provider: LlmProviderEnum,
    modelId: z.string(),
    modelProfileId: z.string().trim().min(1).optional(),
    thinkingLevel: ThinkingLevelEnum.optional(),
    serviceTier: ServiceTierEnum.optional(),
    batchFallbackTier: BatchFallbackTierEnum.optional(),
    temperature: z.number().optional(),
    maxOutputTokens: z.number().int().optional(),
    stream: z.boolean().optional(),
    targetScope: RunTargetScopeEnum,
    maxRecords: z.number().int().positive().optional(),
    sampleSeed: z.string().trim().min(1).optional(),
    primaryRunId: z.string().trim().min(1).optional(),
    sampleId: z.string().trim().min(1).optional(),
    sourceRunId: z.string().trim().min(1).optional(),
  }),
  z.object({
    action: z.literal('start_run'),
    stage: RunStageEnum.optional(),
    protocolVersionId: z.string(),
    runKind: RunKindEnum,
    provider: LlmProviderEnum,
    modelId: z.string(),
    modelProfileId: z.string().trim().min(1).optional(),
    thinkingLevel: ThinkingLevelEnum,
    serviceTier: ServiceTierEnum.optional(),
    batchFallbackTier: BatchFallbackTierEnum.optional(),
    temperature: z.number().optional(),
    maxOutputTokens: z.number().int().optional(),
    stream: z.boolean().optional(),
    concurrency: z
      .number()
      .int()
      .min(1, 'Concurrency must be an integer between 1 and 10.')
      .max(10, 'Concurrency must be an integer between 1 and 10.'),
    minDelayMs: z.number().int(),
    budgetCapUsd: z.number(),
    targetScope: RunTargetScopeEnum,
    maxRecords: z.number().int().positive().optional(),
    sampleSeed: z.string().trim().min(1).optional(),
    primaryRunId: z.string().trim().min(1).optional(),
    sampleId: z.string().trim().min(1).optional(),
    sourceRunId: z.string().trim().min(1).optional(),
    executeImmediatelyIfMock: z.boolean().optional(),
    confirmedEstimate: z
      .object({
        estimatedCostUsd: z.number(),
        confirmationHash: z.string(),
      })
      .optional(),
    departureReason: z.string().optional(),
    skipPreRunBackup: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('control_run'),
    runId: z.string(),
    controlAction: ControlRunActionEnum,
  }),
  z.object({
    action: z.literal('raise_budget_and_resume'),
    runId: z.string(),
    newBudgetCapUsd: z.number().positive(),
  }),
  z.object({
    action: z.literal('rederive_run'),
    runId: z.string(),
  }),
  z.object({
    action: z.literal('recover_not_assessed'),
    runId: z.string(),
  }),
  z.object({
    action: z.literal('reconcile_run'),
    runId: z.string(),
  }),
  z.object({
    action: z.literal('preview_retry'),
    runId: z.string(),
  }),
  z.object({
    action: z.literal('retry_failed_jobs'),
    runId: z.string(),
    concurrency: z.number().int().positive().optional(),
    includeTechnicalErrors: z.boolean().optional(),
    maxOutputTokens: z.number().int().positive().optional(),
  }),
]);

export const PostReviewActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('record_decision'),
    stage: z.enum(['STAGE_1', 'STAGE_2']).optional(),
    recordId: z.string(),
    decision: z.enum(['INCLUDE', 'EXCLUDE']),
    exclusionCodes: z.array(z.string().trim().min(1).max(64)),
    mode: HumanDecisionModeEnum.optional(),
    rationale: z.string().optional(),
    protocolVersionId: z.string().optional(),
  }),
  z.object({
    action: z.literal('record_stage3_decision'),
    recordId: z.string(),
    qaScores: z.record(z.string().trim().min(1).max(64), z.number()),
    mode: HumanDecisionModeEnum.optional(),
    blind: z.boolean().optional(),
    rationale: z.string().optional(),
    protocolVersionId: z.string().optional(),
  }),
]);
