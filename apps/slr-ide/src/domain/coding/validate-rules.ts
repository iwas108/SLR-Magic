import {
  isStage4FieldItemList,
  type CodingValidationFlag,
  type Stage4FieldEntry,
  type Stage4FieldItemList,
  type Stage4FieldMeasurement,
  type Stage4FieldSingleChoice,
} from './types';
import type { CodebookFieldDef } from './validate';
import {
  validateMeasurementField,
  validateChoiceField,
} from './validate-field-rules';

export { validateMeasurementField, validateChoiceField };

export function validateItemList(
  fieldDef: CodebookFieldDef,
  field: Stage4FieldItemList,
  evidenceIdsSet: ReadonlySet<string>,
  unverifiedSet: ReadonlySet<string>,
  flags: CodingValidationFlag[],
  validUnitIds?: ReadonlySet<string>,
  isEdgeDt = false
): void {
  if (field.status === 'NR' && field.items.length > 0) {
    flags.push({ fieldId: fieldDef.id, rule: 'ITEM_LIST_NR_EMPTY', message: `Field '${fieldDef.id}' status is 'NR' but contains ${field.items.length} items.`, severity: 'ERROR' });
  }
  if (field.status === 'NR') return;

  if (isEdgeDt && fieldDef.id === 'hardware_units') {
    const seenUnitIds = new Set<string>();
    for (const item of field.items) {
      if (typeof item.unit_id === 'string' && item.unit_id.trim()) {
        const uid = item.unit_id.trim();
        if (seenUnitIds.has(uid)) {
          flags.push({ fieldId: fieldDef.id, rule: 'DUPLICATE_UNIT_ID', message: `Duplicate unit_id '${uid}' found in hardware_units.`, severity: 'WARNING' });
        }
        seenUnitIds.add(uid);
      }
    }
  }

  for (const item of field.items) {
    if (item.value && item.value.trim().length > 0) {
      if (!item.unit?.trim()) {
        flags.push({ fieldId: fieldDef.id, rule: 'MEASUREMENT_UNIT_REQUIRED', message: `Measurement item in '${fieldDef.id}' has value '${item.value}' but missing unit.`, severity: 'WARNING' });
      }
      if (!item.location?.trim()) {
        flags.push({ fieldId: fieldDef.id, rule: 'MEASUREMENT_LOCATION_REQUIRED', message: `Measurement item in '${fieldDef.id}' has value '${item.value}' but missing location.`, severity: 'WARNING' });
      }
    }
    for (const eid of item.evidence_ids ?? []) {
      if (!evidenceIdsSet.has(eid)) {
        flags.push({ fieldId: fieldDef.id, rule: 'EVIDENCE_REF_MISSING', message: `Item in '${fieldDef.id}' references missing evidence '${eid}'.`, severity: 'ERROR' });
      }
      if (unverifiedSet.has(eid)) {
        flags.push({ fieldId: fieldDef.id, rule: 'UNVERIFIED_QUOTE', message: `Item in '${fieldDef.id}' references unverified quote '${eid}'.`, severity: 'WARNING' });
      }
    }

    if (fieldDef.item_fields) {
      for (const [subKey, subDefRaw] of Object.entries(fieldDef.item_fields)) {
        const subDef = subDefRaw as {
          type?: string;
          codes?: ReadonlyArray<{ code: string }>;
        };
        if (
          subDef &&
          subDef.type === 'single_choice' &&
          Array.isArray(subDef.codes)
        ) {
          const val =
            typeof item[subKey] === 'string'
              ? (item[subKey] as string).trim()
              : '';
          if (val) {
            const allowed = subDef.codes.map((c) => c.code);
            if (!allowed.includes(val)) {
              flags.push({ fieldId: fieldDef.id, rule: 'UNKNOWN_ITEM_CODE', message: `Item in '${fieldDef.id}' has unknown code '${val}' for subfield '${subKey}'.`, severity: 'ERROR' });
            }
            if (val === 'OTHER') {
              if ('other_text' in item) {
                const otherText = typeof item.other_text === 'string' ? item.other_text.trim() : '';
                if (!otherText) {
                  flags.push({ fieldId: fieldDef.id, rule: 'OTHER_REQUIRES_TEXT', message: `Item in '${fieldDef.id}' has code OTHER for subfield '${subKey}' but other_text is empty.`, severity: 'ERROR' });
                }
              } else {
                flags.push({ fieldId: fieldDef.id, rule: 'OTHER_REQUIRES_TEXT', message: `Item in '${fieldDef.id}' has subfield '${subKey}' = OTHER (needs review).`, severity: 'WARNING' });
              }
            }
          }
        }
      }
    }

    if (isEdgeDt && validUnitIds && typeof item.device_ref === 'string') {
      const dref = item.device_ref.trim();
      if (dref && dref !== 'NR' && !validUnitIds.has(dref)) {
        flags.push({ fieldId: fieldDef.id, rule: 'INVALID_DEVICE_REF', message: `Item references device_ref '${dref}' which does not exist in hardware_units.`, severity: 'WARNING' });
      }
    }

    if (isEdgeDt && fieldDef.id === 'runtime_measurements') {
      const mt = typeof item.metric_type === 'string' ? item.metric_type.trim().toUpperCase() : '';
      const dim = typeof item.dimension === 'string' ? item.dimension.trim().toUpperCase() : '';
      if (mt && mt !== 'OTHER' && mt !== 'NR') {
        const prefixMap: Record<string, string> = {
          LAT_: 'LATENCY', MEM_: 'MEMORY', EN_: 'ENERGY', TH_: 'THERMAL', NET_: 'NETWORK', CU_: 'COMPUTE_UTIL',
        };
        for (const [prefix, expectedDim] of Object.entries(prefixMap)) {
          if (mt.startsWith(prefix) && dim !== expectedDim) {
            flags.push({ fieldId: fieldDef.id, rule: 'METRIC_TYPE_DIMENSION_MISMATCH', message: `Item metric_type '${mt}' does not match dimension '${dim}' (expected '${expectedDim}').`, severity: 'WARNING' });
          }
        }
      }
      if (mt === 'CU_OPS') {
        const measuredOn = typeof item.measured_on === 'string' ? item.measured_on.trim().toUpperCase() : '';
        if (measuredOn !== 'SIMULATED') {
          flags.push({ fieldId: fieldDef.id, rule: 'CU_OPS_NOT_SIMULATED', message: `CU_OPS item must have measured_on = SIMULATED (got '${measuredOn}').`, severity: 'WARNING' });
        }
      }
    }

    if (isEdgeDt && fieldDef.id === 'models') {
      const func = typeof item.function === 'string' ? item.function.trim().toUpperCase() : '';
      const role = typeof item.role === 'string' ? item.role.trim().toUpperCase() : '';
      if (func === 'PERCEPTION' && role && role !== 'SUPPORTING') {
        flags.push({
          fieldId: fieldDef.id,
          rule: 'MODEL_FUNCTION_PERCEPTION_NOT_SUPPORTING',
          message: `Model with function PERCEPTION must have role SUPPORTING (got '${role}').`,
          severity: 'WARNING',
        });
      }
      if (role === 'SUPPORTING' && func && func !== 'PERCEPTION' && func !== 'OTHER') {
        flags.push({
          fieldId: fieldDef.id,
          rule: 'MODEL_ROLE_SUPPORTING_FUNCTION_INVALID',
          message: `Model with role SUPPORTING must have function PERCEPTION or OTHER (got '${func}').`,
          severity: 'WARNING',
        });
      }

      const acc = typeof item.accuracy_reporting === 'string' ? item.accuracy_reporting.trim().toUpperCase() : '';
      if (acc === 'NA' && role && role !== 'BASELINE') {
        flags.push({
          fieldId: fieldDef.id,
          rule: 'MODEL_ACCURACY_NA_NOT_BASELINE',
          message: `Model with accuracy_reporting = NA must have role BASELINE (got '${role}').`,
          severity: 'WARNING',
        });
      }

      if (item.accuracy_metric_verbatim !== undefined) {
        const metric = typeof item.accuracy_metric_verbatim === 'string' ? item.accuracy_metric_verbatim.trim() : '';
        if (!metric) {
          flags.push({
            fieldId: fieldDef.id,
            rule: 'MODEL_ACCURACY_METRIC_REQUIRED',
            message: `Model item has empty accuracy_metric_verbatim.`,
            severity: 'WARNING',
          });
        } else if ((acc === 'NR' || acc === 'NA') && metric !== 'NR') {
          flags.push({
            fieldId: fieldDef.id,
            rule: 'MODEL_ACCURACY_METRIC_MUST_BE_NR',
            message: `Model with accuracy_reporting '${acc}' must have accuracy_metric_verbatim = 'NR' (got '${metric}').`,
            severity: 'WARNING',
          });
        }
      }

      if ((acc === 'ON_TARGET' || acc === 'OFF_TARGET_ONLY') && (!item.evidence_ids || item.evidence_ids.length === 0)) {
        flags.push({
          fieldId: fieldDef.id,
          rule: 'EVIDENCE_REQUIRED',
          message: `Model item with accuracy_reporting '${acc}' requires at least one evidence citation.`,
          severity: 'WARNING',
        });
      }
    }
  }
}

function validateScalarField(
  fieldDef: CodebookFieldDef,
  field: Stage4FieldEntry,
  evidenceIdsSet: ReadonlySet<string>,
  unverifiedSet: ReadonlySet<string>,
  flags: CodingValidationFlag[]
): void {
  const rec = field as unknown as Record<string, unknown>;
  const status = typeof rec.status === 'string' ? rec.status : 'CODED';
  if (status === 'NR') return;
  const val = rec.value;
  if (fieldDef.type === 'boolean' && typeof val !== 'boolean') {
    flags.push({ fieldId: fieldDef.id, rule: 'SCALAR_TYPE_MISMATCH', message: `Field '${fieldDef.id}' expects a boolean value.`, severity: 'ERROR' });
  } else if (fieldDef.type === 'numeric' && (typeof val !== 'number' || !Number.isFinite(val))) {
    flags.push({ fieldId: fieldDef.id, rule: 'SCALAR_TYPE_MISMATCH', message: `Field '${fieldDef.id}' expects a finite numeric value.`, severity: 'ERROR' });
  } else if (fieldDef.type === 'free_text' && (typeof val !== 'string' || !val.trim())) {
    flags.push({ fieldId: fieldDef.id, rule: 'SCALAR_VALUE_REQUIRED', message: `Field '${fieldDef.id}' has status CODED but empty value.`, severity: 'WARNING' });
  }
  const eids = Array.isArray(rec.evidence_ids) ? (rec.evidence_ids as string[]) : [];
  for (const eid of eids) {
    if (!evidenceIdsSet.has(eid)) flags.push({ fieldId: fieldDef.id, rule: 'EVIDENCE_REF_MISSING', message: `Field '${fieldDef.id}' references missing evidence '${eid}'.`, severity: 'ERROR' });
    if (unverifiedSet.has(eid)) flags.push({ fieldId: fieldDef.id, rule: 'UNVERIFIED_QUOTE', message: `Field '${fieldDef.id}' references unverified quote '${eid}'.`, severity: 'WARNING' });
  }
}

export function validateFieldCodes(
  fieldDef: CodebookFieldDef,
  field: Stage4FieldEntry,
  evidenceIdsSet: ReadonlySet<string>,
  unverifiedSet: ReadonlySet<string>,
  flags: CodingValidationFlag[],
  validUnitIds?: ReadonlySet<string>,
  isEdgeDt = false
): void {
  if (fieldDef.type === 'boolean' || fieldDef.type === 'free_text' || fieldDef.type === 'numeric') {
    validateScalarField(fieldDef, field, evidenceIdsSet, unverifiedSet, flags);
    return;
  }
  if (fieldDef.type === 'measurement') {
    validateMeasurementField(
      fieldDef,
      field as Stage4FieldMeasurement,
      evidenceIdsSet,
      unverifiedSet,
      flags
    );
    return;
  }
  if (fieldDef.type === 'item_list') {
    if (isStage4FieldItemList(field)) {
      validateItemList(
        fieldDef,
        field,
        evidenceIdsSet,
        unverifiedSet,
        flags,
        validUnitIds,
        isEdgeDt
      );
    } else {
      flags.push({
        fieldId: fieldDef.id,
        rule: 'ITEM_LIST_STATUS',
        message: `Field '${fieldDef.id}' must be an item list with status 'CODED' or 'NR'.`,
        severity: 'ERROR',
      });
    }
    return;
  }
  validateChoiceField(
    fieldDef,
    field as Stage4FieldSingleChoice,
    evidenceIdsSet,
    unverifiedSet,
    flags
  );
}
