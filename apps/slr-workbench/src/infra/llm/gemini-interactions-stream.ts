import type { LlmGenerateRequest, LlmGenerateResponse } from '@/application/ports/screening-ports';

export interface StreamEventPayload {
  readonly event_type: string;
  readonly delta?: { readonly type?: string; readonly text?: string } | null;
  readonly interaction?: {
    readonly id?: string | null;
    readonly status?: string | null;
    readonly continuation_token?: string | null;
    readonly finish_reason?: string | null;
    readonly output_text?: string | null;
    readonly model_output?: { readonly text?: string | null } | null;
    readonly usage?: {
      readonly total_input_tokens?: number | null;
      readonly total_output_tokens?: number | null;
      readonly total_thought_tokens?: number | null;
      readonly total_cached_tokens?: number | null;
    } | null;
  } | null;
  readonly error?: { readonly code?: string | number | null; readonly message?: string | null } | null;
}

interface TokenTotals {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  cachedTokens: number;
}

function buildStreamError(
  errorCode: string,
  errorMessage: string,
  tokens: TokenTotals,
  segments: number,
): LlmGenerateResponse {
  return {
    status: 'error', errorCode, errorMessage, retryable: true, rawResponseText: '',
    ...tokens, streamed: true, segments, durationMs: 0,
  };
}

function buildSuccessOrIncomplete(params: {
  status: 'completed' | 'incomplete';
  finishReason: string | null;
  lastSegmentFinishReason: string | null;
  rawResponseText: string;
  tokens: TokenTotals;
  segOutput: number;
  segThought: number;
  segments: number;
  interactionId: string | null;
  usageJson: string | null;
}): LlmGenerateResponse {
  return {
    status: params.status,
    finishReason: params.finishReason,
    rawResponseText: params.rawResponseText,
    ...params.tokens,
    lastSegmentOutputTokens: params.segOutput,
    lastSegmentThinkingTokens: params.segThought,
    lastSegmentFinishReason: params.lastSegmentFinishReason,
    streamed: true,
    segments: params.segments,
    interactionId: params.interactionId,
    usageJson: params.usageJson,
    durationMs: 0,
  };
}

async function consumeStreamSegment(
  stream: AsyncIterable<StreamEventPayload>,
  totals: TokenTotals,
  segments: number,
) {
  const deltas: string[] = [];
  let fallbackText: string | null = null, status: string | null = null;
  let nextContinuationToken: string | null = null, finishReason: string | null = null;
  let interactionId: string | null = null;
  let segInput = 0, segOutput = 0, segThought = 0, segCached = 0;

  try {
    for await (const event of stream) {
      if (event.event_type === 'error') {
        const errCode = event.error?.code ? String(event.error.code) : 'STREAM_ERROR';
        const errMsg = event.error?.message ?? 'Interaction SSE stream returned error event';
        return {
          errorResponse: buildStreamError(errCode, errMsg, {
            inputTokens: totals.inputTokens + segInput, outputTokens: totals.outputTokens + segOutput,
            thinkingTokens: totals.thinkingTokens + segThought, cachedTokens: totals.cachedTokens + segCached,
          }, segments),
        };
      }
      if (event.event_type === 'step.delta' && event.delta?.type === 'text' && typeof event.delta.text === 'string') {
        deltas.push(event.delta.text);
      }
      const inter = event.interaction;
      if (inter) {
        if (inter.id) interactionId = inter.id;
        if (inter.status) status = inter.status;
        if (inter.continuation_token) nextContinuationToken = inter.continuation_token;
        if (inter.finish_reason) finishReason = inter.finish_reason;
        if (inter.output_text && typeof inter.output_text === 'string') fallbackText = inter.output_text;
        else if (inter.model_output?.text && typeof inter.model_output.text === 'string') fallbackText = inter.model_output.text;
        if (inter.usage) {
          segInput = inter.usage.total_input_tokens ?? segInput;
          segOutput = inter.usage.total_output_tokens ?? segOutput;
          segThought = inter.usage.total_thought_tokens ?? segThought;
          segCached = inter.usage.total_cached_tokens ?? segCached;
        }
      }
    }
  } catch (err: unknown) {
    return {
      errorResponse: buildStreamError('STREAM_READ_FAILED', err instanceof Error ? err.message : String(err), {
        inputTokens: totals.inputTokens + segInput, outputTokens: totals.outputTokens + segOutput,
        thinkingTokens: totals.thinkingTokens + segThought, cachedTokens: totals.cachedTokens + segCached,
      }, segments),
    };
  }

  return {
    text: deltas.length > 0 ? deltas.join('') : (fallbackText ?? ''),
    status, nextContinuationToken, finishReason, interactionId,
    segInput, segOutput, segThought, segCached,
  };
}

export async function executeInteractionsStreamLoop(params: {
  readonly request: LlmGenerateRequest;
  readonly createStreamFn: (segmentPayload: Record<string, unknown>, timeoutMs: number) => Promise<AsyncIterable<StreamEventPayload>>;
  readonly timeoutMs: number;
  readonly maxSegments?: number;
}): Promise<LlmGenerateResponse> {
  const maxSegments = params.maxSegments ?? 2;
  let segments = 0;
  let continuationToken: string | undefined;
  const accumulatedTextChunks: string[] = [];
  const totals: TokenTotals = { inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cachedTokens: 0 };
  let lastInteractionId: string | null = null;
  let lastUsageJson: string | null = null;
  let lastSegOutput = 0, lastSegThought = 0;
  let lastSegFinishReason: string | null = null;

  while (segments < maxSegments) {
    segments += 1;
    let stream: AsyncIterable<StreamEventPayload>;
    try {
      stream = await params.createStreamFn({ stream: true, ...(continuationToken ? { continuation_token: continuationToken } : {}) }, params.timeoutMs);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const code = /503|unavailable|capacity/i.test(errMsg) ? '503' : /429|resource_exhausted|quota/i.test(errMsg) ? '429' : '500';
      return buildStreamError(code, errMsg, totals, segments);
    }

    const seg = await consumeStreamSegment(stream, totals, segments);
    if ('errorResponse' in seg && seg.errorResponse) return seg.errorResponse;

    accumulatedTextChunks.push(seg.text);
    totals.inputTokens += seg.segInput;
    totals.outputTokens += seg.segOutput;
    totals.thinkingTokens += seg.segThought;
    totals.cachedTokens += seg.segCached;
    if (seg.interactionId) lastInteractionId = seg.interactionId;
    lastSegOutput = seg.segOutput;
    lastSegThought = seg.segThought;
    lastSegFinishReason = seg.finishReason;
    lastUsageJson = JSON.stringify({
      promptTokens: totals.inputTokens,
      candidatesTokenCount: totals.outputTokens,
      thoughtTokens: totals.thinkingTokens,
      totalTokenCount: totals.inputTokens + totals.outputTokens + totals.thinkingTokens,
    });

    if (seg.status === 'requires_continuation') {
      if (segments >= maxSegments) {
        return buildSuccessOrIncomplete({
          status: 'incomplete', finishReason: 'MAX_OUTPUT_TOKENS', lastSegmentFinishReason: 'MAX_OUTPUT_TOKENS',
          rawResponseText: accumulatedTextChunks.join(''), tokens: totals,
          segOutput: seg.segOutput, segThought: seg.segThought, segments,
          interactionId: lastInteractionId, usageJson: lastUsageJson,
        });
      }
      if (!seg.nextContinuationToken) {
        return buildStreamError('CONTINUATION_TOKEN_MISSING', 'Segment returned status requires_continuation but continuation_token was missing', totals, segments);
      }
      continuationToken = seg.nextContinuationToken;
      continue;
    }

    if (seg.status === 'completed' || seg.status === 'incomplete') {
      return buildSuccessOrIncomplete({
        status: seg.status, finishReason: seg.finishReason, lastSegmentFinishReason: seg.finishReason,
        rawResponseText: accumulatedTextChunks.join(''), tokens: totals,
        segOutput: seg.segOutput, segThought: seg.segThought, segments,
        interactionId: lastInteractionId, usageJson: lastUsageJson,
      });
    }

    return buildStreamError('UNEXPECTED_INTERACTION_STATUS', `Interaction finished with unexpected status "${seg.status ?? 'missing'}"`, totals, segments);
  }

  return buildSuccessOrIncomplete({
    status: 'incomplete', finishReason: 'MAX_OUTPUT_TOKENS', lastSegmentFinishReason: lastSegFinishReason ?? 'MAX_OUTPUT_TOKENS',
    rawResponseText: accumulatedTextChunks.join(''), tokens: totals,
    segOutput: lastSegOutput, segThought: lastSegThought, segments,
    interactionId: lastInteractionId, usageJson: lastUsageJson,
  });
}
