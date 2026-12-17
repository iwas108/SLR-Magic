import { err, ok, type Result } from '../shared/result';
import type {
  CriterionViolationStatus,
  ScreeningConfidence,
  Stage1CriterionAssessment,
  Stage1CriterionKey,
  Stage1Payload,
  TwinLabel,
} from './types';

export const STAGE1_CRITERION_KEYS: readonly Stage1CriterionKey[] = ['EC1', 'EC2', 'EC3'];
const VALID_STATUSES: readonly CriterionViolationStatus[] = [
  'VIOLATED',
  'NOT_VIOLATED',
];
const VALID_TWIN_LABELS: readonly TwinLabel[] = [
  'DT_SELF',
  'DT_FUNCTIONAL_CANDIDATE',
  'UNCLEAR',
];
const VALID_CONFIDENCE: readonly ScreeningConfidence[] = ['HIGH', 'LOW'];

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

function validateCriterion(
  key: Stage1CriterionKey,
  raw: unknown,
  errors: string[]
): Stage1CriterionAssessment | null {
  if (!isPlainRecord(raw)) {
    errors.push(`criteria.${key} must be an object.`);
    return null;
  }
  const reasoning = raw.reasoning;
  const status = raw.status;
  const quote = raw.quote;

  if (typeof reasoning !== 'string' || reasoning.trim().length === 0) {
    errors.push(`criteria.${key}.reasoning must be a non-empty string.`);
  }
  if (
    typeof status !== 'string' ||
    !VALID_STATUSES.includes(status as CriterionViolationStatus)
  ) {
    errors.push(
      `criteria.${key}.status must be 'VIOLATED' or 'NOT_VIOLATED'.`
    );
  }
  if (typeof quote !== 'string') {
    errors.push(`criteria.${key}.quote must be a string.`);
  }

  if (errors.length > 0) {
    return null;
  }

  return {
    reasoning: (reasoning as string).trim(),
    status: status as CriterionViolationStatus,
    quote: quote as string,
  };
}

function resolveStage1Keys(schema?: Record<string, unknown>, criterionKeys?: readonly string[]): readonly Stage1CriterionKey[] {
  if (criterionKeys && criterionKeys.length > 0) return criterionKeys;
  const criteriaProps = (schema?.properties as Record<string, unknown> | undefined)?.criteria as Record<string, unknown> | undefined;
  const props = criteriaProps?.properties as Record<string, unknown> | undefined;
  if (props && Object.keys(props).length > 0) return Object.keys(props);
  return STAGE1_CRITERION_KEYS;
}

export function parseAndValidateStage1Response(
  rawResponseText: string,
  options?: {
    readonly schema?: Record<string, unknown>;
    readonly criterionKeys?: readonly string[];
    readonly requireLegacyFields?: boolean;
  }
): Result<Stage1Payload> {
  const cleaned = stripMarkdownJsonFence(rawResponseText);
  if (!cleaned) {
    return err('VALIDATION_ERROR', 'LLM response is empty.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (error) {
    return err(
      'VALIDATION_ERROR',
      `Invalid JSON in Stage 1 response: ${(error as Error).message}`
    );
  }

  if (!isPlainRecord(parsed)) {
    return err('VALIDATION_ERROR', 'Stage 1 response root must be an object.');
  }

  const expectedKeys = resolveStage1Keys(options?.schema, options?.criterionKeys);
  const schemaRequired = Array.isArray(options?.schema?.required) ? (options!.schema!.required as string[]) : null;
  const requireLegacy = options?.requireLegacyFields ?? (schemaRequired ? schemaRequired.includes('twin_label') : !options?.schema && !options?.criterionKeys);

  const errors: string[] = [];
  const criteriaRaw = parsed.criteria;
  const validatedCriteria: Record<string, Stage1CriterionAssessment> = {};

  if (!isPlainRecord(criteriaRaw)) {
    errors.push(`criteria must be an object containing ${expectedKeys.join(', ')}.`);
  } else {
    for (const key of expectedKeys) {
      const item = validateCriterion(key, criteriaRaw[key], errors);
      if (item) {
        validatedCriteria[key] = item;
      }
    }
  }

  const twinLabel = parsed.twin_label;
  if (twinLabel !== undefined) {
    if (typeof twinLabel !== 'string' || !VALID_TWIN_LABELS.includes(twinLabel as TwinLabel)) {
      errors.push("twin_label must be 'DT_SELF', 'DT_FUNCTIONAL_CANDIDATE', or 'UNCLEAR'.");
    }
  } else if (requireLegacy) {
    errors.push("twin_label must be 'DT_SELF', 'DT_FUNCTIONAL_CANDIDATE', or 'UNCLEAR'.");
  }

  const abstractMissing = parsed.abstract_missing;
  if (abstractMissing !== undefined) {
    if (typeof abstractMissing !== 'boolean') errors.push('abstract_missing must be a boolean.');
  } else if (requireLegacy) {
    errors.push('abstract_missing must be a boolean.');
  }

  const confidence = parsed.confidence;
  if (confidence !== undefined) {
    if (typeof confidence !== 'string' || !VALID_CONFIDENCE.includes(confidence as ScreeningConfidence)) {
      errors.push("confidence must be 'HIGH' or 'LOW'.");
    }
  } else if (requireLegacy) {
    errors.push("confidence must be 'HIGH' or 'LOW'.");
  }

  if (errors.length > 0) {
    return err('VALIDATION_ERROR', errors.join(' '));
  }

  return ok({
    criteria: validatedCriteria,
    ...(typeof twinLabel === 'string' ? { twin_label: twinLabel as TwinLabel } : {}),
    ...(typeof abstractMissing === 'boolean' ? { abstract_missing: abstractMissing } : {}),
    ...(typeof confidence === 'string' ? { confidence: confidence as ScreeningConfidence } : {}),
  });
}
