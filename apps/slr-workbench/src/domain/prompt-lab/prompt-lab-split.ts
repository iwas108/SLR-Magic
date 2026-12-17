import type { GroundTruthStage } from './ground-truth-types';

export type GroundTruthSplitMode = 'ALL' | 'TRAIN' | 'HOLDOUT';

function stableHash32(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function splitGroundTruthItems<T extends { readonly id: string }>(
  items: readonly T[],
  splitMode: GroundTruthSplitMode = 'ALL',
  holdoutRatio = 0.2
): readonly T[] {
  if (splitMode === 'ALL' || items.length < 2) return items;
  const clamped = Math.min(0.5, Math.max(0.1, holdoutRatio));
  const threshold = Math.round(clamped * 100);
  const holdout: T[] = [];
  const train: T[] = [];
  for (const item of items) {
    if (stableHash32(item.id) % 100 < threshold) holdout.push(item);
    else train.push(item);
  }
  if (holdout.length === 0) {
    holdout.push(train.pop()!);
  } else if (train.length === 0) {
    train.push(holdout.pop()!);
  }
  return splitMode === 'HOLDOUT' ? holdout : train;
}

export const CRITIC_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    proposed_system_prompt: { type: 'string' },
    proposed_user_prompt: { type: 'string' },
    change_summary: { type: 'string' },
  },
  required: ['proposed_system_prompt', 'proposed_user_prompt', 'change_summary'],
};

export function buildStageEvaluationSchema(stage: GroundTruthStage): Record<string, unknown> {
  if (stage === 'STAGE_3') {
    return {
      type: 'object',
      properties: {
        decision: { type: 'string', enum: ['INCLUDE', 'EXCLUDE'] },
        rationale: { type: 'string' },
        qa_total: { type: 'number' },
        qa_items: { type: 'object' },
      },
      required: ['decision', 'rationale'],
    };
  }
  if (stage === 'STAGE_4') {
    return {
      type: 'object',
      properties: {
        decision: { type: 'string', enum: ['INCLUDE', 'EXCLUDE'] },
        rationale: { type: 'string' },
        extracted_fields: { type: 'object' },
      },
      required: ['rationale', 'extracted_fields'],
    };
  }
  return {
    type: 'object',
    properties: {
      decision: { type: 'string', enum: ['INCLUDE', 'EXCLUDE'] },
      rationale: { type: 'string' },
      exclusion_codes: { type: 'array', items: { type: 'string' } },
    },
    required: ['decision', 'rationale'],
  };
}
