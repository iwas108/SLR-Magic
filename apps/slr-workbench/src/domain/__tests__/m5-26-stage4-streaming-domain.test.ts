import { describe, expect, it } from 'vitest';
import {
  computeProtocolComponentHashes,
  type ProtocolStageSettingsSnapshot,
  DEFAULT_ELIGIBILITY_CRITERIA,
} from '../protocol/protocol-version';
import { isOutputTokenCutoff } from '@/application/use-cases/run-cutoff-helper';
import {
  getEffectiveModelOutputTokenLimit,
} from '../screening/stage-settings-types';
import {
  resolveLlmCallTimeoutMs,
  STAGE_4_STREAM_TIMEOUT_MS,
  isRetryableErrorCode,
} from '../screening/retry-policy';
import { estimateStageRunCost } from '../screening/prompt-and-cost';
import { generateStage4ResponseSchema } from '../protocol/codebook-renderer';
import type { ModelSpec, ModelPrice } from '../screening/model-types';
import type { Codebook } from '@/domain/protocol/codebook-types';

describe('M5.26 Domain - Stage 4 Streaming, Hash Schemes, and Cut-off Rules', () => {
  const baseStageSettingsSnapshot: ProtocolStageSettingsSnapshot = {
    stage1: {
      stageGroup: 'STAGE_1',
      settingsVersionId: 'set-s1-1',
      version: 1,
      modelId: 'gemini-3.8-flash',
      serviceTier: 'flex',
      thinkingLevel: 'HIGH',
      maxOutputTokens: 16384,
      stream: false,
    },
    stages24: {
      stageGroup: 'STAGES_2_4',
      settingsVersionId: 'set-s24-1',
      version: 1,
      modelId: 'gemini-3.8-pro',
      serviceTier: 'flex',
      thinkingLevel: 'HIGH',
      maxOutputTokens: 32768,
      stream: false,
    },
    stage4: {
      stageGroup: 'STAGE_4',
      settingsVersionId: 'set-s4-1',
      version: 1,
      modelId: 'gemini-4-argon',
      serviceTier: 'flex',
      thinkingLevel: 'HIGH',
      maxOutputTokens: 65536,
      stream: true,
    },
  };

  const sampleCodebook: Codebook = {
    codebook_id: 'cb-test',
    version: '2.0.0',
    unit_of_analysis: 'study',
    global_rules: [],
    fields: [],
  };

  const dummyStage4Schema = generateStage4ResponseSchema(sampleCodebook);

  const baseInput = {
    semver: '1.0.0',
    criteria: DEFAULT_ELIGIBILITY_CRITERIA,
    codebook: sampleCodebook,
    qaThresholds: { highMin: 6, moderateMin: 4 },
    prompts: {
      stage1: { systemPrompt: 's1-sys', userPrompt: 's1-usr' },
      stage2: { systemPrompt: 's2-sys', userPrompt: 's2-usr' },
      stage3: { systemPrompt: 's3-sys', userPrompt: 's3-usr' },
      stage4: { systemPrompt: 's4-sys {{codebook}}', userPrompt: 's4-usr' },
    },
    schemas: {
      stage1: {},
      stage2: {},
      stage3: {},
      stage4: dummyStage4Schema,
    },
  };

  describe('Hash scheme versioning (Reviewer Requirement 1)', () => {
    it('Scheme 1 ignores stageSettingsSnapshot; frozen hashes remain unchanged', () => {
      const hashes1 = computeProtocolComponentHashes({
        ...baseInput,
        hashScheme: 1,
        stageSettingsSnapshot: undefined,
      });
      const hashes2 = computeProtocolComponentHashes({
        ...baseInput,
        hashScheme: 1,
        stageSettingsSnapshot: baseStageSettingsSnapshot,
      });

      expect(hashes1.overallSha256).toBe(hashes2.overallSha256);
      expect(hashes1.stageSettingsSha256).toBeUndefined();
    });

    it('Scheme 2 includes stage settings; changes to Stage 4 stream or maxOutputTokens produce a different hash', () => {
      const hashesScheme2 = computeProtocolComponentHashes({
        ...baseInput,
        hashScheme: 2,
        stageSettingsSnapshot: baseStageSettingsSnapshot,
      });
      expect(hashesScheme2.stageSettingsSha256).toBeDefined();

      const changedStage4Snapshot: ProtocolStageSettingsSnapshot = {
        ...baseStageSettingsSnapshot,
        stage4: {
          ...baseStageSettingsSnapshot.stage4!,
          maxOutputTokens: 32768,
          stream: false,
        },
      };

      const hashesChanged = computeProtocolComponentHashes({
        ...baseInput,
        hashScheme: 2,
        stageSettingsSnapshot: changedStage4Snapshot,
      });
      expect(hashesChanged.overallSha256).not.toBe(hashesScheme2.overallSha256);
      expect(hashesChanged.stageSettingsSha256).not.toBe(hashesScheme2.stageSettingsSha256);
    });
  });

  describe('Cut-off rule for completed status (Reviewer Requirement 2)', () => {
    it('completed status only triggers cut-off on token finish reasons', () => {
      // completed with 65,000 / 65,536 (>= 99%) but finishReason is STOP -> NOT cut-off
      expect(
        isOutputTokenCutoff({
          status: 'completed',
          finishReason: 'STOP',
          outputTokens: 65000,
          thinkingTokens: 0,
          maxOutputTokens: 65536,
        })
      ).toBe(false);

      // completed with MAX_TOKENS finishReason -> IS cut-off
      expect(
        isOutputTokenCutoff({
          status: 'completed',
          finishReason: 'MAX_TOKENS',
          outputTokens: 65000,
          thinkingTokens: 0,
          maxOutputTokens: 65536,
        })
      ).toBe(true);

      // incomplete with output + thinking >= 99% of maxOutputTokens -> IS cut-off
      expect(
        isOutputTokenCutoff({
          status: 'incomplete',
          finishReason: 'STOP',
          outputTokens: 65000,
          thinkingTokens: 0,
          maxOutputTokens: 65536,
        })
      ).toBe(true);

      // incomplete with output + thinking < 99% and non-token finishReason -> NOT cut-off (retryable)
      expect(
        isOutputTokenCutoff({
          status: 'incomplete',
          finishReason: 'OTHER',
          outputTokens: 10000,
          thinkingTokens: 0,
          maxOutputTokens: 65536,
        })
      ).toBe(false);
    });
  });

  describe('Effective model output token limit (Reviewer Requirement 6)', () => {
    const argonSpec: ModelSpec = {
      modelId: 'gemini-4-argon',
      allowedThinkingLevels: ['high', 'medium', 'low'],
      defaultThinkingLevel: 'high',
      flexSupported: 'yes',
      outputAllowanceTokens: 32768,
      streamingOutputTokenLimit: 65536,
      thinkingAllowanceByLevel: { high: 3000 },
      sourceUrl: 'test',
      retrievedAt: '2026-01-01',
    };

    it('returns streamingOutputTokenLimit (65,536) when stream is true', () => {
      expect(getEffectiveModelOutputTokenLimit(32768, argonSpec, true)).toBe(65536);
    });

    it('returns outputTokenLimit (32,768) when stream is false', () => {
      expect(getEffectiveModelOutputTokenLimit(32768, argonSpec, false)).toBe(32768);
    });

    it('falls back to default limit if model spec has no streaming limit', () => {
      const flashSpec: ModelSpec = {
        modelId: 'gemini-3.8-flash',
        allowedThinkingLevels: ['high', 'low'],
        defaultThinkingLevel: 'high',
        flexSupported: 'yes',
        outputAllowanceTokens: 16384,
        thinkingAllowanceByLevel: { high: 3000 },
        sourceUrl: 'test',
        retrievedAt: '2026-01-01',
      };
      expect(getEffectiveModelOutputTokenLimit(16384, flashSpec, true)).toBe(16384);
    });
  });

  describe('Streaming timeouts and retry policy (Reviewer Requirements 5 & 7)', () => {
    it('applies tier deadline for non-streaming (flex 30 min, standard 5 min) and 30 min for streaming', () => {
      expect(resolveLlmCallTimeoutMs({ stream: false, serviceTier: 'flex' })).toBe(1_800_000);
      expect(resolveLlmCallTimeoutMs({ stream: false, serviceTier: 'standard' })).toBe(300_000);
      expect(resolveLlmCallTimeoutMs({ stream: true, serviceTier: 'standard' })).toBe(1_800_000);
      expect(resolveLlmCallTimeoutMs({ stream: true, serviceTier: 'flex' })).toBe(1_800_000);
      expect(resolveLlmCallTimeoutMs({ stream: true })).toBe(STAGE_4_STREAM_TIMEOUT_MS);
    });

    it('marks CONTINUATION_TOKEN_MISSING and UNEXPECTED_INTERACTION_STATUS as retryable', () => {
      expect(isRetryableErrorCode('CONTINUATION_TOKEN_MISSING')).toBe(true);
      expect(isRetryableErrorCode('UNEXPECTED_INTERACTION_STATUS')).toBe(true);
      expect(isRetryableErrorCode('OUTPUT_TOKEN_CUTOFF')).toBe(false);
    });
  });

  describe('Stage 4 cost estimation 2-segment worst case (Reviewer Requirement 4)', () => {
    it('models 2-segment worst case (2 * maxOutputTokens) when Stage 4 is streaming', () => {
      const mockSpec: ModelSpec = {
        modelId: 'gemini-4-argon',
        allowedThinkingLevels: ['high'],
        defaultThinkingLevel: 'high',
        flexSupported: 'yes',
        outputAllowanceTokens: 32768,
        streamingOutputTokenLimit: 65536,
        thinkingAllowanceByLevel: { high: 3000 },
        sourceUrl: 'test',
        retrievedAt: '2026-01-01',
      };

      const mockPrice: ModelPrice = {
        modelId: 'gemini-4-argon',
        tier: 'flex',
        effectiveFrom: '2026-01-01T00:00:00Z',
        inputUsdPerMtok: 1.0,
        outputUsdPerMtok: 4.0,
        cachedInputUsdPerMtok: 0.5,
        tier2ThresholdTokens: null,
        tier2InputUsdPerMtok: null,
        tier2OutputUsdPerMtok: null,
        tier2CachedInputUsdPerMtok: null,
        sourceUrl: 'test',
        retrievedAt: '2026-01-01',
      };

      const est = estimateStageRunCost({
        stage: 'STAGE_4',
        recordCount: 1,
        systemPrompt: 'sys',
        totalRenderedPromptChars: 1000,
        totalPdfPages: 10,
        modelSpec: mockSpec,
        activePrice: mockPrice,
        thinkingLevel: 'HIGH',
        pastUsage: null,
        stage2PastUsage: null,
        maxOutputTokens: 65536,
        stream: true,
      });

      expect(est.outputAllowanceTokens).toBe(131072);
      expect(est.thinkingAllowanceTokens).toBe(3000);
      expect(est.estimatedOutputTokens).toBe(131072 + 3000);
    });
  });
});
