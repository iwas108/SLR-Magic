import { describe, expect, it } from 'vitest';
import {
  buildStageEvaluationSchema,
  CRITIC_RESPONSE_SCHEMA,
  parseModelDecisionOutput,
  splitGroundTruthItems,
} from '@/domain/prompt-lab/prompt-lab-evaluator';

describe('Stage 3 Prompt Lab Domain Split & Multi-Stage Evaluator', () => {
  it('deterministically splits ground-truth items into TRAIN and HOLDOUT without losing items', () => {
    const items = Array.from({ length: 10 }, (_, idx) => ({ id: `gt-item-${idx}` }));
    expect(splitGroundTruthItems(items, 'ALL')).toHaveLength(10);
    expect(splitGroundTruthItems([{ id: 'only' }], 'HOLDOUT')).toHaveLength(1);

    const train = splitGroundTruthItems(items, 'TRAIN', 0.2);
    const holdout = splitGroundTruthItems(items, 'HOLDOUT', 0.2);
    expect(train.length).toBeGreaterThanOrEqual(1);
    expect(holdout.length).toBeGreaterThanOrEqual(1);
    expect(train.length + holdout.length).toBe(10);
    expect(splitGroundTruthItems(items, 'HOLDOUT', 0.2).map((i) => i.id)).toEqual(
      holdout.map((i) => i.id)
    );
    // Guarantee minimum non-empty holdout/train fallback even on extreme ratios
    const small = [{ id: 'a' }, { id: 'b' }];
    expect(splitGroundTruthItems(small, 'TRAIN', 0.1).length).toBeGreaterThanOrEqual(1);
    expect(splitGroundTruthItems(small, 'HOLDOUT', 0.1).length).toBeGreaterThanOrEqual(1);
  });

  it('builds stage-aware evaluation schemas and critic schema', () => {
    expect(CRITIC_RESPONSE_SCHEMA.required).toEqual([
      'proposed_system_prompt',
      'proposed_user_prompt',
      'change_summary',
    ]);
    expect(buildStageEvaluationSchema('STAGE_1').properties).toHaveProperty('exclusion_codes');
    expect(buildStageEvaluationSchema('STAGE_3').properties).toHaveProperty('qa_total');
    expect(buildStageEvaluationSchema('STAGE_4').properties).toHaveProperty('extracted_fields');
  });

  it('parses Stage 3 QA score JSON and Stage 4 extracted_fields JSON', () => {
    const s3High = parseModelDecisionOutput(JSON.stringify({ qa_total: 6.5, rationale: 'Passes QA' }));
    expect(s3High.decision).toBe('INCLUDE');

    const s3Zero = parseModelDecisionOutput(JSON.stringify({ qa_score: 0, rationale: 'Insufficient QA' }));
    expect(s3Zero.decision).toBe('EXCLUDE');

    const s4 = parseModelDecisionOutput(
      JSON.stringify({ extracted_fields: { architecture: 'LSTM' }, rationale: 'Extracted fields' })
    );
    expect(s4.decision).toBe('INCLUDE');
  });
});
