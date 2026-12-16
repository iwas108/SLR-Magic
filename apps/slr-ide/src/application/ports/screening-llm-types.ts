import type { InteractionsPdfInput } from '@/domain/screening/interactions-request-builder';
import type {
  LlmProviderName,
  RunThinkingLevel,
  ScreeningStage,
  ServiceTier,
} from '@/domain/screening/types';

export interface ApiModelSummary {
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
}

export interface LlmGenerateRequest {
  readonly provider: LlmProviderName;
  readonly modelId: string;
  readonly thinkingLevel: RunThinkingLevel;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly responseSchema: Record<string, unknown>;
  readonly recordId: string;
  readonly attemptNumber: number;
  readonly stage?: ScreeningStage;
  readonly temperature?: number;
  readonly serviceTier?: ServiceTier;
  readonly maxOutputTokens?: number;
  readonly stream?: boolean;
  readonly pdfDocument?: InteractionsPdfInput | null;
  readonly baseUrl?: string;
  readonly apiKey?: string;
  readonly apiKeyVaultKey?: string;
  readonly customApiKeyHeader?: string;
  readonly numCtx?: number;
  readonly keepAlive?: string;
  readonly timeoutMs?: number;
  readonly idleTimeoutMs?: number;
  readonly jsonMode?: 'json_object' | 'json_schema';
  readonly visionImages?: ReadonlyArray<{
    readonly pageNumber: number;
    readonly mimeType: 'image/jpeg' | 'image/png';
    readonly base64Data: string;
  }>;
  readonly extraHeaders?: Readonly<Record<string, string>>;
}

export interface LlmGenerateResponse {
  readonly status: 'completed' | 'incomplete' | 'error' | 'not_sent';
  readonly rawResponseText: string;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly thinkingTokens: number | null;
  readonly durationMs: number;
  readonly cachedTokens?: number | null;
  readonly streamed?: boolean;
  readonly segments?: number;
  readonly interactionId?: string | null;
  readonly inputMethod?: 'inline' | 'files' | 'text_only' | null;
  readonly pdfSha256?: string | null;
  readonly fileUri?: string | null;
  readonly usageJson?: string | null;
  readonly rawRequestJson?: string | null;
  readonly sdkVersion?: string | null;
  readonly errorCode?: string | null;
  readonly errorMessage?: string | null;
  readonly retryable?: boolean;
  readonly finishReason?: string | null;
  readonly lastSegmentOutputTokens?: number | null;
  readonly lastSegmentThinkingTokens?: number | null;
  readonly lastSegmentFinishReason?: string | null;
  readonly isOverload?: boolean;
  readonly reasoningTrace?: string | null;
  readonly tokensPerSecond?: number | null;
  readonly costUsd?: number | null;
  readonly strippedReasoningChars?: number | null;
}
