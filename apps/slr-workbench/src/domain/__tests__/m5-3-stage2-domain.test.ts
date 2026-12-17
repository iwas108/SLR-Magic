import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractMaxQuoteWordsFromSchema } from '../screening/stage2-validator';
import {
  computeEffectiveScreeningStatus,
  isStage2ExcludedFinal,
  isStage2IncludedFinal,
  validateHumanStage2DecisionInput,
} from '../screening/effective-status';
import {
  filterPopulationForSample,
  resolveSampleDefaultStage,
} from '../validation/sampling';
import type { Stage2Payload, StageResult } from '../screening/types';

describe('M5.3 Stage 2 Domain Rules & Invariants', () => {
  it('extractMaxQuoteWordsFromSchema dynamically parses word limits', () => {
    const schema40 = {
      properties: {
        criteria: {
          properties: {
            EC1: {
              properties: {
                quotes: {
                  items: {
                    properties: {
                      quote: {
                        description: 'Exact verbatim quote (up to 40 words).',
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    };
    expect(extractMaxQuoteWordsFromSchema(schema40)).toBe(40);

    const schema30 = {
      properties: {
        criteria: {
          properties: {
            EC1: {
              properties: {
                quotes: {
                  items: {
                    properties: {
                      quote: {
                        description: 'Verbatim quote up to 30 words',
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    };
    expect(extractMaxQuoteWordsFromSchema(schema30)).toBe(30);

    const schemaPattern = {
      properties: {
        quote: { pattern: '(?:\\S+\\s+){0,39}\\S+' },
      },
    };
    expect(extractMaxQuoteWordsFromSchema(schemaPattern)).toBe(40);

    // Decoy field: reasoning has "max 5 words", but quote has "max 40 words"
    const schemaWithDecoy = {
      properties: {
        reasoning: { description: 'Rationale for decision, max 5 words.' },
        quote: { description: 'Verbatim text excerpt (up to 40 words).' },
      },
    };
    expect(extractMaxQuoteWordsFromSchema(schemaWithDecoy)).toBe(40);

    // Tests on frozen Stage 2 schema from docs
    const frozenSchemaPath = path.resolve(__dirname, '../../../docs/prompts_v2/stage2_schema.json');
    if (fs.existsSync(frozenSchemaPath)) {
      const frozenSchema = JSON.parse(fs.readFileSync(frozenSchemaPath, 'utf8'));
      expect(extractMaxQuoteWordsFromSchema(frozenSchema)).toBe(40);
    }

    // Failures with clear errors when quote rule is missing (never silently falls back)
    expect(() => extractMaxQuoteWordsFromSchema({})).toThrow(/missing/i);
    expect(() => extractMaxQuoteWordsFromSchema(undefined)).toThrow(/missing/i);
    expect(() => extractMaxQuoteWordsFromSchema('invalid' as unknown as Record<string, unknown>)).toThrow(/missing/i);
    expect(() =>
      extractMaxQuoteWordsFromSchema({
        properties: { quote: { description: 'No limit specified here' } },
      })
    ).toThrow(/missing word limit rule/i);
  });

  it('validates human Stage 2 decision inputs with EC-1 and rejects invalid codes', () => {
    const inc = validateHumanStage2DecisionInput({ decision: 'INCLUDE', exclusionCodes: [] });
    expect(inc.ok).toBe(true);

    const excEc1 = validateHumanStage2DecisionInput({
      decision: 'EXCLUDE',
      exclusionCodes: ['EC-1'],
      rationale: 'Review paper found at full text',
    });
    expect(excEc1.ok).toBe(true);
    if (excEc1.ok) {
      expect(excEc1.value.primaryCode).toBe('EC-1');
      expect(excEc1.value.allCodes).toEqual(['EC-1']);
    }

    const excInvalid = validateHumanStage2DecisionInput({
      decision: 'EXCLUDE',
      exclusionCodes: ['EC-2'],
    });
    expect(excInvalid.ok).toBe(false);

    const excEmpty = validateHumanStage2DecisionInput({
      decision: 'EXCLUDE',
      exclusionCodes: [],
    });
    expect(excEmpty.ok).toBe(false);
  });

  it('sets needsHuman = true for Stage 2 model inclusions', () => {
    const dummyPayload: Stage2Payload = {
      criteria: {
        EC1: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC4: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC5: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC6: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC7: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC8: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
        EC9: { reasoning: '', status: 'NOT_VIOLATED', quotes: [], needs_human: false },
      },
      twin_label: 'NO_TWIN',
      hil: false,
    };

    const stageResultInclude: StageResult = {
      id: 'sr-s2-inc',
      projectId: 'p1',
      runId: 'r1',
      llmCallId: 'c1',
      recordId: 'rec-1',
      stage: 'STAGE_2',
      decision: 'INCLUDE',
      primaryCode: 'NONE',
      allCodes: [],
      derived: {
        decision: 'INCLUDE',
        primaryCode: 'NONE',
        allCodes: [],
        needsHuman: false,
        needsHumanReasons: [],
        quoteChecks: [],
      },
      qaTotal: null,
      qaBand: null,
      needsHuman: false,
      needsHumanReasons: [],
      quoteChecks: [],
      payload: dummyPayload,
      createdAt: '2026-10-28T00:00:00Z',
    };

    const status = computeEffectiveScreeningStatus({
      recordId: 'rec-1',
      stageResults: [stageResultInclude],
      humanDecisions: [],
    });

    expect(status.effectiveDecision).toBe('INCLUDE');
    expect(status.source).toBe('AI');
    expect(status.needsHuman).toBe(true);
    expect(isStage2IncludedFinal(status)).toBe(false);

    const statusHuman = computeEffectiveScreeningStatus({
      recordId: 'rec-1',
      stageResults: [stageResultInclude],
      humanDecisions: [
        {
          id: 'hd-1',
          projectId: 'p1',
          recordId: 'rec-1',
          stage: 'STAGE_2',
          mode: 'STANDARD',
          sampleId: null,
          decision: 'INCLUDE',
          primaryCode: null,
          allCodes: [],
          qaScoresJson: null,
          qaTotal: null,
          qaBand: null,
          rationale: 'Verified include',
          protocolVersionId: null,
          createdAt: '2026-10-28T01:00:00Z',
        },
      ],
    });

    expect(statusHuman.effectiveDecision).toBe('INCLUDE');
    expect(statusHuman.source).toBe('HUMAN');
    expect(statusHuman.needsHuman).toBe(false);
    expect(isStage2IncludedFinal(statusHuman)).toBe(true);
    expect(isStage2IncludedFinal({ source: 'AI', needsHuman: false, effectiveDecision: 'INCLUDE' })).toBe(false);
    expect(isStage2IncludedFinal({ source: 'HUMAN', needsHuman: false, effectiveDecision: 'EXCLUDE' })).toBe(false);
    expect(isStage2ExcludedFinal(statusHuman)).toBe(false);
    expect(isStage2ExcludedFinal({ source: 'AI', needsHuman: false, effectiveDecision: 'EXCLUDE' })).toBe(true);
    expect(isStage2ExcludedFinal({ source: 'AI', needsHuman: true, effectiveDecision: 'EXCLUDE' })).toBe(false);
    expect(isStage2ExcludedFinal({ source: 'HUMAN', needsHuman: false, effectiveDecision: 'INCLUDE' })).toBe(false);
  });

  it('handles STAGE2_EXCLUSION_AUDIT in validation sampling', () => {
    expect(resolveSampleDefaultStage('STAGE2_EXCLUSION_AUDIT')).toBe('STAGE_2');

    const candidates = [
      {
        recordId: 'rec-1', isCanonical: true, stage1AiDecision: 'INCLUDE' as const,
        stage1EffectiveDecision: 'INCLUDE' as const, stage2AiDecision: 'EXCLUDE' as const,
        stage2EffectiveDecision: 'EXCLUDE' as const, hasStage1HumanStandard: false, hasStage2HumanStandard: false,
      },
      {
        recordId: 'rec-2', isCanonical: true, stage1AiDecision: 'INCLUDE' as const,
        stage1EffectiveDecision: 'INCLUDE' as const, stage2AiDecision: 'INCLUDE' as const,
        stage2EffectiveDecision: 'INCLUDE' as const, hasStage1HumanStandard: false, hasStage2HumanStandard: false,
      },
    ];

    const auditPop = filterPopulationForSample('STAGE2_EXCLUSION_AUDIT', 'STAGE_2', candidates);
    expect(auditPop).toEqual(['rec-1']);
  });
});
