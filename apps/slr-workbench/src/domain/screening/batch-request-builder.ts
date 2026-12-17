import { toApiThinkingLevel } from './model-data';
import { computeCallCostUsd } from './prompt-and-cost';
import type { ModelPrice, RunThinkingLevel, ScreeningStage, ThinkingMode } from './types';

export const GEMINI_BATCH_NON_STREAMING_CAP = 32_768;
export const GEMINI_FILES_TTL_MS = 48 * 60 * 60 * 1000;
export const DEFAULT_FILES_TTL_SAFETY_BUFFER_MS = 60 * 60 * 1000;

export function isFilesApiExpired(
  uploadedAtIso: string,
  nowIso: string,
  safetyBufferMs = DEFAULT_FILES_TTL_SAFETY_BUFFER_MS
): boolean {
  const uploadedMs = Date.parse(uploadedAtIso);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(uploadedMs) || Number.isNaN(nowMs)) {
    return true;
  }
  return nowMs - uploadedMs >= GEMINI_FILES_TTL_MS - safetyBufferMs;
}

export function resolveBatchMaxOutputTokens(
  configuredMaxOutputTokens: number,
  nonStreamingCap = GEMINI_BATCH_NON_STREAMING_CAP
): number {
  if (configuredMaxOutputTokens <= 0) {
    return nonStreamingCap;
  }
  return Math.min(configuredMaxOutputTokens, nonStreamingCap);
}

export interface BatchPdfRef {
  readonly fileUri: string;
  readonly mimeType: 'application/pdf';
}

export interface BuildBatchRequestParams {
  readonly key: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly responseSchema: Record<string, unknown>;
  readonly thinkingLevel?: RunThinkingLevel | null;
  readonly thinkingMode?: ThinkingMode;
  readonly maxOutputTokens: number;
  readonly pdfRef?: BatchPdfRef | null;
}

export interface BatchGenerateContentPayload {
  readonly systemInstruction: {
    readonly parts: ReadonlyArray<{ readonly text: string }>;
  };
  readonly contents: ReadonlyArray<{
    readonly role: 'user';
    readonly parts: ReadonlyArray<Record<string, unknown>>;
  }>;
  readonly generationConfig: {
    readonly maxOutputTokens: number;
    readonly responseMimeType: 'application/json';
    readonly responseJsonSchema: Record<string, unknown>;
    readonly thinkingConfig?: {
      readonly thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
    };
  };
}

export interface BuiltBatchJsonlEntry {
  readonly key: string;
  readonly request: BatchGenerateContentPayload;
  readonly sanitizedRequestJson: string;
}

export function buildBatchGenerateContentRequest(
  params: BuildBatchRequestParams
): BuiltBatchJsonlEntry {
  const parts: Record<string, unknown>[] = [];
  if (params.pdfRef) {
    parts.push({
      file_data: {
        file_uri: params.pdfRef.fileUri,
        mime_type: params.pdfRef.mimeType,
      },
    });
  }
  parts.push({ text: params.userPrompt });

  const thinkingConfig =
    params.thinkingMode !== 'none' && params.thinkingLevel
      ? { thinkingLevel: toApiThinkingLevel(params.thinkingLevel) }
      : undefined;

  const request: BatchGenerateContentPayload = {
    systemInstruction: {
      parts: [{ text: params.systemPrompt }],
    },
    contents: [
      {
        role: 'user',
        parts,
      },
    ],
    generationConfig: {
      maxOutputTokens: resolveBatchMaxOutputTokens(params.maxOutputTokens),
      responseMimeType: 'application/json',
      responseJsonSchema: params.responseSchema,
      ...(thinkingConfig ? { thinkingConfig } : {}),
    },
  };

  return {
    key: params.key,
    request,
    sanitizedRequestJson: JSON.stringify({ key: params.key, request }),
  };
}

export function computeBatchWorstCaseEstimate(params: {
  readonly stage: ScreeningStage;
  readonly recordCount: number;
  readonly estimatedInputTokens: number;
  readonly estimatedOutputTokens: number;
  readonly thinkingAllowancePerRecord: number;
  readonly batchPrice: ModelPrice | null;
  readonly fallbackPrice: ModelPrice | null;
  readonly stage4LiveMaxOutputTokens?: number;
}): {
  readonly expectedCostUsd: number;
  readonly worstCaseCostUsd: number;
} {
  const count = Math.max(0, params.recordCount);
  if (count === 0) {
    return { expectedCostUsd: 0, worstCaseCostUsd: 0 };
  }

  const expectedCostUsd = computeCallCostUsd({
    inputTokens: params.estimatedInputTokens,
    outputTokens: params.estimatedOutputTokens,
    thinkingTokens: 0,
    price: params.batchPrice,
  });

  if (params.stage !== 'STAGE_4') {
    const worstCaseOutputTokens = count * (GEMINI_BATCH_NON_STREAMING_CAP + params.thinkingAllowancePerRecord);
    const worstCaseCostUsd = computeCallCostUsd({
      inputTokens: params.estimatedInputTokens,
      outputTokens: worstCaseOutputTokens,
      thinkingTokens: 0,
      price: params.batchPrice,
    });
    return { expectedCostUsd, worstCaseCostUsd };
  }

  const batchCapCostUsd = computeCallCostUsd({
    inputTokens: params.estimatedInputTokens,
    outputTokens: count * GEMINI_BATCH_NON_STREAMING_CAP,
    thinkingTokens: 0,
    price: params.batchPrice,
  });

  const liveMax = params.stage4LiveMaxOutputTokens ?? 65_536;
  const fallbackCostUsd = computeCallCostUsd({
    inputTokens: params.estimatedInputTokens,
    outputTokens: count * (liveMax * 2 + params.thinkingAllowancePerRecord),
    thinkingTokens: 0,
    price: params.fallbackPrice,
  });

  return {
    expectedCostUsd,
    worstCaseCostUsd: Math.round((batchCapCostUsd + fallbackCostUsd) * 1_000_000) / 1_000_000,
  };
}
