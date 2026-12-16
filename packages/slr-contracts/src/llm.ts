import { z } from 'zod';

export const LlmBackendKindSchema = z.enum([
  'OLLAMA',
  'LOCAL_OPENAI',
  'GEMINI',
  'OPENAI',
  'ANTHROPIC',
  'OPENROUTER',
]);

export type LlmBackendKind = z.infer<typeof LlmBackendKindSchema>;

export const LocalEngineFlavorSchema = z.enum([
  'ollama',
  'llama_server',
  'lm_studio',
  'vllm',
]);

export type LocalEngineFlavor = z.infer<typeof LocalEngineFlavorSchema>;

export const ContextTierSchema = z.enum([
  'FULL_TEXT',
  'SECTION_PRIORITIZED',
  'RELEVANT_PAGE_SHARDS',
]);

export type ContextTier = z.infer<typeof ContextTierSchema>;

export const LlmImageAttachmentSchema = z.object({
  pageNumber: z.number().int().min(1),
  mimeType: z.enum(['image/jpeg', 'image/png']),
  base64Data: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export type LlmImageAttachment = z.infer<typeof LlmImageAttachmentSchema>;

export const ModelProfileSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  provider: LlmBackendKindSchema,
  localFlavor: LocalEngineFlavorSchema.optional(),
  baseUrl: z.string().url().optional(),
  modelId: z.string().min(1),
  peerClass: z.string().min(1),
  contextWindowTokens: z.number().int().min(512).default(8192),
  maxOutputTokens: z.number().int().min(128).default(2048),
  temperature: z.number().min(0).max(2).default(0),
  supportsVision: z.boolean().default(false),
  keepAlive: z.string().min(1).optional(),
  apiKeyVaultKey: z.string().min(1).optional(),
  customApiKeyHeader: z.string().min(1).optional(),
  notes: z.string().max(500).optional(),
  inputUsdPerMtok: z.number().min(0).default(0),
  outputUsdPerMtok: z.number().min(0).default(0),
});

export type ModelProfile = z.infer<typeof ModelProfileSchema>;

export const LlmCallTelemetrySchema = z.object({
  inputTokens: z.number().int().min(0).nullable(),
  outputTokens: z.number().int().min(0).nullable(),
  thinkingTokens: z.number().int().min(0).nullable(),
  durationMs: z.number().min(0),
  tokensPerSecond: z.number().min(0),
  costUsd: z.number().min(0),
  isLocal: z.boolean(),
  contextTier: ContextTierSchema.default('FULL_TEXT'),
  strippedReasoningChars: z.number().int().min(0).default(0),
});

export type LlmCallTelemetry = z.infer<typeof LlmCallTelemetrySchema>;
