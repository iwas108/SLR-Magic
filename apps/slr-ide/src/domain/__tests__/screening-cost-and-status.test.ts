import { describe, expect, it } from 'vitest';
import { DEFAULT_QA_THRESHOLDS } from '../protocol/protocol-version';
import {
  computeEffectiveScreeningStatus,
  validateHumanStage1DecisionInput,
  validateHumanStage2DecisionInput,
  validateHumanStage3DecisionInput,
} from '../screening/effective-status';
import {
  buildStage1RepairPrompt,
  buildStageRepairPrompt,
  computeCallCostUsd,
  estimateStage1RunCost,
  estimateStageRunCost,
  renderStage1UserPrompt,
  renderStage2Or3UserPrompt,
  validateCreateRunInput,
} from '../screening/prompt-and-cost';
import type { HumanDecision, PricingEntry, StageResult } from '../screening/types';

const DEFAULT_PRICING_ENTRIES: readonly PricingEntry[] = [
  {
    modelId: 'gemini-3.8-flash',
    inputUsdPerMtok: 0.75,
    outputUsdPerMtok: 3.75,
    cachedInputUsdPerMtok: 0.075,
    updatedAt: '2026-10-21T00:00:00Z',
  },
  {
    modelId: 'gemini-3.6-flash',
    inputUsdPerMtok: 0.75,
    outputUsdPerMtok: 3.75,
    cachedInputUsdPerMtok: 0.075,
    updatedAt: '2026-10-21T00:00:00Z',
  },
];

describe('Stage 1–3 prompt rendering, cost calculation, run input validation, and effective status', () => {
  it('renders prompts, calculates costs, validates run inputs, and computes effective screening status', () => {
    const prompt = renderStage1UserPrompt(
      'T: {{paper_title}} | Y: {{paper_year}} | K: {{paper_keywords}} | A: {{paper_abstract}}',
      {
        title: 'Edge Twin',
        year: 2025,
        authorKeywords: 'dt',
        indexTerms: 'edge',
        abstract: 'Abstract text',
      }
    );
    expect(prompt).toBe(
      'T: Edge Twin | Y: 2025 | K: dt; edge | A: Abstract text'
    );

    const emptyPrompt = renderStage1UserPrompt(
      'T: {{paper_title}} | Y: {{paper_year}} | K: {{paper_keywords}} | A: {{paper_abstract}}',
      {
        title: '',
        year: null,
        authorKeywords: '',
        indexTerms: '',
        abstract: '',
      }
    );
    expect(emptyPrompt).toContain('(Untitled)');
    expect(emptyPrompt).toContain('Not reported');
    expect(emptyPrompt).toContain('(Abstract missing)');

    expect(() =>
      renderStage2Or3UserPrompt(
        'ID: {{paper_id}} | T: {{paper_title}} | FT: {{paper_full_text}}',
        { id: 'r1', title: 'Full Text Paper' }
      )
    ).toThrow('{{paper_full_text}}');

    const s2Prompt = renderStage2Or3UserPrompt(
      'ID: {{paper_id}} | T: {{paper_title}}\nThe full text is attached as a PDF.',
      { id: 'r1', title: 'Full Text Paper' }
    );
    expect(s2Prompt).toBe('ID: r1 | T: Full Text Paper\nThe full text is attached as a PDF.');

    const emptyS2Prompt = renderStage2Or3UserPrompt(
      'ID: {{paper_id}} | T: {{paper_title}}\nThe full text is attached as a PDF.',
      { id: 'r1', title: '   ' }
    );
    expect(emptyS2Prompt).toContain('(Untitled)');
    expect(renderStage1UserPrompt('{{title}}|{{authors}}|{{year}}|{{abstract}}', { title: 'T', authors: 'A', year: 2026, authorKeywords: '', indexTerms: '', abstract: 'Abs' })).toBe('T|A|2026|Abs');

    expect(buildStage1RepairPrompt('Base', 'Bad field')).toContain('Stage 1');
    expect(buildStageRepairPrompt('STAGE_2', 'Base', 'Bad field')).toContain(
      'Stage 2'
    );
    expect(buildStageRepairPrompt('STAGE_3', 'Base', 'Bad field')).toContain(
      'Stage 3'
    );

    const flashPricing = {
      ...DEFAULT_PRICING_ENTRIES[0]!,
      updatedAt: '2026-10-17T00:00:00.000Z',
    };
    expect(
      computeCallCostUsd({
        inputTokens: 1000,
        outputTokens: 500,
        thinkingTokens: 500,
        pricing: null,
      })
    ).toBe(0);
    expect(
      computeCallCostUsd({
        inputTokens: 1_000_000,
        outputTokens: 500_000,
        thinkingTokens: 500_000,
        pricing: flashPricing,
      })
    ).toBe(4.5);

    const est = estimateStage1RunCost({
      recordCount: 50,
      systemPrompt: 'System prompt text',
      pricing: flashPricing,
    });
    expect(est.estimatedInputTokens).toBeGreaterThan(0);
    expect(est.estimatedCostUsd).toBeGreaterThan(0);

    const estS2 = estimateStageRunCost({
      stage: 'STAGE_2',
      recordCount: 10,
      systemPrompt: 'Stage 2 prompt',
      pricing: flashPricing,
    });
    expect(estS2.estimatedInputTokens).toBeGreaterThan(0);

    const estS4 = estimateStageRunCost({
      stage: 'STAGE_4',
      recordCount: 10,
      systemPrompt: 'Stage 4 prompt',
      pricing: flashPricing,
      pastUsage: {
        callCount: 5,
        meanInputTokens: 1000,
        meanOutputTokens: 2000,
        meanThinkingTokens: 0,
      },
    });
    expect(estS4.estimateSourceLabel).toContain('from Stage 4 usage');

    const baseRun = {
      protocolStatus: 'FROZEN' as const,
      stage: 'STAGE_1' as const,
      runKind: 'PILOT' as const,
      provider: 'GEMINI' as const,
      modelId: 'gemini-3-flash-preview',
      thinkingLevel: 'medium',
      concurrency: 2,
      minDelayMs: 250,
      budgetCapUsd: 3.0,
      targetRecordCount: 40,
    };
    expect(validateCreateRunInput(baseRun).ok).toBe(true);
    expect(
      validateCreateRunInput({ ...baseRun, protocolStatus: 'DRAFT' }).ok
    ).toBe(false);
    expect(validateCreateRunInput({ ...baseRun, modelId: '   ' }).ok).toBe(
      false
    );
    expect(
      validateCreateRunInput({ ...baseRun, thinkingLevel: 'AUTO' }).ok
    ).toBe(false);
    expect(validateCreateRunInput({ ...baseRun, concurrency: 0 }).ok).toBe(
      false
    );
    expect(validateCreateRunInput({ ...baseRun, minDelayMs: -1 }).ok).toBe(
      false
    );
    expect(validateCreateRunInput({ ...baseRun, budgetCapUsd: 0 }).ok).toBe(
      false
    );
    expect(
      validateCreateRunInput({ ...baseRun, provider: 'MOCK', budgetCapUsd: 0 })
        .ok
    ).toBe(true);
    expect(
      validateCreateRunInput({ ...baseRun, targetRecordCount: 0 }).ok
    ).toBe(false);

    expect(
      validateHumanStage1DecisionInput({
        decision: 'INCLUDE',
        exclusionCodes: ['EC-1'],
      }).ok
    ).toBe(true);
    expect(
      validateHumanStage1DecisionInput({
        decision: 'EXCLUDE',
        exclusionCodes: [],
      }).ok
    ).toBe(false);
    const validHumExc = validateHumanStage1DecisionInput({
      decision: 'EXCLUDE',
      exclusionCodes: ['EC-3', 'EC-1'],
      rationale: 'Survey paper',
    });
    expect(validHumExc.ok && validHumExc.value.primaryCode).toBe('EC-1');

    expect(
      validateHumanStage2DecisionInput({
        decision: 'INCLUDE',
        exclusionCodes: [],
      }).ok
    ).toBe(true);
    expect(
      validateHumanStage2DecisionInput({
        decision: 'EXCLUDE',
        exclusionCodes: ['EC-2'],
      }).ok
    ).toBe(false);
    expect(
      validateHumanStage2DecisionInput({
        decision: 'EXCLUDE',
        exclusionCodes: ['EC-1'],
      }).ok
    ).toBe(true);
    const validHumS2Exc = validateHumanStage2DecisionInput({
      decision: 'EXCLUDE',
      exclusionCodes: ['EC-8', 'EC-5'],
      rationale: 'Offline replay only',
    });
    expect(validHumS2Exc.ok && validHumS2Exc.value.primaryCode).toBe('EC-5');

    expect(
      validateHumanStage3DecisionInput({
        qaScores: { QA1: 1, QA2: 0.5 },
        qaThresholds: DEFAULT_QA_THRESHOLDS,
      }).ok
    ).toBe(false);

    const validHumS3 = validateHumanStage3DecisionInput({
      qaScores: {
        QA1: 1,
        QA2: 1,
        QA3: 1, QA4: 0.5, QA5: 0.5, QA6: 0.5, QA7: 0.5, QA8: 0.5,
      },
      qaThresholds: DEFAULT_QA_THRESHOLDS,
      rationale: 'Verified scores',
    });
    expect(validHumS3.ok).toBe(true);
    if (validHumS3.ok) {
      expect(validHumS3.value.qaTotal).toBe(5.5);
      expect(validHumS3.value.qaBand).toBe('MODERATE');
    }

    const unscreened = computeEffectiveScreeningStatus({ recordId: 'r1', stageResults: [], humanDecisions: [] });
    expect(unscreened.source).toBe('UNSCREENED');

    const aiSr = {
      id: 'sr1', projectId: 'p1', runId: 'run1', llmCallId: 'call1', recordId: 'r1',
      stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: 'EC-2', allCodes: ['EC-2'],
      qaTotal: null, qaBand: null, needsHuman: true,
    } as unknown as StageResult;

    const aiStatus = computeEffectiveScreeningStatus({ recordId: 'r1', stageResults: [aiSr], humanDecisions: [] });
    expect(aiStatus.source).toBe('AI');
    expect(aiStatus.effectiveDecision).toBe('EXCLUDE');
    expect(aiStatus.needsHuman).toBe(true);

    const aiNullPrimary = computeEffectiveScreeningStatus({
      recordId: 'r1',
      stageResults: [{ ...aiSr, primaryCode: null }],
      humanDecisions: [],
    });
    expect(aiNullPrimary.effectivePrimaryCode).toBe('NONE');

    const aiS3Sr = {
      ...aiSr, stage: 'STAGE_3', decision: null, primaryCode: null, allCodes: [],
      qaTotal: 6.5, qaBand: 'HIGH', needsHuman: false,
    } as unknown as StageResult;
    const aiS3Status = computeEffectiveScreeningStatus({ recordId: 'r1', stageResults: [aiS3Sr], humanDecisions: [] });
    expect(aiS3Status.source).toBe('AI');
    expect(aiS3Status.effectiveDecision).toBeNull();
    expect(aiS3Status.effectiveQaTotal).toBe(6.5);
    expect(aiS3Status.effectiveQaBand).toBe('HIGH');

    const humDec: HumanDecision = {
      id: 'hd1', projectId: 'p1', recordId: 'r1', stage: 'STAGE_1', mode: 'STANDARD',
      sampleId: null, decision: 'INCLUDE', primaryCode: null, allCodes: [],
      qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'Verified physical asset',
      createdAt: '2026-10-17T00:00:00.000Z',
    };
    const humStatus = computeEffectiveScreeningStatus({ recordId: 'r1', stageResults: [aiSr], humanDecisions: [humDec] });
    expect(humStatus.source).toBe('HUMAN');
    expect(humStatus.effectiveDecision).toBe('INCLUDE');
    expect(humStatus.needsHuman).toBe(false);

    const humS3Dec: HumanDecision = { ...humDec, stage: 'STAGE_3', decision: null, qaTotal: 5.0, qaBand: 'MODERATE' };
    const humS3Status = computeEffectiveScreeningStatus({ recordId: 'r1', stageResults: [aiS3Sr], humanDecisions: [humS3Dec] });
    expect(humS3Status.source).toBe('HUMAN');
    expect(humS3Status.effectiveDecision).toBeNull();
    expect(humS3Status.effectiveQaTotal).toBe(5.0);
  });
});
