import type { ConsistencyRule } from '@slr-magic/contracts';
import { evaluateConsistencyRule } from './consistency-evaluator';
import {
  isStage4FieldItemList,
  type CodingValidationFlag,
  type Stage4FieldEntry,
  type Stage4FieldMeasurement,
  type Stage4Payload,
} from './types';
import type { CodebookDef } from './validate';

export function isEdgeDtCodebook(codebook?: CodebookDef): boolean {
  if (!codebook) return true;
  if (codebook.codebook_id?.startsWith('edge_dt')) return true;
  const fields = Array.isArray(codebook.fields) ? codebook.fields : [];
  if (!codebook.codebook_id && fields.length === 0) return true;
  const ids = new Set(fields.map((f) => f.id));
  return (
    ids.has('twin_label') ||
    ids.has('hardware_units') ||
    ids.has('runtime_measurements') ||
    ids.has('physical_footprint')
  );
}

function buildCategoricalFieldMap(
  payload: Stage4Payload
): Readonly<Record<string, readonly string[]>> {
  const out: Record<string, readonly string[]> = {};
  for (const [key, entry] of Object.entries(payload.fields ?? {})) {
    if (!entry) continue;
    if ('codes' in entry && Array.isArray(entry.codes)) {
      out[key] = entry.codes;
    } else if (isStage4FieldItemList(entry)) {
      out[key] = entry.status === 'CODED' ? ['CODED'] : [entry.status];
    } else {
      const m = entry as Stage4FieldMeasurement;
      out[key] = m.status === 'NR' ? ['NR'] : [String(m.value ?? '')];
    }
  }
  return out;
}

function extractNumericValue(entry?: Stage4FieldEntry): number | null {
  if (!entry || isStage4FieldItemList(entry)) return null;
  if ('value' in entry) {
    const num = Number(String(entry.value ?? '').trim());
    return Number.isFinite(num) && String(entry.value ?? '').trim() !== ''
      ? num
      : null;
  }
  return null;
}

function evaluateSingleExpression(
  expr: string,
  payload: Stage4Payload,
  fieldMap: Readonly<Record<string, readonly string[]>>
): boolean {
  const trimmed = expr.trim();
  if (!trimmed) return true;

  if (trimmed.startsWith('not (')) {
    if (trimmed.endsWith(')')) {
      return !evaluateArithmeticOrPropositionalRule(
        trimmed.slice(5, -1),
        payload,
        fieldMap
      );
    }
  }

  const numMatch = /^([a-z][a-z0-9_]*)\s*(>=|<=|>|<|==|!=)\s*(-?\d+(?:\.\d+)?)$/i.exec(
    trimmed
  );
  if (numMatch) {
    const fieldId = numMatch[1]!;
    const op = numMatch[2]!;
    const rhs = Number(numMatch[3]!);
    const lhs = extractNumericValue(payload.fields?.[fieldId]);
    if (lhs === null) return false;
    if (op === '>') return lhs > rhs;
    if (op === '>=') return lhs >= rhs;
    if (op === '<') return lhs < rhs;
    if (op === '<=') return lhs <= rhs;
    if (op === '==') return lhs === rhs;
    return lhs !== rhs;
  }

  return evaluateConsistencyRule(trimmed, fieldMap);
}

export function evaluateArithmeticOrPropositionalRule(
  expression: string,
  payload: Stage4Payload,
  cachedFieldMap?: Readonly<Record<string, readonly string[]>>
): boolean {
  const fieldMap = cachedFieldMap ?? buildCategoricalFieldMap(payload);
  const trimmed = expression.trim();
  if (!trimmed) return true;

  if (trimmed.includes('<->')) {
    const [left, right] = trimmed.split('<->');
    return (
      evaluateArithmeticOrPropositionalRule(left!, payload, fieldMap) ===
      evaluateArithmeticOrPropositionalRule(right!, payload, fieldMap)
    );
  }

  if (trimmed.includes('->')) {
    const [premise, conclusion] = trimmed.split('->');
    const p = evaluateArithmeticOrPropositionalRule(premise!, payload, fieldMap);
    const c = evaluateArithmeticOrPropositionalRule(
      conclusion!,
      payload,
      fieldMap
    );
    return !p || c;
  }

  if (trimmed.includes(' or ')) {
    return trimmed
      .split(' or ')
      .some((part) => evaluateArithmeticOrPropositionalRule(part, payload, fieldMap));
  }

  if (trimmed.includes(' and ')) {
    return trimmed
      .split(' and ')
      .every((part) => evaluateArithmeticOrPropositionalRule(part, payload, fieldMap));
  }

  return evaluateSingleExpression(trimmed, payload, fieldMap);
}

export function evaluateProtocolConsistencyRules(
  payload: Stage4Payload,
  rules: readonly ConsistencyRule[]
): readonly CodingValidationFlag[] {
  if (rules.length === 0) return [];
  const fieldMap = buildCategoricalFieldMap(payload);
  const flags: CodingValidationFlag[] = [];
  for (const rule of rules) {
    if (!evaluateArithmeticOrPropositionalRule(rule.expression, payload, fieldMap)) {
      flags.push({
        rule: `PROTOCOL_RULE_${rule.id}`,
        message: rule.description,
        severity: rule.severity,
      });
    }
  }
  return flags;
}
