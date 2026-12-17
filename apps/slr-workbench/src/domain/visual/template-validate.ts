import type { CodebookDef, CodebookFieldDef } from '@/domain/coding/validate';
import type { CodebookDerivedVariable } from '@/domain/protocol/codebook-types';
import {
  KNOWN_DERIVED_VARS,
  STUDY_META_ALLOWLIST,
  type AnatomyTemplate,
} from './template-schema';

export interface TemplateValidationReport {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly usedFields: readonly string[];
  readonly indirectlyUsedFields: readonly string[];
  readonly unusedFields: readonly string[];
}

type CodebookWithDerived = CodebookDef & {
  readonly derived_variables?: readonly CodebookDerivedVariable[];
};

function getFieldCodes(field: CodebookFieldDef | undefined): Set<string> {
  return new Set((field?.codes ?? []).map((c) => c.code));
}

function getSubfieldCodes(field: CodebookFieldDef | undefined, subKey: string): Set<string> {
  const sub = field?.item_fields?.[subKey];
  return new Set((sub?.codes ?? []).map((c) => c.code));
}

function checkUnique(items: readonly string[], label: string, errors: string[]): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item)) {
      errors.push(`Duplicate ${label}: '${item}'.`);
    }
    seen.add(item);
  }
}

function checkFieldExists(
  fieldMap: ReadonlyMap<string, CodebookFieldDef>,
  fieldId: string,
  context: string,
  used: Set<string>,
  errors: string[]
): CodebookFieldDef | undefined {
  const f = fieldMap.get(fieldId);
  if (!f) {
    errors.push(`Unknown codebook field '${fieldId}' in ${context}.`);
    return undefined;
  }
  used.add(fieldId);
  return f;
}

function checkSubfieldExists(
  field: CodebookFieldDef | undefined,
  subKey: string,
  context: string,
  errors: string[]
): void {
  if (!field) return;
  if (!field.item_fields || !(subKey in field.item_fields)) {
    errors.push(`Unknown subfield '${field.id}.${subKey}' in ${context}.`);
  }
}

function checkCodesExist(
  validCodes: ReadonlySet<string>,
  codes: readonly string[],
  context: string,
  errors: string[]
): void {
  for (const code of codes) {
    if (!validCodes.has(code)) {
      errors.push(`Unknown enum value '${code}' in ${context}.`);
    }
  }
}

function validateAssetAndDevices(
  template: AnatomyTemplate,
  fieldMap: ReadonlyMap<string, CodebookFieldDef>,
  derivedSet: ReadonlySet<string>,
  used: Set<string>,
  errors: string[]
): void {
  const assetField = checkFieldExists(fieldMap, template.asset.source, 'asset.source', used, errors);
  checkCodesExist(getFieldCodes(assetField), Object.keys(template.asset.style_by), 'asset.style_by', errors);

  const domField = checkFieldExists(fieldMap, template.asset.shape_by_multi.source, 'asset.shape_by_multi.source', used, errors);
  const domCodes = getFieldCodes(domField);
  checkUnique(template.asset.shape_by_multi.priority, 'asset.shape_by_multi.priority', errors);
  checkCodesExist(domCodes, template.asset.shape_by_multi.priority, 'asset.shape_by_multi.priority', errors);
  checkCodesExist(domCodes, Object.keys(template.asset.shape_by_multi.map), 'asset.shape_by_multi.map', errors);

  const hwField = checkFieldExists(fieldMap, template.devices.source, 'devices.source', used, errors);
  checkSubfieldExists(hwField, template.devices.key, 'devices.key', errors);
  checkSubfieldExists(hwField, template.devices.label, 'devices.label', errors);
  checkSubfieldExists(hwField, template.devices.shape_by, 'devices.shape_by', errors);
  checkSubfieldExists(hwField, template.devices.role_field, 'devices.role_field', errors);
  if (template.devices.spec_field) checkSubfieldExists(hwField, template.devices.spec_field, 'devices.spec_field', errors);
  if (template.devices.cost_field) checkSubfieldExists(hwField, template.devices.cost_field, 'devices.cost_field', errors);

  const hwRoles = getSubfieldCodes(hwField, template.devices.role_field);
  const hwTiers = getSubfieldCodes(hwField, template.devices.shape_by);
  checkCodesExist(hwRoles, [template.devices.highlight.role], 'devices.highlight.role', errors);
  checkUnique(template.devices.dim_roles, 'devices.dim_roles', errors);
  checkCodesExist(hwRoles, template.devices.dim_roles, 'devices.dim_roles', errors);
  checkUnique(template.devices.outer_band_tiers, 'devices.outer_band_tiers', errors);
  checkCodesExist(hwTiers, template.devices.outer_band_tiers, 'devices.outer_band_tiers', errors);

  for (const att of template.asset.attachments) {
    for (const key of Object.keys(att.when)) {
      if (!derivedSet.has(key) && !fieldMap.has(key)) {
        errors.push(`Unknown attachment condition '${key}' in asset.attachments.`);
      }
    }
    if (att.dedupe_with_device_role) {
      checkCodesExist(hwRoles, [att.dedupe_with_device_role], 'asset.attachments.dedupe_with_device_role', errors);
    }
  }
}

function validateModelsLinksVitals(
  template: AnatomyTemplate,
  fieldMap: ReadonlyMap<string, CodebookFieldDef>,
  derivedSet: ReadonlySet<string>,
  used: Set<string>,
  errors: string[]
): void {
  const modField = checkFieldExists(fieldMap, template.models.source, 'models.source', used, errors);
  checkSubfieldExists(modField, template.models.attach_to, 'models.attach_to', errors);
  checkSubfieldExists(modField, template.models.glyph_by, 'models.glyph_by', errors);
  checkSubfieldExists(modField, template.models.label, 'models.label', errors);
  checkSubfieldExists(modField, template.models.sublabel, 'models.sublabel', errors);
  checkSubfieldExists(modField, template.models.role_field, 'models.role_field', errors);
  if (template.models.host_field) checkSubfieldExists(modField, template.models.host_field, 'models.host_field', errors);
  if (template.models.accuracy_field) checkSubfieldExists(modField, template.models.accuracy_field, 'models.accuracy_field', errors);
  if (template.models.accuracy_metric_field) checkSubfieldExists(modField, template.models.accuracy_metric_field, 'models.accuracy_metric_field', errors);
  if (template.models.asset_nature_field) checkSubfieldExists(modField, template.models.asset_nature_field, 'models.asset_nature_field', errors);
  const modRoles = getSubfieldCodes(modField, template.models.role_field);
  checkCodesExist(modRoles, template.models.omit_roles, 'models.omit_roles', errors);
  checkCodesExist(modRoles, template.models.dim_roles, 'models.dim_roles', errors);
  const updCodes = getSubfieldCodes(modField, 'model_update');
  checkCodesExist(updCodes, [template.models.marker_when.model_update], 'models.marker_when.model_update', errors);
  if (template.models.off_edge_update_code) {
    checkCodesExist(updCodes, [template.models.off_edge_update_code], 'models.off_edge_update_code', errors);
  }

  checkFieldExists(fieldMap, template.links.topology_field, 'links.topology_field', used, errors);
  const protoField = checkFieldExists(fieldMap, template.links.protocols_source, 'links.protocols_source', used, errors);
  if (template.links.protocol_layer_field) {
    checkSubfieldExists(protoField, template.links.protocol_layer_field, 'links.protocol_layer_field', errors);
  }
  const actField = checkFieldExists(fieldMap, template.links.actuation_field, 'links.actuation_field', used, errors);
  checkCodesExist(getFieldCodes(actField), Object.keys(template.links.actuation_styles), 'links.actuation_styles', errors);
  if (template.links.control_paradigm_field) {
    checkFieldExists(fieldMap, template.links.control_paradigm_field, 'links.control_paradigm_field', used, errors);
  }

  const rtField = checkFieldExists(fieldMap, template.vitals.source, 'vitals.source', used, errors);
  if (template.vitals.resource_budget_source) {
    checkFieldExists(fieldMap, template.vitals.resource_budget_source, 'vitals.resource_budget_source', used, errors);
  }
  checkSubfieldExists(rtField, template.vitals.group_by, 'vitals.group_by', errors);
  for (const sf of template.vitals.show_fields) {
    checkSubfieldExists(rtField, sf, 'vitals.show_fields', errors);
  }
  if (!derivedSet.has(template.vitals.host.fallback)) {
    errors.push(`Unknown derived fallback '${template.vitals.host.fallback}' in vitals.host.fallback.`);
  }
  checkUnique(template.vitals.dimensions, 'vitals.dimensions', errors);
  checkCodesExist(getSubfieldCodes(rtField, 'dimension'), template.vitals.dimensions, 'vitals.dimensions', errors);
  checkCodesExist(getSubfieldCodes(rtField, 'metric_type'), template.vitals.pulse_from.metric_types, 'vitals.pulse_from.metric_types', errors);
  if (template.vitals.pulse_from.clamp_ms[0] >= template.vitals.pulse_from.clamp_ms[1]) {
    errors.push('vitals.pulse_from.clamp_ms min must be strictly less than max.');
  }
}

export function validateTemplateAgainstCodebook(
  template: AnatomyTemplate,
  codebook: CodebookWithDerived
): TemplateValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const used = new Set<string>();
  const indirect = new Set<string>();

  if (codebook.codebook_id && template.codebook.name !== codebook.codebook_id) {
    errors.push(`Template codebook.name '${template.codebook.name}' does not match codebook_id '${codebook.codebook_id}'.`);
  }
  if (codebook.version && template.codebook.version !== codebook.version) {
    errors.push(`Template codebook.version '${template.codebook.version}' does not match codebook version '${codebook.version}'.`);
  }

  const fieldMap = new Map(codebook.fields.map((f) => [f.id, f]));
  const derivedSet = new Set<string>(KNOWN_DERIVED_VARS);
  for (const dv of codebook.derived_variables ?? []) {
    derivedSet.add(dv.id);
  }
  const studyMetaSet = new Set<string>(STUDY_META_ALLOWLIST);

  validateAssetAndDevices(template, fieldMap, derivedSet, used, errors);
  validateModelsLinksVitals(template, fieldMap, derivedSet, used, errors);
  if (template.context) {
    for (const [k, fid] of Object.entries(template.context)) {
      if (fid) checkFieldExists(fieldMap, fid, `context.${k}`, used, errors);
    }
  }

  checkUnique(template.badges.map((b) => b.field), 'badges.field', errors);
  for (const badge of template.badges) {
    if (fieldMap.has(badge.field)) {
      const f = fieldMap.get(badge.field)!;
      used.add(badge.field);
      if (badge.ghost_when && f.codes && !getFieldCodes(f).has(badge.ghost_when)) {
        errors.push(`Unknown enum value '${badge.ghost_when}' in badges['${badge.field}'].ghost_when.`);
      }
    } else if (derivedSet.has(badge.field)) {
      if (badge.field === 'footprint_status' && fieldMap.has('physical_footprint')) {
        indirect.add('physical_footprint');
      }
    } else if (!studyMetaSet.has(badge.field)) {
      errors.push(`Unknown badge field '${badge.field}' (not in codebook fields, derived variables, or study metadata allowlist).`);
    }
  }

  checkUnique(template.ideal_body.parts, 'ideal_body.parts', errors);
  if (template.asset.attachments.some((a) => 'hil_flag' in a.when) && fieldMap.has('physical_twin_type')) {
    used.add('physical_twin_type');
  }

  const unusedFields = codebook.fields
    .map((f) => f.id)
    .filter((id) => !used.has(id) && !indirect.has(id))
    .sort();
  if (unusedFields.length > 0) {
    warnings.push(`Codebook fields not mapped by template: ${unusedFields.join(', ')}.`);
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    usedFields: Array.from(used).sort(),
    indirectlyUsedFields: Array.from(indirect).sort(),
    unusedFields,
  };
}

export function findDuplicateTemplateKeys(
  entries: ReadonlyArray<{ readonly fileName: string; readonly templateId: string; readonly templateVersion: string }>
): ReadonlySet<string> {
  const counts = new Map<string, number>();
  for (const e of entries) {
    const key = `${e.templateId}@${e.templateVersion}`;
    counts.set(key, (counts.get(key) ?? 0) + 1); // invariant-ok: counter accumulator
  }
  const dupKeys = new Set<string>();
  for (const [k, c] of counts) {
    if (c > 1) dupKeys.add(k);
  }
  return dupKeys;
}
