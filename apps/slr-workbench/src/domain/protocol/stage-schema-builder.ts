import type { EligibilityCriterion } from './protocol-version';
import type { QaRubricItem } from './qa-rubric-policy';

/**
 * Normalizes a criterion or QA item code (e.g. `EC-1` -> `EC1`, `CASP-2` -> `CASP2`)
 * into a JSON-Schema property key matching stage validators.
 */
export function normalizeStageSchemaKey(code: string): string {
  const trimmed = code.trim().toUpperCase();
  if (!trimmed) return 'ITEM';
  if (/^[A-Z]+-\d+$/.test(trimmed)) {
    return trimmed.replace(/-/g, '');
  }
  return trimmed.replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'ITEM';
}

function buildQuotesArraySchema(maxQuoteWords: number) {
  return {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        quote: {
          type: 'string',
          description: `Verbatim excerpt, max ${maxQuoteWords} words`,
        },
        location: {
          type: 'string',
          description: 'Section, table or figure; no page number',
        },
      },
      required: ['quote', 'location'],
    },
  };
}

export function buildDynamicStage1Schema(
  criteria: ReadonlyArray<EligibilityCriterion>
): Record<string, unknown> {
  const stage1 = criteria.filter(
    (c) => c.stage === 'STAGE_1_TA' || c.stage === 'STAGE_1_2_BOTH'
  );
  const keys = (stage1.length > 0 ? stage1 : [{ code: 'EC1' }]).map((c) =>
    normalizeStageSchemaKey(c.code)
  );
  const uniqueKeys = Array.from(new Set(keys));
  const criterionProps: Record<string, unknown> = {};
  for (const k of uniqueKeys) {
    criterionProps[k] = {
      type: 'object',
      properties: {
        reasoning: { type: 'string', description: '1-2 sentences, written before the status' },
        status: { type: 'string', enum: ['VIOLATED', 'NOT_VIOLATED'] },
        quote: {
          type: 'string',
          description: 'Verbatim from title/abstract, max 30 words; empty string if NOT_VIOLATED',
        },
      },
      required: ['reasoning', 'status', 'quote'],
    };
  }
  return {
    type: 'object',
    properties: {
      criteria: {
        type: 'object',
        properties: criterionProps,
        required: uniqueKeys,
      },
    },
    required: ['criteria'],
  };
}

export function buildDynamicStage2Schema(
  criteria: ReadonlyArray<EligibilityCriterion>,
  maxQuoteWords = 50
): Record<string, unknown> {
  const stage2 = criteria.filter(
    (c) => c.stage === 'STAGE_2_FT' || c.stage === 'STAGE_1_2_BOTH'
  );
  const keys = (stage2.length > 0 ? stage2 : [{ code: 'EC1' }]).map((c) =>
    normalizeStageSchemaKey(c.code)
  );
  const uniqueKeys = Array.from(new Set(keys));
  const criterionProps: Record<string, unknown> = {};
  for (const k of uniqueKeys) {
    criterionProps[k] = {
      type: 'object',
      properties: {
        reasoning: { type: 'string', description: '1-2 sentences, written before the status' },
        status: { type: 'string', enum: ['VIOLATED', 'NOT_VIOLATED'] },
        quotes: buildQuotesArraySchema(maxQuoteWords),
        needs_human: { type: 'boolean' },
      },
      required: ['reasoning', 'status', 'quotes', 'needs_human'],
    };
  }
  return {
    type: 'object',
    properties: {
      criteria: {
        type: 'object',
        properties: criterionProps,
        required: uniqueKeys,
      },
    },
    required: ['criteria'],
  };
}

function resolveScoreSchema(item: QaRubricItem): Record<string, unknown> {
  if (item.options && item.options.length > 0) {
    return { type: 'string', enum: item.options.map(String) };
  }
  if (item.minScore !== undefined && item.maxScore !== undefined && item.maxScore >= item.minScore) {
    const step = item.step && item.step > 0 ? item.step : 1;
    const count = Math.floor((item.maxScore - item.minScore) / step + 1e-9) + 1;
    if (count >= 2 && count <= 11) {
      const vals: string[] = [];
      for (let i = 0; i < count; i++) {
        const val = item.maxScore - i * step;
        vals.push(Number.isInteger(step) && Number.isInteger(val) ? String(val) : val.toFixed(1));
      }
      return { type: 'string', enum: vals };
    }
    return { type: 'string' };
  }
  return { type: 'string', enum: ['1.0', '0.5', '0.0'] };
}

export function buildDynamicStage3Schema(
  qaItems: ReadonlyArray<QaRubricItem>
): Record<string, unknown> {
  const effective =
    qaItems.length > 0
      ? qaItems
      : [{ code: 'QA-1', title: 'Methodological quality', rubric: 'Score 1.0, 0.5, or 0.0.' }];
  const keys = Array.from(new Set(effective.map((i) => normalizeStageSchemaKey(i.code))));
  const itemProps: Record<string, unknown> = {};
  for (const item of effective) {
    const key = normalizeStageSchemaKey(item.code);
    itemProps[key] = {
      type: 'object',
      properties: {
        reasoning: { type: 'string', description: 'max 2 sentences' },
        score: resolveScoreSchema(item),
        quotes: buildQuotesArraySchema(50),
      },
      required: ['reasoning', 'score', 'quotes'],
    };
  }
  return {
    type: 'object',
    properties: {
      items: {
        type: 'object',
        properties: itemProps,
        required: keys,
      },
    },
    required: ['items'],
  };
}
