import type {
  LlmGenerateRequest,
  LlmGenerateResponse,
} from '@/application/ports';

export interface InteractionUsage {
  readonly total_input_tokens?: number;
  readonly total_output_tokens?: number;
  readonly total_thought_tokens?: number;
  readonly total_cached_tokens?: number;
}

export interface InteractionResult {
  readonly id?: string;
  readonly status?: string;
  readonly output_text?: string;
  readonly usage?: InteractionUsage;
  readonly finish_reason?: string;
  readonly outputs?: ReadonlyArray<{ readonly finish_reason?: string }>;
}

export function mapInteractionResponse(
  interaction: InteractionResult,
  request: LlmGenerateRequest,
  built: { readonly sanitizedRequestJson?: string | null },
  activeFileUri: string | null,
  durationMs: number
): LlmGenerateResponse {
  const rawResponseText = interaction.output_text ?? '';
  const usage = interaction.usage;
  const hasUsage = Boolean(
    usage &&
      (usage.total_input_tokens !== undefined ||
        usage.total_output_tokens !== undefined ||
        usage.total_thought_tokens !== undefined)
  );
  const finishReason =
    interaction.finish_reason ?? interaction.outputs?.[0]?.finish_reason ?? null;

  const totalOutputAndThinking =
    (usage?.total_output_tokens ?? 0) + (usage?.total_thought_tokens ?? 0);
  const isTokenReason =
    typeof finishReason === 'string' &&
    /^(?:MAX_TOKENS|MAX_OUTPUT_TOKENS|length)$/i.test(finishReason.trim());
  const isTokenLimitExhausted =
    typeof request.maxOutputTokens === 'number' &&
    request.maxOutputTokens > 0 &&
    totalOutputAndThinking >= Math.floor(request.maxOutputTokens * 0.99);
  const isCutoff = isTokenReason || isTokenLimitExhausted;

  const inputMethod: 'inline' | 'files' | 'text_only' = request.pdfDocument
    ? request.pdfDocument.mode
    : 'text_only';

  const baseResponse = {
    rawResponseText,
    inputTokens: hasUsage ? (usage!.total_input_tokens ?? null) : null,
    outputTokens: hasUsage ? (usage!.total_output_tokens ?? null) : null,
    thinkingTokens: hasUsage ? (usage!.total_thought_tokens ?? null) : null,
    cachedTokens: hasUsage ? (usage!.total_cached_tokens ?? null) : null,
    durationMs,
    interactionId: interaction.id ?? null,
    inputMethod,
    pdfSha256: request.pdfDocument?.sha256Hex ?? null,
    fileUri: activeFileUri ?? request.pdfDocument?.fileUri ?? null,
    usageJson: hasUsage ? JSON.stringify(usage) : null,
    rawRequestJson: built.sanitizedRequestJson ?? null,
    sdkVersion: '2.30.0',
    finishReason,
  };

  if (interaction.status === 'failed' || interaction.status === 'cancelled') {
    return {
      ...baseResponse,
      status: 'error',
      errorCode: 'INTERACTION_FAILED',
      errorMessage: `Interaction ended with status ${interaction.status}`,
      retryable: true,
    };
  }

  if (interaction.status !== 'completed' && interaction.status !== 'incomplete') {
    return {
      ...baseResponse,
      status: 'error',
      errorCode: 'UNEXPECTED_INTERACTION_STATUS',
      errorMessage: `Interaction ended with unexpected status: ${interaction.status ?? 'missing'}`,
      retryable: true,
    };
  }

  if (interaction.status === 'incomplete') {
    if (!isCutoff) {
      return {
        ...baseResponse,
        status: 'error',
        errorCode: 'INCOMPLETE_RESPONSE',
        errorMessage: 'Interaction ended with status incomplete without reaching token limit',
        retryable: true,
      };
    }

    return {
      ...baseResponse,
      status: 'incomplete',
      finishReason: finishReason ?? (isTokenLimitExhausted ? 'MAX_OUTPUT_TOKENS' : null),
    };
  }

  // interaction.status === 'completed'
  if (isTokenReason) {
    return {
      ...baseResponse,
      status: 'incomplete',
      finishReason,
    };
  }

  return {
    ...baseResponse,
    status: 'completed',
  };
}
