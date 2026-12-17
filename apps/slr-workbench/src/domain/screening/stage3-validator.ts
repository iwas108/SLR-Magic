import { err, ok, type Result } from '../shared/result';
import type {
  QaScoreString,
  QuoteLengthWarning,
  Stage3ItemAssessment,
  Stage3ItemKey,
  Stage3Payload,
  StageQuoteLocationItem,
} from './types';

export const STAGE3_ITEM_KEYS: readonly Stage3ItemKey[] = [
  'QA1',
  'QA2',
  'QA3',
  'QA4',
  'QA5',
  'QA6',
  'QA7',
  'QA8',
];

const VALID_SCORES: readonly QaScoreString[] = ['1.0', '0.5', '0.0'];

function stripMarkdownJsonFence(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function findQuoteProperty(
  obj: unknown
): { readonly description?: unknown; readonly pattern?: unknown } | null {
  if (!obj || typeof obj !== 'object') return null;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = findQuoteProperty(item);
      if (found) return found;
    }
    return null;
  }
  const rec = obj as Record<string, unknown>;
  if (rec.properties && typeof rec.properties === 'object' && !Array.isArray(rec.properties)) {
    const props = rec.properties as Record<string, unknown>;
    if (props.quote && typeof props.quote === 'object' && !Array.isArray(props.quote)) {
      return props.quote as { readonly description?: unknown; readonly pattern?: unknown };
    }
  }
  for (const val of Object.values(rec)) {
    const found = findQuoteProperty(val);
    if (found) return found;
  }
  return null;
}

export function extractMaxQuoteWordsFromStage3Schema(
  schema?: Record<string, unknown>
): number {
  if (!schema || typeof schema !== 'object') {
    throw new Error('Stage 3 schema is missing or invalid.');
  }

  const quoteProp = findQuoteProperty(schema);
  if (!quoteProp) {
    throw new Error('Stage 3 schema is missing "quote" property definition.');
  }

  if (typeof quoteProp.pattern === 'string') {
    const regexMatch = /\{0,(\d+)\}/.exec(quoteProp.pattern);
    if (regexMatch && regexMatch[1]) {
      const parsed = parseInt(regexMatch[1], 10);
      if (!Number.isNaN(parsed) && parsed >= 0) return parsed + 1;
    }
  }

  if (typeof quoteProp.description === 'string') {
    const match = /(?:max(?:imum)?|up\s+to|under|at\s+most)\s+(\d+)\s+words/i.exec(quoteProp.description);
    if (match && match[1]) {
      const parsed = parseInt(match[1], 10);
      if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    }
  }

  throw new Error(
    'Stage 3 schema quote field missing word limit rule (expected "max N words" in description or "{0,N-1}" in pattern).'
  );
}

function resolveStage3ItemSpec(schema?: Record<string, unknown>, itemKeys?: readonly string[]): {
  readonly keys: readonly Stage3ItemKey[];
  readonly allowedByKey: Readonly<Record<string, readonly string[] | null>>;
} {
  const itemsProps = (schema?.properties as Record<string, unknown> | undefined)?.items as Record<string, unknown> | undefined;
  const props = itemsProps?.properties as Record<string, unknown> | undefined;
  const keys = itemKeys && itemKeys.length > 0
    ? itemKeys
    : props && Object.keys(props).length > 0
      ? Object.keys(props)
      : STAGE3_ITEM_KEYS;
  const allowedByKey: Record<string, readonly string[] | null> = {};
  for (const k of keys) {
    const itemDef = props?.[k] as Record<string, unknown> | undefined;
    const scoreDef = (itemDef?.properties as Record<string, unknown> | undefined)?.score as Record<string, unknown> | undefined;
    allowedByKey[k] = Array.isArray(scoreDef?.enum)
      ? (scoreDef!.enum as unknown[]).map(String)
      : props
        ? null
        : VALID_SCORES;
  }
  return { keys, allowedByKey };
}

export function extractStage3ValidationSpec(schema?: Record<string, unknown>): {
  readonly itemKeys: readonly Stage3ItemKey[];
  readonly allowedScoresByKey: Readonly<Record<string, readonly number[]>>;
} {
  const spec = resolveStage3ItemSpec(schema);
  const allowedScoresByKey: Record<string, readonly number[]> = {};
  for (const k of spec.keys) {
    const raw = spec.allowedByKey[k];
    if (raw) {
      const nums = raw.map(Number).filter(Number.isFinite);
      if (nums.length > 0) allowedScoresByKey[k] = nums;
    }
  }
  return { itemKeys: spec.keys, allowedScoresByKey };
}

function validateStage3Item(
  key: Stage3ItemKey,
  raw: unknown,
  allowedScores: readonly string[] | null,
  errors: string[]
): Stage3ItemAssessment | null {
  if (!isPlainRecord(raw)) {
    errors.push(`items.${key} must be an object.`);
    return null;
  }
  const reasoning = raw.reasoning;
  const score = raw.score;
  const quotesRaw = raw.quotes;

  if (typeof reasoning !== 'string' || reasoning.trim().length === 0) {
    errors.push(`items.${key}.reasoning must be a non-empty string.`);
  }
  const scoreStr = typeof score === 'number' ? String(score) : score;
  if (typeof scoreStr !== 'string' || scoreStr.trim().length === 0) {
    errors.push(`items.${key}.score must be a valid score string.`);
  } else if (allowedScores && !allowedScores.includes(scoreStr)) {
    errors.push(`items.${key}.score must be one of: ${allowedScores.join(', ')}.`);
  } else if (!allowedScores && !Number.isFinite(Number(scoreStr))) {
    errors.push(`items.${key}.score must be numeric.`);
  }

  const quotes: StageQuoteLocationItem[] = [];
  if (!Array.isArray(quotesRaw)) {
    errors.push(`items.${key}.quotes must be an array.`);
  } else {
    for (let i = 0; i < quotesRaw.length; i += 1) {
      const q = quotesRaw[i];
      if (
        !isPlainRecord(q) ||
        typeof q.quote !== 'string' ||
        typeof q.location !== 'string' ||
        q.location.trim().length === 0
      ) {
        errors.push(
          `items.${key}.quotes[${i}] must have string quote and non-empty location.`
        );
      } else {
        quotes.push({
          quote: q.quote,
          location: q.location.trim(),
        });
      }
    }
  }

  if (errors.length > 0) {
    return null;
  }

  return {
    reasoning: (reasoning as string).trim(),
    score: scoreStr as QaScoreString,
    quotes,
  };
}

export function parseAndValidateStage3Response(
  rawResponseText: string,
  options?: {
    readonly schema?: Record<string, unknown>;
    readonly maxQuoteWords?: number;
    readonly itemKeys?: readonly string[];
  }
): Result<Stage3Payload> {
  if (options?.schema) {
    extractMaxQuoteWordsFromStage3Schema(options.schema);
  }

  const cleaned = stripMarkdownJsonFence(rawResponseText);
  if (!cleaned) {
    return err('VALIDATION_ERROR', 'Stage 3 LLM response is empty.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (error) {
    return err(
      'VALIDATION_ERROR',
      `Invalid JSON in Stage 3 response: ${(error as Error).message}`
    );
  }

  if (!isPlainRecord(parsed)) {
    return err('VALIDATION_ERROR', 'Stage 3 response root must be an object.');
  }

  const spec = resolveStage3ItemSpec(options?.schema, options?.itemKeys);
  const errors: string[] = [];
  const itemsRaw = parsed.items;
  const validatedItems: Record<string, Stage3ItemAssessment> = {};

  if (!isPlainRecord(itemsRaw)) {
    errors.push(`items must be an object containing ${spec.keys.join(', ')}.`);
  } else {
    for (const key of spec.keys) {
      const item = validateStage3Item(key, itemsRaw[key], spec.allowedByKey[key] ?? VALID_SCORES, errors);
      if (item) {
        validatedItems[key] = item;
      }
    }
  }

  if (errors.length > 0) {
    return err('VALIDATION_ERROR', errors.join(' '));
  }

  return ok({
    items: validatedItems,
  });
}

/** Collect non-blocking QUOTE_OVER_LIMIT flags for Stage 3 quotes exceeding maxQuoteWords. */
export function collectStage3QuoteLengthWarnings(
  payload: Stage3Payload,
  maxQuoteWords: number
): readonly QuoteLengthWarning[] {
  if (maxQuoteWords <= 0) return [];
  const warnings: QuoteLengthWarning[] = [];
  for (const key of Object.keys(payload.items)) {
    const quotes = payload.items[key]?.quotes ?? [];
    for (let i = 0; i < quotes.length; i += 1) {
      const trimmed = quotes[i]!.quote.trim();
      if (!trimmed) continue;
      const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
      if (wordCount > maxQuoteWords) {
        warnings.push({
          code: 'QUOTE_OVER_LIMIT',
          itemKey: key,
          quoteIndex: i,
          wordCount,
          maxQuoteWords,
        });
      }
    }
  }
  return warnings;
}
