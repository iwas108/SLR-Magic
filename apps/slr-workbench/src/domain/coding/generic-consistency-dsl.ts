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

export function buildCategoricalFieldMap(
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
      if (m.status === 'NR') out[key] = ['NR'];
      else if (m.value !== undefined && m.value !== null && String(m.value) !== '') out[key] = [String(m.value)];
      else out[key] = [];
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

function stripOuterParens(expr: string): string {
  let s = expr.trim();
  while (s.startsWith('(') && s.endsWith(')')) {
    let depth = 0;
    let quote: string | null = null;
    let enclosesWhole = true;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i]!;
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '\'' || ch === '"') {
        quote = ch;
      } else if (ch === '(' || ch === '[') {
        depth++;
      } else if (ch === ')' || ch === ']') {
        depth--;
        if (depth === 0 && i < s.length - 1) {
          enclosesWhole = false;
          break;
        }
      }
    }
    if (!enclosesWhole || depth !== 0) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

function splitTopLevelBinary(expr: string, op: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i <= expr.length - op.length; i++) {
    const ch = expr[i]!;
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '\'' || ch === '"') { quote = ch; continue; }
    if (ch === '(' || ch === '[') { depth++; continue; }
    if (ch === ')' || ch === ']') { depth = Math.max(0, depth - 1); continue; }
    if (depth === 0 && expr.slice(i, i + op.length) === op) {
      parts.push(expr.slice(start, i));
      start = i + op.length;
      i += op.length - 1;
    }
  }
  parts.push(expr.slice(start));
  return parts;
}

function evaluateSingleAtom(
  expr: string,
  payload: Stage4Payload,
  fieldMap: Readonly<Record<string, readonly string[]>>
): boolean {
  const trimmed = expr.trim();
  if (!trimmed) return true;

  const numMatch = /^([a-z][a-z0-9_]*)\s*(>=|<=|>|<|==|!=)\s*(-?\d+(?:\.\d+)?)$/i.exec(trimmed);
  if (numMatch) {
    const lhs = extractNumericValue(payload.fields?.[numMatch[1]!]);
    if (lhs === null) return false;
    const rhs = Number(numMatch[3]!);
    const op = numMatch[2]!;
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
  const trimmed = stripOuterParens(expression);
  if (!trimmed) return true;

  const iffParts = splitTopLevelBinary(trimmed, '<->');
  if (iffParts.length > 1) {
    return (
      evaluateArithmeticOrPropositionalRule(iffParts[0]!, payload, fieldMap) ===
      evaluateArithmeticOrPropositionalRule(iffParts.slice(1).join('<->'), payload, fieldMap)
    );
  }
  const impParts = splitTopLevelBinary(trimmed, '->');
  if (impParts.length > 1) {
    const p = evaluateArithmeticOrPropositionalRule(impParts[0]!, payload, fieldMap);
    const c = evaluateArithmeticOrPropositionalRule(impParts.slice(1).join('->'), payload, fieldMap);
    return !p || c;
  }
  const orParts = splitTopLevelBinary(trimmed, ' or ');
  if (orParts.length > 1) {
    return orParts.some((part) => evaluateArithmeticOrPropositionalRule(part, payload, fieldMap));
  }
  const andParts = splitTopLevelBinary(trimmed, ' and ');
  if (andParts.length > 1) {
    return andParts.every((part) => evaluateArithmeticOrPropositionalRule(part, payload, fieldMap));
  }
  const notMatch = /^not\s+(.+)$/i.exec(trimmed);
  if (notMatch) {
    return !evaluateArithmeticOrPropositionalRule(notMatch[1]!, payload, fieldMap);
  }
  return evaluateSingleAtom(trimmed, payload, fieldMap);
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
