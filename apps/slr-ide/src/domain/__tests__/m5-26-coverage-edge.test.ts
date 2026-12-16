import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { estimateStageRunCost } from '../screening/prompt-and-cost';
import { buildInteractionsRequest } from '../screening/interactions-request-builder';
import {
  createInitialProtocolVersion,
  freezeProtocolVersion,
  updateDraftProtocolVersion,
  createAmendedDraftProtocolVersion,
} from '../protocol/protocol-lifecycle';
import {
  DEFAULT_ELIGIBILITY_CRITERIA,
  DEFAULT_QA_THRESHOLDS,
  type ProtocolPrompts,
  type ProtocolVersion,
} from '../protocol/protocol-version';
import type { Codebook } from '../protocol/codebook-types';
import type { ModelPrice, ModelSpec } from '../screening/types';
import { diffProtocolVersions, diffFindsChangesForStage } from '../protocol/protocol-diff';
import { evaluateRetryDecision } from '../screening/retry-policy';

const repoRoot = path.resolve(__dirname, '../../../');
const codebookV1Json = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'docs/codebook_v1.json'), 'utf8')
) as Codebook;

const samplePrompts: ProtocolPrompts = {
  stage1: { systemPrompt: 'Stage 1 system', userPrompt: 'Stage 1 user {{paper_title}}' },
  stage2: { systemPrompt: 'Stage 2 system', userPrompt: 'Stage 2 user {{paper_full_text}}' },
  stage3: { systemPrompt: 'Stage 3 system', userPrompt: 'Stage 3 user {{paper_full_text}}' },
  stage4: { systemPrompt: 'Stage 4 header\n{{codebook_rendered}}\nFooter', userPrompt: 'Stage 4 user {{paper_full_text}}' },
};

const stage1to3Schemas = {
  stage1: { type: 'object', properties: { EC1: { type: 'string' } } },
  stage2: { type: 'object', properties: { EC4: { type: 'string' } } },
  stage3: { type: 'object', properties: { QA1: { type: 'string' } } },
};

describe('M5.26 Domain Coverage Edge Cases', () => {
  it('exercises Stage 4 non-streaming past usage cost estimation branch', () => {
    const mockSpec: ModelSpec = {
      modelId: 'gemini-4-argon',
      version: 1,
      outputAllowanceTokens: 4096,
      streamingOutputTokenLimit: 65536,
      thinkingAllowanceByLevel: { high: 3000 },
      flexSupported: 'yes',
      defaultThinkingLevel: 'high',
      allowedThinkingLevels: ['low', 'medium', 'high'],
      thinkingMode: 'levels',
      sourceUrl: 'test',
      retrievedAt: '2026-01-01',
      createdAt: '2026-01-01',
    };

    const mockPrice: ModelPrice = {
      modelId: 'gemini-4-argon',
      tier: 'standard',
      effectiveFrom: '2026-01-01T00:00:00Z',
      inputUsdPerMtok: 2.0,
      outputUsdPerMtok: 10.0,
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
      pastUsage: {
        callCount: 5,
        meanInputTokens: 1000,
        meanOutputTokens: 2000,
        meanThinkingTokens: 0,
      },
      stage2PastUsage: null,
      stream: false,
    });

    expect(est.estimateSourceLabel).toBe('from Stage 4 usage (5 calls)');
  });

  it('exercises stream option in buildInteractionsRequest', () => {
    const payloadStreamTrue = buildInteractionsRequest({
      modelId: 'gemini-4-argon',
      systemPrompt: 'sys',
      userPrompt: 'prompt',
      responseSchema: { type: 'object' },
      maxOutputTokens: 65536,
      thinkingLevel: 'HIGH',
      serviceTier: 'flex',
      temperature: 0,
      stream: true,
    });
    expect(payloadStreamTrue.wirePayload.stream).toBe(true);

    const payloadStreamFalse = buildInteractionsRequest({
      modelId: 'gemini-4-argon',
      systemPrompt: 'sys',
      userPrompt: 'prompt',
      responseSchema: { type: 'object' },
      maxOutputTokens: 32768,
      thinkingLevel: 'HIGH',
      serviceTier: 'standard',
      temperature: 0,
      stream: false,
    });
    expect(payloadStreamFalse.wirePayload.stream).toBe(false);
  });

  it('exercises protocol lifecycle stageSettingsSnapshot and hashScheme edge branches', () => {
    const initRes = createInitialProtocolVersion({
      id: 'p-1',
      projectId: 'proj-1',
      criteria: DEFAULT_ELIGIBILITY_CRITERIA,
      prompts: samplePrompts,
      stage1to3Schemas,
      codebook: codebookV1Json,
      qaThresholds: DEFAULT_QA_THRESHOLDS,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(initRes.ok).toBe(true);
    if (!initRes.ok) return;

    const draft = initRes.value;
    const sampleSnapshot = {
      stage1: { stageGroup: 'STAGE_1' as const, modelId: 'm1', serviceTier: 'standard' as const, thinkingLevel: 'LOW' as const, maxOutputTokens: 4096, settingsVersionId: 's1', version: 1 },
      stages24: { stageGroup: 'STAGES_2_4' as const, modelId: 'm2', serviceTier: 'standard' as const, thinkingLevel: 'LOW' as const, maxOutputTokens: 4096, settingsVersionId: 's2', version: 1 },
    };

    // Update with explicit stageSettingsSnapshot and explicit hashScheme 1
    const updated = updateDraftProtocolVersion(draft, {
      stageSettingsSnapshot: sampleSnapshot,
      hashScheme: 1,
    });
    expect(updated.ok).toBe(true);

    // Update draft that has undefined hashScheme with undefined patch.hashScheme to hit ?? 2 fallback
    const draftWithoutScheme: ProtocolVersion = { ...draft, hashScheme: undefined };
    const updatedFallback = updateDraftProtocolVersion(draftWithoutScheme, {
      changeNote: 'note',
    });
    expect(updatedFallback.ok).toBe(true);

    // Freeze draft that has undefined hashScheme to hit ?? 2 fallback in freeze
    const frozenFallback = freezeProtocolVersion(draftWithoutScheme, '2026-01-02T00:00:00.000Z', sampleSnapshot);
    expect(frozenFallback.ok).toBe(true);
    if (!frozenFallback.ok) return;

    // Create amended draft with explicit snapshot and explicit scheme
    const amended = createAmendedDraftProtocolVersion(frozenFallback.value, {
      id: 'p-2',
      nextVersionNumber: 2,
      changeNote: 'amended',
      createdAt: '2026-01-03T00:00:00.000Z',
      stageSettingsSnapshot: sampleSnapshot,
      hashScheme: 1,
    });
    expect(amended.ok).toBe(true);
  });

  it('exercises protocol-diff stage_settings ADDED and REMOVED branches and stage mapping', () => {
    const initRes = createInitialProtocolVersion({
      id: 'p-1',
      projectId: 'proj-1',
      criteria: DEFAULT_ELIGIBILITY_CRITERIA,
      prompts: samplePrompts,
      stage1to3Schemas,
      codebook: codebookV1Json,
      qaThresholds: DEFAULT_QA_THRESHOLDS,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(initRes.ok).toBe(true);
    if (!initRes.ok) return;

    const baseVersion = initRes.value;
    const sampleSnapshot = {
      stage1: { stageGroup: 'STAGE_1' as const, modelId: 'm1', serviceTier: 'standard' as const, thinkingLevel: 'LOW' as const, maxOutputTokens: 4096, settingsVersionId: 's1', version: 1 },
      stages24: { stageGroup: 'STAGES_2_4' as const, modelId: 'm2', serviceTier: 'standard' as const, thinkingLevel: 'LOW' as const, maxOutputTokens: 4096, settingsVersionId: 's2', version: 1 },
    };

    // Case 1: base has null snapshot, target has sampleSnapshot -> ADDED
    const targetWithSnapshot: ProtocolVersion = { ...baseVersion, id: 'p-target-1', stageSettingsSnapshot: sampleSnapshot };
    const diffAdded = diffProtocolVersions(baseVersion, targetWithSnapshot);
    expect(diffAdded.changes.some((c) => c.section === 'stage_settings' && c.changeType === 'ADDED')).toBe(true);

    // Case 2: base has snapshot, target has null snapshot -> REMOVED
    const diffRemoved = diffProtocolVersions(targetWithSnapshot, baseVersion);
    expect(diffRemoved.changes.some((c) => c.section === 'stage_settings' && c.changeType === 'REMOVED')).toBe(true);

    // Case 3: diffFindsChangesForStage checks matching and non-matching stages
    expect(diffFindsChangesForStage(diffAdded, 'STAGE_1')).toBe(true);
    // STAGE_2 changes exist, but let's craft a diff where only STAGE_4 is present
    const stage4OnlyDiff = {
      ...diffAdded,
      changes: [{
        section: 'stage_settings' as const,
        target: 'STAGE_4.settings',
        changeType: 'MODIFIED' as const,
        summary: 'Updated STAGE_4 settings',
      }],
    };
    expect(diffFindsChangesForStage(stage4OnlyDiff, 'STAGE_1')).toBe(false);
    expect(diffFindsChangesForStage(stage4OnlyDiff, 'STAGE_4')).toBe(true);
  });

  it('exercises retry-policy deterministic jitter with randomValue present', () => {
    const decision = evaluateRetryDecision({
      serviceTier: 'standard',
      attemptNumber: 1,
      errorCodeOrStatus: '503',
      randomValue: 0.5,
    });
    expect(decision.shouldRetry).toBe(true);
    expect(decision.delayMs).toBe(2100);
  });
});
