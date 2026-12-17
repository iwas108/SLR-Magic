import type {
  CodingValidationFlag,
  Stage4FieldMeasurement,
  Stage4FieldSingleChoice,
} from './types';
import type { CodebookFieldDef } from './validate';

export function hasCustomMeasurementSchema(fieldDef: CodebookFieldDef): boolean {
  return Boolean(fieldDef.item_fields && !('value' in fieldDef.item_fields));
}

export function hasMeasurementContent(
  fieldDef: CodebookFieldDef,
  field: Stage4FieldMeasurement
): boolean {
  if (typeof field.value === 'string' && field.value.trim().length > 0) return true;
  if (typeof field.value === 'number' && Number.isFinite(field.value)) return true;
  if (typeof field.value === 'boolean') return true;
  if (!hasCustomMeasurementSchema(fieldDef)) return false;
  const raw = field as unknown as Record<string, unknown>;
  return Object.entries(fieldDef.item_fields!).some(([k, def]) => {
    if (def.type === 'evidence_ref') return false;
    if (typeof raw[k] === 'boolean') return true;
    if (typeof raw[k] === 'number' && Number.isFinite(raw[k])) return true;
    return typeof raw[k] === 'string' && raw[k].trim().length > 0;
  });
}

function collectMeasurementEvidenceIds(
  fieldDef: CodebookFieldDef,
  field: Stage4FieldMeasurement
): { readonly hasAnyEvidence: boolean; readonly idsToVerify: string[] } {
  const ids = new Set<string>(field.evidence_ids ?? []);
  let hasTextQuote = Boolean(field.evidence_text);
  if (fieldDef.item_fields) {
    const raw = field as unknown as Record<string, unknown>;
    for (const [k, def] of Object.entries(fieldDef.item_fields)) {
      if (def.type === 'evidence_ref' && Array.isArray(raw[k])) {
        for (const item of raw[k]) {
          if (typeof item === 'string' && item.trim().length > 0) {
            if (k === 'evidence_ids' || /^E\d+$/i.test(item.trim())) ids.add(item);
            else hasTextQuote = true;
          }
        }
      }
    }
  }
  return { hasAnyEvidence: ids.size > 0 || hasTextQuote, idsToVerify: Array.from(ids) };
}

export function validateMeasurementField(
  fieldDef: CodebookFieldDef,
  field: Stage4FieldMeasurement,
  evidenceIdsSet: ReadonlySet<string>,
  unverifiedSet: ReadonlySet<string>,
  flags: CodingValidationFlag[]
): void {
  const isCustom = hasCustomMeasurementSchema(fieldDef);
  const hasValue = hasMeasurementContent(fieldDef, field);
  const status = field.status ?? (hasValue ? 'CODED' : 'NR');
  if (status === 'NR') return;
  if (!hasValue) {
    flags.push({
      fieldId: fieldDef.id,
      rule: 'MEASUREMENT_VALUE_REQUIRED',
      message: `Field '${fieldDef.id}' has status CODED but missing value.`,
      severity: 'ERROR',
    });
  }
  if ((!isCustom || (fieldDef.item_fields && 'unit' in fieldDef.item_fields)) && (!field.unit || field.unit.trim().length === 0)) {
    flags.push({
      fieldId: fieldDef.id,
      rule: 'MEASUREMENT_UNIT_REQUIRED',
      message: `Field '${fieldDef.id}' has value but missing unit.`,
      severity: 'WARNING',
    });
  }
  const { hasAnyEvidence, idsToVerify: eids } = collectMeasurementEvidenceIds(fieldDef, field);
  if (!hasAnyEvidence) {
    flags.push({
      fieldId: fieldDef.id,
      rule: 'EVIDENCE_REQUIRED',
      message: `Field '${fieldDef.id}' requires evidence citation.`,
      severity: 'WARNING',
    });
  }
  for (const eid of eids) {
    if (!evidenceIdsSet.has(eid)) {
      flags.push({
        fieldId: fieldDef.id,
        rule: 'EVIDENCE_REF_MISSING',
        message: `Field '${fieldDef.id}' references missing evidence '${eid}'.`,
        severity: 'ERROR',
      });
    }
    if (unverifiedSet.has(eid)) {
      flags.push({
        fieldId: fieldDef.id,
        rule: 'UNVERIFIED_QUOTE',
        message: `Field '${fieldDef.id}' references unverified quote '${eid}'.`,
        severity: 'WARNING',
      });
    }
  }
}

export function validateChoiceField(
  fieldDef: CodebookFieldDef,
  choiceField: Stage4FieldSingleChoice,
  evidenceIdsSet: ReadonlySet<string>,
  unverifiedSet: ReadonlySet<string>,
  flags: CodingValidationFlag[]
): void {
  const allowedCodes = new Set((fieldDef.codes ?? []).map((c) => c.code));
  const codes = choiceField.codes ?? [];
  if (fieldDef.type === 'single_choice') {
    if (codes.length !== 1) {
      flags.push({
        fieldId: fieldDef.id,
        rule: 'SINGLE_CHOICE_CARDINALITY',
        message: `Single-choice field '${fieldDef.id}' requires exactly 1 code, got ${codes.length}.`,
        severity: 'ERROR',
      });
    }
  } else if (fieldDef.type === 'multi_choice') {
    if (codes.length === 0) {
      flags.push({
        fieldId: fieldDef.id,
        rule: 'MULTI_CHOICE_CARDINALITY',
        message: `Multi-choice field '${fieldDef.id}' requires at least 1 code.`,
        severity: 'ERROR',
      });
    }
  }

  for (const c of codes) {
    if (!allowedCodes.has(c)) {
      flags.push({
        fieldId: fieldDef.id,
        rule: 'UNKNOWN_CODE',
        message: `Code '${c}' is not in codebook for field '${fieldDef.id}'.`,
        severity: 'ERROR',
      });
    }
    if (
      c === 'OTHER' &&
      (!choiceField.other_text || choiceField.other_text.trim().length === 0)
    ) {
      flags.push({
        fieldId: fieldDef.id,
        rule: 'OTHER_REQUIRES_TEXT',
        message: `Field '${fieldDef.id}' has code OTHER but other_text is empty.`,
        severity: 'ERROR',
      });
    }
  }

  const requiresEvidence = !codes.every((c: string) => c === 'NR' || c === 'NA');
  if (requiresEvidence && (choiceField.evidence_ids ?? []).length === 0) {
    flags.push({
      fieldId: fieldDef.id,
      rule: 'EVIDENCE_REQUIRED',
      message: `Field '${fieldDef.id}' requires at least one evidence item.`,
      severity: 'ERROR',
    });
  }

  for (const eid of choiceField.evidence_ids ?? []) {
    if (!evidenceIdsSet.has(eid)) {
      flags.push({
        fieldId: fieldDef.id,
        rule: 'EVIDENCE_REF_MISSING',
        message: `Field '${fieldDef.id}' references non-existent evidence '${eid}'.`,
        severity: 'ERROR',
      });
    }
    if (unverifiedSet.has(eid)) {
      flags.push({
        fieldId: fieldDef.id,
        rule: 'UNVERIFIED_QUOTE',
        message: `Field '${fieldDef.id}' references unverified quote '${eid}'.`,
        severity: 'WARNING',
      });
    }
  }
}
