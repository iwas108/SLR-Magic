import type { ModelProfile } from '@slr-magic/contracts';
import type { ModelProfileTestResult } from '@/domain/llm/model-hub-types';
import type { Result } from '@/domain/shared/result';

export interface PromptLabModelRunnerPort {
  generateWithProfile(input: {
    readonly profile: ModelProfile;
    readonly systemPrompt: string;
    readonly userPrompt: string;
    readonly responseSchema?: Record<string, unknown>;
    readonly maxOutputTokens?: number;
    readonly temperatureOverride?: number;
    readonly recordId?: string;
    readonly timeoutMs?: number;
  }): Promise<ModelProfileTestResult>;
}

export interface EmbeddingRunnerPort {
  embedTexts(input: {
    readonly profile: ModelProfile;
    readonly texts: readonly string[];
    readonly timeoutMs?: number;
  }): Promise<Result<readonly (readonly number[])[]>>;
}
