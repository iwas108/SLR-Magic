import { describe, expect, it } from 'vitest';
import {
  buildBatchGenerateContentRequest,
  computeBatchWorstCaseEstimate,
  GEMINI_BATCH_NON_STREAMING_CAP,
  isFilesApiExpired,
  resolveBatchMaxOutputTokens,
} from '../screening/batch-request-builder';
import type { ModelPrice } from '../screening/types';

const BATCH_PRICE: ModelPrice = {
  modelId: 'gemini-4-argon',
  tier: 'batch',
  effectiveFrom: '2026-10-21',
  inputUsdPerMtok: 1.0,
  outputUsdPerMtok: 5.0,
  cachedInputUsdPerMtok: null,
  tier2ThresholdTokens: null,
  tier2InputUsdPerMtok: null,
  tier2OutputUsdPerMtok: null,
  tier2CachedInputUsdPerMtok: null,
  sourceUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
  retrievedAt: '2026-11-23',
};

const FLEX_PRICE: ModelPrice = {
  ...BATCH_PRICE,
  tier: 'flex',
};

describe('M5.38 batch-request-builder', () => {
  it('detects Files API 48h TTL expiry including buffer and invalid dates', () => {
    expect(isFilesApiExpired('2026-11-21T10:00:00Z', '2026-11-22T10:00:00Z')).toBe(false);
    expect(isFilesApiExpired('2026-11-21T10:00:00Z', '2026-11-23T09:00:00Z')).toBe(true);
    expect(isFilesApiExpired('2026-11-21T10:00:00Z', '2026-11-23T11:00:00Z')).toBe(true);
    expect(isFilesApiExpired('invalid', '2026-11-23T11:00:00Z')).toBe(true);
    expect(isFilesApiExpired('2026-11-21T10:00:00Z', 'invalid')).toBe(true);
  });

  it('caps batch maxOutputTokens at 32768 and handles non-positive values', () => {
    expect(resolveBatchMaxOutputTokens(65_536)).toBe(GEMINI_BATCH_NON_STREAMING_CAP);
    expect(resolveBatchMaxOutputTokens(8_192)).toBe(8_192);
    expect(resolveBatchMaxOutputTokens(0)).toBe(GEMINI_BATCH_NON_STREAMING_CAP);
    expect(resolveBatchMaxOutputTokens(-10)).toBe(GEMINI_BATCH_NON_STREAMING_CAP);
  });

  it('builds JSONL request with and without PDF and thinking config', () => {
    const withPdf = buildBatchGenerateContentRequest({
      key: 'job_1',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      responseSchema: { type: 'object' },
      thinkingLevel: 'HIGH',
      thinkingMode: 'levels',
      maxOutputTokens: 65_536,
      pdfRef: { fileUri: 'files/abc123', mimeType: 'application/pdf' },
    });
    expect(withPdf.key).toBe('job_1');
    expect(withPdf.request.generationConfig.maxOutputTokens).toBe(32_768);
    expect(withPdf.request.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'high' });
    expect(withPdf.request.contents[0]?.parts).toHaveLength(2);
    expect(withPdf.request.contents[0]?.parts[0]).toEqual({
      file_data: { file_uri: 'files/abc123', mime_type: 'application/pdf' },
    });
    expect(withPdf.sanitizedRequestJson).toContain('files/abc123');

    const textOnly = buildBatchGenerateContentRequest({
      key: 'job_2',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      responseSchema: { type: 'object' },
      thinkingLevel: null,
      thinkingMode: 'none',
      maxOutputTokens: 4096,
      pdfRef: null,
    });
    expect(textOnly.request.generationConfig.thinkingConfig).toBeUndefined();
    expect(textOnly.request.contents[0]?.parts).toEqual([{ text: 'usr' }]);
  });

  it('computes expected and worst-case batch cost for Stages 1-3 and Stage 4 fallback', () => {
    const empty = computeBatchWorstCaseEstimate({
      stage: 'STAGE_1',
      recordCount: 0,
      estimatedInputTokens: 0,
      estimatedOutputTokens: 0,
      thinkingAllowancePerRecord: 500,
      batchPrice: BATCH_PRICE,
      fallbackPrice: null,
    });
    expect(empty).toEqual({ expectedCostUsd: 0, worstCaseCostUsd: 0 });

    const s2 = computeBatchWorstCaseEstimate({
      stage: 'STAGE_2',
      recordCount: 10,
      estimatedInputTokens: 100_000,
      estimatedOutputTokens: 10_000,
      thinkingAllowancePerRecord: 1500,
      batchPrice: BATCH_PRICE,
      fallbackPrice: null,
    });
    expect(s2.expectedCostUsd).toBeGreaterThan(0);
    expect(s2.worstCaseCostUsd).toBeGreaterThan(s2.expectedCostUsd);

    const s4 = computeBatchWorstCaseEstimate({
      stage: 'STAGE_4',
      recordCount: 2,
      estimatedInputTokens: 20_000,
      estimatedOutputTokens: 10_000,
      thinkingAllowancePerRecord: 3000,
      batchPrice: BATCH_PRICE,
      fallbackPrice: FLEX_PRICE,
      stage4LiveMaxOutputTokens: 65_536,
    });
    expect(s4.worstCaseCostUsd).toBeGreaterThan(s4.expectedCostUsd);

    const s4DefaultMax = computeBatchWorstCaseEstimate({
      stage: 'STAGE_4',
      recordCount: 1,
      estimatedInputTokens: 10_000,
      estimatedOutputTokens: 5_000,
      thinkingAllowancePerRecord: 3000,
      batchPrice: BATCH_PRICE,
      fallbackPrice: FLEX_PRICE,
    });
    expect(s4DefaultMax.worstCaseCostUsd).toBeGreaterThan(s4DefaultMax.expectedCostUsd);
  });
});
