import { describe, expect, it } from 'vitest';
import { executeInteractionsStreamLoop, type StreamEventPayload } from '@/infra/llm/gemini-interactions-stream';
import type { LlmGenerateRequest } from '@/application/ports/screening-ports';
import { isOutputTokenCutoff } from '@/application/use-cases/run-cutoff-helper';
import { createContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { getEffectiveProjectStageSettings } from '../use-cases/stage-settings-use-cases';

describe('M5.26 Application - Stage 4 Streaming & Segment Continuation', () => {
  const dummyRequest: LlmGenerateRequest = {
    provider: 'GEMINI',
    modelId: 'gemini-4-argon',
    thinkingLevel: 'HIGH',
    systemPrompt: 'sys',
    userPrompt: 'usr',
    responseSchema: {},
    recordId: 'rec-1',
    attemptNumber: 1,
    stage: 'STAGE_4',
    stream: true,
    maxOutputTokens: 65536,
  };

  it('assembles stream chunks and does not duplicate text when terminal output_text is present (Reviewer Requirement 8)', async () => {
    async function* makeStream(): AsyncIterable<StreamEventPayload> {
      yield { event_type: 'step.delta', delta: { type: 'text', text: '{"study_' } };
      yield { event_type: 'step.delta', delta: { type: 'text', text: 'design": "RCT"}' } };
      yield {
        event_type: 'interaction.complete',
        interaction: {
          id: 'inter-1',
          status: 'completed',
          finish_reason: 'STOP',
          output_text: '{"study_design": "RCT"}', // Terminal fallback text
          usage: {
            total_input_tokens: 500,
            total_output_tokens: 25,
            total_thought_tokens: 100,
          },
        },
      };
    }

    const res = await executeInteractionsStreamLoop({
      request: dummyRequest,
      createStreamFn: async () => makeStream(),
      timeoutMs: 1_800_000,
    });

    expect(res.status).toBe('completed');
    expect(res.streamed).toBe(true);
    expect(res.segments).toBe(1);
    // Crucial check: never append both delta chunks and terminal output_text
    expect(res.rawResponseText).toBe('{"study_design": "RCT"}');
    expect(res.outputTokens).toBe(25);
    expect(res.thinkingTokens).toBe(100);
  });

  it('accumulates tokens across 2 segments; summed tokens > 65,536 does not trigger cut-off if final status completed (Reviewer Requirements 2, 3, 4)', async () => {
    let callCount = 0;
    const callTokens: string[] = [];

    async function* makeSegmentStream(continuationTok?: string): AsyncIterable<StreamEventPayload> {
      callCount += 1;
      if (continuationTok) {
        callTokens.push(continuationTok);
      }
      if (callCount === 1) {
        yield { event_type: 'step.delta', delta: { type: 'text', text: '{"part1": "long' } };
        yield {
          event_type: 'interaction.complete',
          interaction: {
            id: 'inter-seg-1',
            status: 'requires_continuation',
            continuation_token: 'tok-continue-1',
            usage: {
              total_input_tokens: 1000,
              total_output_tokens: 35000,
              total_thought_tokens: 2000,
            },
          },
        };
      } else {
        yield { event_type: 'step.delta', delta: { type: 'text', text: ' string", "part2": "end"}' } };
        yield {
          event_type: 'interaction.complete',
          interaction: {
            id: 'inter-seg-2',
            status: 'completed',
            finish_reason: 'STOP',
            usage: {
              total_input_tokens: 1000,
              total_output_tokens: 35000,
              total_thought_tokens: 2000,
            },
          },
        };
      }
    }

    const res = await executeInteractionsStreamLoop({
      request: dummyRequest,
      createStreamFn: async (payload) => makeSegmentStream(payload.continuation_token as string | undefined),
      timeoutMs: 1_800_000,
    });

    expect(res.status).toBe('completed');
    expect(res.segments).toBe(2);
    expect(callCount).toBe(2);
    expect(callTokens).toEqual(['tok-continue-1']);
    expect(res.rawResponseText).toBe('{"part1": "long string", "part2": "end"}');
    // Summed output tokens: 35000 + 35000 = 70000 > 65536
    expect(res.outputTokens).toBe(70000);

    // M5.3.2 rule check: final segment status is completed with STOP -> not a cutoff
    const isCutoff = isOutputTokenCutoff({
      status: res.status,
      finishReason: res.finishReason,
      outputTokens: res.outputTokens,
      thinkingTokens: res.thinkingTokens,
      maxOutputTokens: 65536,
    });
    expect(isCutoff).toBe(false);
  });

  it('caps continuation at 2 segments: if segment 2 requests continuation, returns incomplete and routes to cut-off (Reviewer Requirement 4)', async () => {
    let callCount = 0;

    async function* makeNeverEndingStream(): AsyncIterable<StreamEventPayload> {
      callCount += 1;
      yield { event_type: 'step.delta', delta: { type: 'text', text: `chunk-${callCount} ` } };
      yield {
        event_type: 'interaction.complete',
        interaction: {
          id: `inter-seg-${callCount}`,
          status: 'requires_continuation',
          continuation_token: `tok-${callCount}`,
          usage: {
            total_input_tokens: 500,
            total_output_tokens: 35000,
            total_thought_tokens: 1000,
          },
        },
      };
    }

    const res = await executeInteractionsStreamLoop({
      request: dummyRequest,
      createStreamFn: async () => makeNeverEndingStream(),
      timeoutMs: 1_800_000,
    });

    // Exactly 2 calls made, no 3rd call
    expect(callCount).toBe(2);
    expect(res.segments).toBe(2);
    expect(res.status).toBe('incomplete');
    expect(res.finishReason).toBe('MAX_OUTPUT_TOKENS');
    expect(res.outputTokens).toBe(70000);

    // This incomplete status with MAX_OUTPUT_TOKENS routes to OUTPUT_TOKEN_CUTOFF
    const isCutoff = isOutputTokenCutoff({
      status: res.status,
      finishReason: res.finishReason,
      outputTokens: res.outputTokens,
      thinkingTokens: res.thinkingTokens,
      maxOutputTokens: 65536,
    });
    expect(isCutoff).toBe(true);
  });

  it('retries non-final statuses CONTINUATION_TOKEN_MISSING and UNEXPECTED_INTERACTION_STATUS and logs tokens (Reviewer Requirement 7)', async () => {
    // Case A: requires_continuation but continuation_token is missing
    async function* missingTokenStream(): AsyncIterable<StreamEventPayload> {
      yield {
        event_type: 'interaction.complete',
        interaction: {
          id: 'inter-missing-tok',
          status: 'requires_continuation',
          // no continuation_token
          usage: { total_input_tokens: 300, total_output_tokens: 150, total_thought_tokens: 50 },
        },
      };
    }

    const resMissing = await executeInteractionsStreamLoop({
      request: dummyRequest,
      createStreamFn: async () => missingTokenStream(),
      timeoutMs: 1_800_000,
    });

    expect(resMissing.status).toBe('error');
    expect(resMissing.errorCode).toBe('CONTINUATION_TOKEN_MISSING');
    expect(resMissing.retryable).toBe(true);
    expect(resMissing.inputTokens).toBe(300);
    expect(resMissing.outputTokens).toBe(150);

    // Case B: unexpected status (e.g. unknown or malformed status string)
    async function* unexpectedStatusStream(): AsyncIterable<StreamEventPayload> {
      yield {
        event_type: 'interaction.complete',
        interaction: {
          id: 'inter-unexpected',
          status: 'something_weird',
          usage: { total_input_tokens: 400, total_output_tokens: 200, total_thought_tokens: 60 },
        },
      };
    }

    const resUnexpected = await executeInteractionsStreamLoop({
      request: dummyRequest,
      createStreamFn: async () => unexpectedStatusStream(),
      timeoutMs: 1_800_000,
    });

    expect(resUnexpected.status).toBe('error');
    expect(resUnexpected.errorCode).toBe('UNEXPECTED_INTERACTION_STATUS');
    expect(resUnexpected.retryable).toBe(true);
    expect(resUnexpected.inputTokens).toBe(400);
    expect(resUnexpected.outputTokens).toBe(200);
  });

  it('handles stream failure midway through reading as retryable error with logged tokens', async () => {
    async function* brokenStream(): AsyncIterable<StreamEventPayload> {
      yield { event_type: 'step.delta', delta: { type: 'text', text: 'partial' } };
      throw new Error('Connection reset by peer midway through response stream');
    }

    const resBroken = await executeInteractionsStreamLoop({
      request: dummyRequest,
      createStreamFn: async () => brokenStream(),
      timeoutMs: 1_800_000,
    });

    expect(resBroken.status).toBe('error');
    expect(resBroken.errorCode).toBe('STREAM_READ_FAILED');
    expect(resBroken.retryable).toBe(true);
  });

  it('applies Stage 4 defaults: stream = true and 65,536 max tokens on Argon, while Stage 1 is stream = false', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const p = createProject(container, { name: 'Streaming Settings Project' });
      if (!p.ok) throw new Error('project failed');
      const seeded = seedProtocolFromDocs(container, p.value.id);
      if (!seeded.ok) throw new Error('seed failed');
      const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
      if (!frozen.ok) throw new Error('freeze failed');

      const s4Settings = getEffectiveProjectStageSettings(container, p.value.id, 'STAGE_4');
      const s1Settings = getEffectiveProjectStageSettings(container, p.value.id, 'STAGE_1');
      if (!s4Settings.ok || !s1Settings.ok) throw new Error('settings failed');

      expect(s4Settings.value.stream).toBe(true);
      expect(s4Settings.value.maxOutputTokens).toBe(65536);
      expect(s4Settings.value.modelId).toBe('gemini-4-argon');

      expect(s1Settings.value.stream).toBe(false);
      expect(s1Settings.value.maxOutputTokens).toBe(16384);
    } finally {
      container.close();
    }
  });
});
