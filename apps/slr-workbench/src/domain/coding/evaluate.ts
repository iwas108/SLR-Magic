import type { ConsistencyRule } from '@slr-magic/contracts';
import { deriveCodingVariables, parseCodebookMajorVersion } from './derive';
import {
  evaluateProtocolConsistencyRules,
  isEdgeDtCodebook,
} from './generic-consistency-dsl';
import {
  isStage4FieldItemList,
  type CodingDerivedVariables,
  type CodingValidationFlag,
  type CodingValidationResult,
  type CodingValidationStatus,
  type Stage4FieldEntry,
  type Stage4FieldMeasurement,
  type Stage4ItemListItem,
  type Stage4Payload,
} from './types';
import { validateCodingPayload, type CodebookDef, type CodebookFieldDef } from './validate';
import { hasMeasurementContent } from './validate-field-rules';

export interface IncompleteSubfieldIssue {
  readonly fieldId: string;
  readonly itemIndex?: number;
  readonly subfield: string;
  readonly message: string;
}

const COMPLETENESS_ERROR_RULES = new Set([
  'FIELD_MISSING',
  'SINGLE_CHOICE_CARDINALITY',
  'MULTI_CHOICE_CARDINALITY',
  'MEASUREMENT_VALUE_REQUIRED',
  'EVIDENCE_REQUIRED',
]);

function str(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function checkItemRequiredTextSubfields(
  fieldDef: CodebookFieldDef,
  item: Stage4ItemListItem,
  idx: number,
  issues: IncompleteSubfieldIssue[],
  isEdgeDt: boolean
): void {
  const itemFields = fieldDef.item_fields ?? {};
  const addIssue = (subfield: string, label: string) => {
    issues.push({
      fieldId: fieldDef.id,
      itemIndex: idx,
      subfield,
      message: `${fieldDef.id} row ${idx + 1} is missing required ${label}.`,
    });
  };

  for (const [subKey, subDef] of Object.entries(itemFields)) {
    if (subDef.type === 'single_choice' && str(item[subKey]) === '') {
      addIssue(subKey, subKey);
    } else if (subDef.type === 'boolean' && typeof item[subKey] !== 'boolean') {
      addIssue(subKey, subKey);
    } else if (subDef.required && str(item[subKey]) === '') {
      addIssue(subKey, subKey);
    }
  }

  if (isEdgeDt && fieldDef.id === 'hardware_units') {
    if ('unit_id' in itemFields && str(item.unit_id) === '') addIssue('unit_id', 'unit_id');
    if ('model_verbatim' in itemFields && str(item.model_verbatim) === '') addIssue('model_verbatim', 'model_verbatim');
  } else if (isEdgeDt && fieldDef.id === 'runtime_measurements') {
    if ('metric_verbatim' in itemFields && str(item.metric_verbatim) === '') addIssue('metric_verbatim', 'metric_verbatim');
    if ('device_ref' in itemFields && str(item.device_ref) === '') addIssue('device_ref', 'device_ref');
    if (str(item.value) !== '' && 'location' in itemFields && str(item.location) === '') addIssue('location', 'location');
  } else if (isEdgeDt && fieldDef.id === 'resource_budget') {
    if ('resource' in itemFields && str(item.resource) === '') addIssue('resource', 'resource');
    if ('limit_value' in itemFields && str(item.limit_value) === '') addIssue('limit_value', 'limit_value');
  } else if (isEdgeDt && fieldDef.id === 'physical_footprint') {
    if ('device_ref' in itemFields && str(item.device_ref) === '') addIssue('device_ref', 'device_ref');
    if ('location' in itemFields && str(item.location) === '') addIssue('location', 'location');
    const kind = str(item.kind).toUpperCase();
    if (kind === 'SIZE' || kind === 'MASS') {
      if (str(item.value) === '') addIssue('value', 'value');
      if (str(item.unit) === '') addIssue('unit', 'unit');
    }
  } else if (isEdgeDt && fieldDef.id === 'models') {
    if ('name_verbatim' in itemFields && str(item.name_verbatim) === '') addIssue('name_verbatim', 'name_verbatim');
    if ('accuracy_metric_verbatim' in itemFields && str(item.accuracy_metric_verbatim) === '') {
      addIssue('accuracy_metric_verbatim', 'accuracy_metric_verbatim');
    }
    const host = str(item.host).toUpperCase();
    if ('device_ref' in itemFields && host !== 'NR' && host !== 'NA' && str(item.device_ref) === '') {
      addIssue('device_ref', 'device_ref');
    }
  } else if (isEdgeDt && fieldDef.id === 'protocols') {
    if ('name_verbatim' in itemFields && str(item.name_verbatim) === '') addIssue('name_verbatim', 'name_verbatim');
  }
}

export function findIncompleteSubfields(
  payload: Stage4Payload,
  codebook: CodebookDef
): readonly IncompleteSubfieldIssue[] {
  const issues: IncompleteSubfieldIssue[] = [];
  const fields = payload.fields ?? {};
  const isEdgeDt = isEdgeDtCodebook(codebook);

  for (const fieldDef of codebook.fields ?? []) {
    const entry = fields[fieldDef.id];
    if (!entry) {
      if (!fieldDef.optional) {
        issues.push({
          fieldId: fieldDef.id,
          subfield: fieldDef.id,
          message: `Field '${fieldDef.id}' has not been coded yet.`,
        });
      }
      continue;
    }

    if (fieldDef.type === 'single_choice' || fieldDef.type === 'multi_choice') {
      const codes = 'codes' in entry && Array.isArray(entry.codes) ? entry.codes : [];
      if (codes.length === 0) {
        issues.push({
          fieldId: fieldDef.id,
          subfield: 'codes',
          message: `Field '${fieldDef.id}' has no code selected.`,
        });
      }
    } else if (fieldDef.type === 'boolean' || fieldDef.type === 'numeric' || fieldDef.type === 'free_text') {
      const rec = entry as unknown as Record<string, unknown>;
      if (rec.status !== 'NR') {
        const val = rec.value;
        const ok =
          fieldDef.type === 'boolean'
            ? typeof val === 'boolean'
            : fieldDef.type === 'numeric'
              ? typeof val === 'number' && Number.isFinite(val)
              : typeof val === 'string' && val.trim().length > 0;
        if (!ok) {
          issues.push({ fieldId: fieldDef.id, subfield: 'value', message: `Field '${fieldDef.id}' is missing value.` });
        }
      }
    } else if (fieldDef.type === 'measurement') {
      const m = entry as Stage4FieldMeasurement;
      if (m.status !== 'NR') {
        if (!hasMeasurementContent(fieldDef, m) && !m.single_run) {
          issues.push({ fieldId: fieldDef.id, subfield: 'value', message: `Field '${fieldDef.id}' is missing value.` });
        }
        if (fieldDef.item_fields && 'location' in fieldDef.item_fields && str(m.location) === '' && str(m.value) !== '') {
          issues.push({ fieldId: fieldDef.id, subfield: 'location', message: `Field '${fieldDef.id}' is missing location.` });
        }
      }
    } else if (fieldDef.type === 'item_list' && isStage4FieldItemList(entry) && entry.status === 'CODED') {
      if (entry.items.length === 0 && !fieldDef.optional) {
        issues.push({
          fieldId: fieldDef.id,
          subfield: 'items',
          message: `Field '${fieldDef.id}' is marked CODED but has no items.`,
        });
      }
      entry.items.forEach((item, idx) => checkItemRequiredTextSubfields(fieldDef, item, idx, issues, isEdgeDt));
    }
  }

  return issues;
}

export function evaluateCodingPayload(params: {
  readonly payload: Stage4Payload;
  readonly codebook: CodebookDef;
  readonly fullText?: string;
  readonly maxQuoteWords?: number;
  readonly verifyQuotes?: boolean;
  readonly allowIncomplete?: boolean;
  readonly consistencyRules?: readonly ConsistencyRule[];
}): {
  readonly verifiedPayload: Stage4Payload;
  readonly validation: CodingValidationResult;
  readonly derived: CodingDerivedVariables;
  readonly incompleteSubfields: readonly IncompleteSubfieldIssue[];
} {
  const { validation, verifiedPayload } = validateCodingPayload({
    payload: params.payload,
    codebook: params.codebook,
    fullText: params.fullText,
    maxQuoteWords: params.maxQuoteWords,
    verifyQuotes: params.verifyQuotes,
  });

  const derived = deriveCodingVariables(verifiedPayload, params.codebook);
  const flags: CodingValidationFlag[] = [...validation.flags];
  const isEdgeDt = isEdgeDtCodebook(params.codebook);
  const major = isEdgeDt ? parseCodebookMajorVersion(params.codebook.version) : 2;

  let updatedFields: Record<string, Stage4FieldEntry> = { ...verifiedPayload.fields };
  if (major === 2 && isEdgeDt) {
    if (derived.TARGET_NOT_EDGE_TWIN_HOST) {
      const rm = updatedFields['runtime_measurements'];
      if (rm) {
        updatedFields = { ...updatedFields, runtime_measurements: { ...rm, needs_review: true } };
      }
      flags.push({
        fieldId: 'runtime_measurements',
        rule: 'TARGET_NOT_EDGE_TWIN_HOST',
        message: 'Runtime measurement specifies TARGET execution on non-edge or non-TWIN_HOST device, so R cannot be awarded.',
        severity: 'WARNING',
      });
    }
    if (derived.NO_R_DESPITE_EC6) {
      flags.push({
        rule: 'NO_R_DESPITE_EC6',
        message: 'Paper met EC-6 (reported empirical evaluation) but no runtime dimension achieved R.',
        severity: 'WARNING',
      });
    }
  }

  if (params.consistencyRules && params.consistencyRules.length > 0) {
    flags.push(...evaluateProtocolConsistencyRules(verifiedPayload, params.consistencyRules));
  }

  const incompleteSubfields = params.allowIncomplete
    ? findIncompleteSubfields({ ...verifiedPayload, fields: updatedFields }, params.codebook)
    : [];

  for (const issue of incompleteSubfields) {
    if (!flags.some((f) => f.fieldId === issue.fieldId && COMPLETENESS_ERROR_RULES.has(f.rule))) {
      flags.push({
        fieldId: issue.fieldId,
        rule: 'INCOMPLETE_REQUIRED_SUBFIELD',
        message: issue.message,
        severity: 'WARNING',
      });
    }
  }

  const hasHardError = flags.some((f) =>
    params.allowIncomplete ? f.severity === 'ERROR' && !COMPLETENESS_ERROR_RULES.has(f.rule) : f.severity === 'ERROR'
  );
  const hasAnyError = flags.some((f) => f.severity === 'ERROR');
  const hasWarning = flags.some((f) => f.severity === 'WARNING');

  let status: CodingValidationStatus;
  if (params.allowIncomplete) {
    if (hasHardError) {
      status = 'INVALID';
    } else if (incompleteSubfields.length > 0 || hasAnyError) {
      status = 'INCOMPLETE';
    } else if (hasWarning || validation.unverifiedQuotes.length > 0) {
      status = 'VALID_WITH_FLAGS';
    } else {
      status = 'VALID';
    }
  } else {
    status = hasAnyError ? 'INVALID' : hasWarning || validation.unverifiedQuotes.length > 0 ? 'VALID_WITH_FLAGS' : 'VALID';
  }

  return {
    verifiedPayload: { ...verifiedPayload, fields: updatedFields },
    validation: { ...validation, flags, status },
    derived,
    incompleteSubfields,
  };
}
