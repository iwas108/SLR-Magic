import { findActivePrice, fromApiThinkingLevel } from '@/domain/screening/model-data';
import { computeCallCostUsd } from '@/domain/screening/prompt-and-cost';
import type {
  ConnectionTestErrorStage,
  ConnectionTestRecord,
  ConnectionTestStatus,
  RunThinkingLevel,
  ServiceTier,
} from '@/domain/screening/types';
import { generateUlid } from '@/domain/shared/ulid';
import type { LlmGenerateResponse } from '../ports/screening-ports';
import type { ScreeningUseCaseDeps } from './screening-dto';

export interface TestGeminiConnectionResult {
  readonly id: string;
  readonly status: ConnectionTestStatus;
  readonly model: string;
  readonly serviceTier: 'standard' | 'flex';
  readonly temperature: number;
  readonly thinkingLevel: RunThinkingLevel | null;
  readonly maxOutputTokens: number;
  readonly countedInputTokens: number | null;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly thinkingTokens: number | null;
  readonly costUsd: number | null;
  readonly durationMs: number | null;
  readonly interactionId: string | null;
}

export type TestGeminiConnectionOutcome =
  | { readonly ok: true; readonly value: TestGeminiConnectionResult }
  | { readonly ok: false; readonly error: string; readonly stage: ConnectionTestErrorStage };

const TEST_SYSTEM_PROMPT = 'Respond strictly in JSON format.';
const TEST_USER_PROMPT = 'Respond with JSON: {"status": "ok"}';
const TEST_SCHEMA = { type: 'object', properties: { status: { type: 'string' } }, required: ['status'] };

function sanitizeErrorMessage(msg: string): string {
  return msg.replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_KEY]');
}

function buildTestRecord(params: {
  readonly id: string;
  readonly model: string;
  readonly serviceTier?: ServiceTier;
  readonly thinkingLevel: RunThinkingLevel | null;
  readonly countedInputTokens: number | null;
  readonly status: ConnectionTestStatus;
  readonly errorStage: ConnectionTestErrorStage | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly durationMs: number | null;
  readonly nowIso: string;
  readonly generateRes?: Partial<LlmGenerateResponse> | null;
  readonly costUsd?: number | null;
}): ConnectionTestRecord {
  const g = params.generateRes;
  return {
    id: params.id,
    model: params.model,
    serviceTier: params.serviceTier ?? 'standard',
    temperature: 1.0,
    thinkingLevel: params.thinkingLevel,
    maxOutputTokens: 1024,
    countedInputTokens: params.countedInputTokens,
    status: params.status,
    errorStage: params.errorStage,
    errorCode: params.errorCode,
    errorMessage: params.errorMessage ? sanitizeErrorMessage(params.errorMessage) : null,
    interactionId: g?.interactionId ?? null,
    inputTokens: g?.inputTokens ?? null,
    outputTokens: g?.outputTokens ?? null,
    thinkingTokens: g?.thinkingTokens ?? null,
    cachedTokens: g?.cachedTokens ?? null,
    usageJson: g?.usageJson ?? null,
    rawRequestJson: g?.rawRequestJson ?? null,
    rawResponseText: g?.rawResponseText ?? null,
    costUsd: params.costUsd ?? null,
    durationMs: params.durationMs,
    sdkVersion: g?.sdkVersion ?? '2.30.0',
    createdAt: params.nowIso,
  };
}

export async function testGeminiConnection(
  deps: ScreeningUseCaseDeps,
  modelId?: string,
  serviceTier: 'standard' | 'flex' = 'standard'
): Promise<TestGeminiConnectionOutcome> {
  const startedMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  const testId = generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));

  const resolvedModelId =
    modelId || deps.screening.listLatestApiModels()[0]?.modelId;
  if (!resolvedModelId) {
    const errMsg = 'No model specified or available for connection test';
    deps.screening.insertConnectionTest(
      buildTestRecord({
        id: testId, model: 'unknown', serviceTier, thinkingLevel: null,
        countedInputTokens: null, status: 'error', errorStage: 'count',
        errorCode: 'NO_MODEL', errorMessage: errMsg, durationMs: 1, nowIso,
      })
    );
    return { ok: false, error: errMsg, stage: 'count' };
  }
  const activeModelId = resolvedModelId;

  const spec = deps.screening.findModelSpec(activeModelId);
  if (!spec || (spec.thinkingMode !== 'none' && !spec.defaultThinkingLevel)) {
    const errMsg = `Model ${activeModelId} has no default thinking level configured (needs data).`;
    deps.screening.insertConnectionTest(
      buildTestRecord({
        id: testId,
        model: activeModelId,
        serviceTier,
        thinkingLevel: null,
        countedInputTokens: null,
        status: 'error',
        errorStage: 'count',
        errorCode: 'NEEDS_DATA',
        errorMessage: errMsg,
        durationMs: 1,
        nowIso,
      })
    );
    return { ok: false, error: errMsg, stage: 'count' };
  }

  const thinkingLevel: RunThinkingLevel | null =
    spec.thinkingMode === 'none'
      ? null
      : fromApiThinkingLevel(spec.defaultThinkingLevel!);

  const countedInputTokens: number | null = null;

  try {
    const res = await deps.llmProvider.generate({
      provider: 'GEMINI',
      modelId: activeModelId,
      thinkingLevel: thinkingLevel ?? 'LOW',
      temperature: 1.0,
      serviceTier,
      maxOutputTokens: 1024,
      systemPrompt: TEST_SYSTEM_PROMPT,
      userPrompt: TEST_USER_PROMPT,
      responseSchema: TEST_SCHEMA,
      recordId: 'connection-test',
      attemptNumber: 1,
    });

    const durationMs = Math.max(1, deps.clock.nowMs() - startedMs);

    if (res.status === 'error') {
      const errMsg = sanitizeErrorMessage(res.errorMessage ?? 'Gemini generation error');
      deps.screening.insertConnectionTest(
        buildTestRecord({
          id: testId,
          model: activeModelId,
          serviceTier,
          thinkingLevel,
          countedInputTokens,
          status: 'error',
          errorStage: 'generate',
          errorCode: res.errorCode ?? null,
          errorMessage: errMsg,
          durationMs,
          nowIso,
          generateRes: res,
        })
      );
      return { ok: false, error: errMsg, stage: 'generate' };
    }

    if (res.status === 'incomplete') {
      const errMsg = 'Response incomplete (maxOutputTokens reached)';
      deps.screening.insertConnectionTest(
        buildTestRecord({
          id: testId,
          model: activeModelId,
          serviceTier,
          thinkingLevel,
          countedInputTokens,
          status: 'incomplete',
          errorStage: 'generate',
          errorCode: null,
          errorMessage: errMsg,
          durationMs,
          nowIso,
          generateRes: res,
        })
      );
      return { ok: false, error: errMsg, stage: 'generate' };
    }

    const prices = deps.screening.findModelPrices(activeModelId);
    const price = findActivePrice(prices, activeModelId, serviceTier, nowIso);
    const costUsd = computeCallCostUsd({
      inputTokens: res.inputTokens ?? 0, // invariant-ok: fallback to 0 for connection test cost summary
      outputTokens: res.outputTokens ?? 0, // invariant-ok: fallback to 0 for connection test cost summary
      thinkingTokens: res.thinkingTokens ?? 0, // invariant-ok: fallback to 0 for connection test cost summary
      cachedTokens: res.cachedTokens ?? 0, // invariant-ok: fallback to 0 for connection test cost summary
      price,
    });

    deps.screening.insertConnectionTest(
      buildTestRecord({
        id: testId,
        model: activeModelId,
        serviceTier,
        thinkingLevel,
        countedInputTokens,
        status: 'completed',
        errorStage: null,
        errorCode: null,
        errorMessage: null,
        durationMs,
        nowIso,
        generateRes: res,
        costUsd,
      })
    );

    return {
      ok: true,
      value: {
        id: testId,
        status: 'completed',
        model: activeModelId,
        serviceTier,
        temperature: 1.0,
        thinkingLevel,
        maxOutputTokens: 1024,
        countedInputTokens,
        inputTokens: res.inputTokens,
        outputTokens: res.outputTokens,
        thinkingTokens: res.thinkingTokens,
        costUsd,
        durationMs,
        interactionId: res.interactionId ?? null,
      },
    };
  } catch (genErr: unknown) {
    const durationMs = Math.max(1, deps.clock.nowMs() - startedMs);
    const errMsg = sanitizeErrorMessage(
      genErr instanceof Error ? genErr.message : String(genErr)
    );
    deps.screening.insertConnectionTest(
      buildTestRecord({
        id: testId,
        model: activeModelId,
        serviceTier,
        thinkingLevel,
        countedInputTokens,
        status: 'error',
        errorStage: 'generate',
        errorCode: null,
        errorMessage: errMsg,
        durationMs,
        nowIso,
      })
    );
    return { ok: false, error: errMsg, stage: 'generate' };
  }
}
