import { describe, expect, it } from 'vitest';
import {
  buildDynamicStage1Schema,
  buildDynamicStage3Schema,
} from '../protocol/stage-schema-builder';
import { parseAndValidateStage1Response } from '../screening/stage1-validator';
import {
  extractStage3ValidationSpec,
  parseAndValidateStage3Response,
} from '../screening/stage3-validator';
import {
  mapStage1KeyToExclusionCode,
  mapStage2KeyToExclusionCode,
  mapStage3KeyToQaCode,
} from '../screening/types';
import { deriveRecordJourneyRow } from '../journey/record-journey-deriver';

describe('R8 Screening & Journey Coverage', () => {
  it('validates Stage 1 dynamic vs legacy schemas and custom key mappings', () => {
    const legacyBad = parseAndValidateStage1Response(JSON.stringify({ criteria: 'bad' }));
    expect(legacyBad.ok).toBe(false);

    const dynSchema = buildDynamicStage1Schema([
      { code: 'EC-10', stage: 'STAGE_1_TA', title: 'Custom', excludeIf: 'Not in scope' },
    ]);
    const dynValid = parseAndValidateStage1Response(
      JSON.stringify({
        criteria: {
          EC10: { reasoning: 'In scope.', status: 'NOT_VIOLATED', quote: 'Study evaluates CGM.' },
        },
      }),
      { schema: dynSchema }
    );
    expect(dynValid.ok).toBe(true);

    const dynBadTypes = parseAndValidateStage1Response(
      JSON.stringify({
        criteria: {
          EC10: { reasoning: 'In scope.', status: 'NOT_VIOLATED', quote: 'Study evaluates CGM.' },
        },
        twin_label: 123,
        abstract_missing: 'yes',
        confidence: 'MEDIUM',
      }),
      { schema: dynSchema }
    );
    expect(dynBadTypes.ok).toBe(false);

    expect(mapStage1KeyToExclusionCode('EC10')).toBe('EC-10');
    expect(mapStage2KeyToExclusionCode('CUSTOM_CRIT')).toBe('CUSTOM_CRIT');
    expect(mapStage3KeyToQaCode('ROB1')).toBe('ROB-1');
  });

  it('validates Stage 3 dynamic numeric, unbounded, and invalid item branches', () => {
    const dynS3 = buildDynamicStage3Schema([
      { code: 'QA-1', title: 'Range', rubric: '0-4', minScore: 0, maxScore: 4, step: 1 },
      { code: 'QA-2', title: 'Wide', rubric: '0-100', minScore: 0, maxScore: 100, step: 1 },
    ]);
    const spec = extractStage3ValidationSpec(dynS3);
    expect(spec.itemKeys).toEqual(['QA1', 'QA2']);

    const validS3 = parseAndValidateStage3Response(
      JSON.stringify({
        items: {
          QA1: { reasoning: 'Good', score: 3, quotes: [{ quote: 'q', location: '[Page 1]' }] },
          QA2: { reasoning: 'Numeric', score: '1.0', quotes: [{ quote: 'q', location: '[Page 1]' }] },
        },
      }),
      { schema: dynS3 }
    );
    expect(validS3.ok).toBe(true);

    const badS3 = parseAndValidateStage3Response(
      JSON.stringify({
        items: {
          QA1: 'bad',
          QA2: { reasoning: 'Bad', score: 'not-a-number', quotes: 'bad' },
        },
      }),
      { schema: dynS3 }
    );
    expect(badS3.ok).toBe(false);

    const emptyScoreS3 = parseAndValidateStage3Response(
      JSON.stringify({
        items: {
          QA1: { reasoning: 'Bad', score: '', quotes: [] },
          QA2: { reasoning: 'Bad', score: '5', quotes: [] },
        },
      }),
      { schema: dynS3 }
    );
    expect(emptyScoreS3.ok).toBe(false);
  });

  it('derives record journey rows with disabled stages and qaMaxTotal', () => {
    const mkHuman = (
      recordId: string,
      stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
      qaTotal: number | null = null,
      qaBand: 'HIGH' | null = null
    ) => ({
      id: `hd_${recordId}_${stage}`,
      projectId: 'p1',
      recordId,
      stage,
      mode: 'STANDARD' as const,
      sampleId: null,
      decision: 'INCLUDE' as const,
      primaryCode: 'NONE' as const,
      allCodes: [],
      qaScoresJson: null,
      qaTotal,
      qaBand,
      rationale: 'ok',
      protocolVersionId: 'pv1',
      createdAt: '2026-01-01T00:00:00Z',
    });

    const disabledRow = deriveRecordJourneyRow({
      recordId: 'rec_1',
      title: 'Clinical Study',
      authors: 'Doe J',
      year: 2024,
      doi: '10.1000/1',
      arm: 'DATABASES',
      sourceDb: 'PubMed / MEDLINE',
      canonicalIntoId: null,
      primaryStudyRecordId: null,
      isBenchmark: false,
      s1Results: [],
      s1Human: [mkHuman('rec_1', 'STAGE_1')],
      s2Results: [],
      s2Human: [],
      s3Results: [],
      s3Human: [],
      files: [],
      fileCheckDecisions: [],
      retrievalEvents: [],
      coding: { status: 'PENDING', rCount: null },
      enabledStages: { stage1: true, stage2: false, stage3: false, stage4: false },
    });
    expect(disabledRow.steps.some((s) => s.stage === 'S2' && s.status === 'SKIPPED')).toBe(true);
    expect(disabledRow.steps.some((s) => s.stage === 'S3' && s.status === 'SKIPPED')).toBe(true);
    expect(disabledRow.steps.some((s) => s.stage === 'S4' && s.status === 'SKIPPED')).toBe(true);

    const qaRow = deriveRecordJourneyRow({
      recordId: 'rec_2',
      title: 'Clinical Study 2',
      authors: 'Doe J',
      year: 2024,
      doi: '10.1000/2',
      arm: 'DATABASES',
      sourceDb: 'PubMed / MEDLINE',
      canonicalIntoId: null,
      primaryStudyRecordId: null,
      isBenchmark: false,
      s1Results: [],
      s1Human: [mkHuman('rec_2', 'STAGE_1')],
      s2Results: [],
      s2Human: [mkHuman('rec_2', 'STAGE_2')],
      s3Results: [],
      s3Human: [mkHuman('rec_2', 'STAGE_3', 4, 'HIGH')],
      files: [],
      fileCheckDecisions: [],
      retrievalEvents: [],
      coding: { status: 'PENDING', rCount: null },
      qaMaxTotal: 5,
    });
    expect(qaRow.primaryReason).toBe('QA: 4/5 (HIGH)');
  });
});
