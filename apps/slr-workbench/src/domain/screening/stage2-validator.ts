import { err, ok, type Result } from '../shared/result';
import type {
  CriterionViolationStatus,
  QuoteLengthWarning,
  Stage2CriterionAssessment,
  Stage2CriterionKey,
  Stage2Payload,
  Stage2TwinLabel,
  StageQuoteLocationItem,
} from './types';

export const STAGE2_CRITERION_KEYS: readonly Stage2CriterionKey[] = [
  'EC1',
  'EC4',
  'EC5',
  'EC6',
  'EC7',
  'EC8',
  'EC9',
];

const VALID_STATUSES: readonly CriterionViolationStatus[] = [
  'VIOLATED',
  'NOT_VIOLATED',
];

const VALID_STAGE2_TWIN_LABELS: readonly Stage2TwinLabel[] = [
  'DT_SELF',
  'DT_FUNCTIONAL',
  'NO_TWIN',
];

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

export function extractMaxQuoteWordsFromSchema(
  schema?: Record<string, unknown>
): number {
  if (!schema || typeof schema !== 'object') {
    throw new Error('Stage 2 schema is missing or invalid.');
  }

  const quoteProp = findQuoteProperty(schema);
  if (!quoteProp) {
    throw new Error('Stage 2 schema is missing "quote" property definition.');
  }

  if (typeof quoteProp.pattern === 'string') {
    const regexMatch = /\{0,(\d+)\}/.exec(quoteProp.pattern);
    if (regexMatch && regexMatch[1]) {
      const parsed = parseInt(regexMatch[1], 10);
      if (!Number.isNaN(parsed) && parsed >= 0) return parsed + 1;
    }
  }

  if (typeof quoteProp.description === 'string') {
    const match = /(?:max|up\s+to)\s+(\d+)\s+words/i.exec(quoteProp.description);
    if (match && match[1]) {
      const parsed = parseInt(match[1], 10);
      if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    }
  }

  throw new Error(
    'Stage 2 schema quote field missing word limit rule (expected "max N words" in description or "{0,N-1}" in pattern).'
  );
}

function validateStage2Criterion(
  key: Stage2CriterionKey,
  raw: unknown,
  errors: string[]
): Stage2CriterionAssessment | null {
  if (!isPlainRecord(raw)) {
    errors.push(`criteria.${key} must be an object.`);
    return null;
  }
  const reasoning = raw.reasoning;
  const status = raw.status;
  const quotesRaw = raw.quotes;
  const needsHuman = raw.needs_human;

  if (typeof reasoning !== 'string' || reasoning.trim().length === 0) {
    errors.push(`criteria.${key}.reasoning must be a non-empty string.`);
  }
  if (
    typeof status !== 'string' ||
    !VALID_STATUSES.includes(status as CriterionViolationStatus)
  ) {
    errors.push(
      `criteria.${key}.status must be 'VIOLATED' or 'NOT_VIOLATED' (NOT_EVALUATED is forbidden).`
    );
  }
  if (typeof needsHuman !== 'boolean') {
    errors.push(`criteria.${key}.needs_human must be a boolean.`);
  }

  const quotes: StageQuoteLocationItem[] = [];
  if (!Array.isArray(quotesRaw)) {
    errors.push(`criteria.${key}.quotes must be an array.`);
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
          `criteria.${key}.quotes[${i}] must have string quote and non-empty location.`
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
    status: status as CriterionViolationStatus,
    quotes,
    needs_human: needsHuman as boolean,
  };
}

function resolveStage2Keys(schema?: Record<string, unknown>, criterionKeys?: readonly string[]): readonly Stage2CriterionKey[] {
  if (criterionKeys && criterionKeys.length > 0) return criterionKeys;
  const criteriaProps = (schema?.properties as Record<string, unknown> | undefined)?.criteria as Record<string, unknown> | undefined;
  const props = criteriaProps?.properties as Record<string, unknown> | undefined;
  if (props && Object.keys(props).length > 0) return Object.keys(props);
  return STAGE2_CRITERION_KEYS;
}

export function parseAndValidateStage2Response(
  rawResponseText: string,
  options?: {
    readonly schema?: Record<string, unknown>;
    readonly maxQuoteWords?: number;
    readonly criterionKeys?: readonly string[];
    readonly requireLegacyFields?: boolean;
  }
): Result<Stage2Payload> {
  const cleaned = stripMarkdownJsonFence(rawResponseText);
  if (!cleaned) {
    return err('VALIDATION_ERROR', 'Stage 2 LLM response is empty.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (error) {
    return err(
      'VALIDATION_ERROR',
      `Invalid JSON in Stage 2 response: ${(error as Error).message}`
    );
  }

  if (!isPlainRecord(parsed)) {
    return err('VALIDATION_ERROR', 'Stage 2 response root must be an object.');
  }

  if (options?.schema) {
    extractMaxQuoteWordsFromSchema(options.schema);
  }

  const expectedKeys = resolveStage2Keys(options?.schema, options?.criterionKeys);
  const schemaRequired = Array.isArray(options?.schema?.required) ? (options!.schema!.required as string[]) : null;
  const requireLegacy = options?.requireLegacyFields ?? (schemaRequired ? schemaRequired.includes('twin_label') : !options?.schema && !options?.criterionKeys);

  const errors: string[] = [];
  const criteriaRaw = parsed.criteria;
  const validatedCriteria: Record<string, Stage2CriterionAssessment> = {};

  if (!isPlainRecord(criteriaRaw)) {
    errors.push(`criteria must be an object containing ${expectedKeys.join(', ')}.`);
  } else {
    for (const key of expectedKeys) {
      const item = validateStage2Criterion(
        key,
        criteriaRaw[key],
        errors
      );
      if (item) {
        validatedCriteria[key] = item;
      }
    }
  }

  const twinLabel = parsed.twin_label;
  if (twinLabel !== undefined) {
    if (typeof twinLabel !== 'string' || !VALID_STAGE2_TWIN_LABELS.includes(twinLabel as Stage2TwinLabel)) {
      errors.push("twin_label must be 'DT_SELF', 'DT_FUNCTIONAL', or 'NO_TWIN'.");
    }
  } else if (requireLegacy) {
    errors.push("twin_label must be 'DT_SELF', 'DT_FUNCTIONAL', or 'NO_TWIN'.");
  }

  const hil = parsed.hil;
  if (hil !== undefined) {
    if (typeof hil !== 'boolean') errors.push('hil must be a boolean.');
  } else if (requireLegacy) {
    errors.push('hil must be a boolean.');
  }

  if (errors.length > 0) {
    return err('VALIDATION_ERROR', errors.join(' '));
  }

  return ok({
    criteria: validatedCriteria,
    ...(typeof twinLabel === 'string' ? { twin_label: twinLabel as Stage2TwinLabel } : {}),
    ...(typeof hil === 'boolean' ? { hil } : {}),
  });
}

/** Collect non-blocking QUOTE_OVER_LIMIT flags for Stage 2 quotes exceeding maxQuoteWords. */
export function collectStage2QuoteLengthWarnings(
  payload: Stage2Payload,
  maxQuoteWords: number
): readonly QuoteLengthWarning[] {
  if (maxQuoteWords <= 0) return [];
  const warnings: QuoteLengthWarning[] = [];
  for (const key of Object.keys(payload.criteria)) {
    const quotes = payload.criteria[key]?.quotes ?? [];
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
