import { findIncompleteSubfields } from './evaluate';
import {
  isStage4FieldItemList,
  type Stage4Payload,
} from './types';
import type { CodebookDef } from './validate';

export interface HumanMigrationUnmappedIssue {
  readonly fieldId: string;
  readonly itemIndex?: number;
  readonly subfield?: string;
  readonly reason:
    | 'UNKNOWN_OR_REMOVED_CODE'
    | 'LEGACY_PHYSICAL_FOOTPRINT_BUDGET_SHAPE'
    | 'MISSING_REQUIRED_SUBFIELD'
    | 'DANGLING_DEVICE_REF'
    | 'MISSING_FIELD'
    | 'MISSING_EVIDENCE';
  readonly currentValue?: string;
  readonly message: string;
}

export const LEGACY_MIGRATION_ISSUE_REASONS: ReadonlySet<HumanMigrationUnmappedIssue['reason']> = new Set([
  'UNKNOWN_OR_REMOVED_CODE',
  'LEGACY_PHYSICAL_FOOTPRINT_BUDGET_SHAPE',
]);

export function collectUnmappedIssues(
  migratedPayload: Stage4Payload,
  codebook: CodebookDef,
  allowedFieldIds?: ReadonlySet<string>
): HumanMigrationUnmappedIssue[] {
  const effectiveCodebook: CodebookDef = allowedFieldIds
    ? { ...codebook, fields: (codebook.fields ?? []).filter((f) => allowedFieldIds.has(f.id)) }
    : codebook;
  const issues: HumanMigrationUnmappedIssue[] = [];
  const fields = migratedPayload.fields ?? {};
  const hwEntry = fields.hardware_units;
  const validUnitIds = new Set<string>();
  if (hwEntry && isStage4FieldItemList(hwEntry)) {
    for (const it of hwEntry.items) {
      if (typeof it.unit_id === 'string' && it.unit_id.trim()) validUnitIds.add(it.unit_id.trim());
    }
  }

  for (const fieldDef of effectiveCodebook.fields ?? []) {
    const entry = fields[fieldDef.id];
    if (!entry) {
      if (!fieldDef.optional) {
        issues.push({
          fieldId: fieldDef.id,
          reason: 'MISSING_FIELD',
          message: `Required codebook field "${fieldDef.id}" is missing from saved human coding.`,
        });
      }
      continue;
    }

    if (fieldDef.type === 'single_choice' || fieldDef.type === 'multi_choice') {
      const allowed = new Set((fieldDef.codes ?? []).map((c) => c.code));
      const codes = 'codes' in entry && Array.isArray(entry.codes) ? entry.codes : [];
      for (const c of codes) {
        if (!allowed.has(c)) {
          issues.push({
            fieldId: fieldDef.id,
            subfield: 'codes',
            reason: 'UNKNOWN_OR_REMOVED_CODE',
            currentValue: c,
            message: `Code "${c}" in "${fieldDef.id}" is not in codebook ${effectiveCodebook.version ?? ''}.`,
          });
        }
      }
      const needsEv = codes.length > 0 && !codes.every((c) => c === 'NR' || c === 'NA');
      const eids = 'evidence_ids' in entry && Array.isArray(entry.evidence_ids) ? entry.evidence_ids : [];
      if (needsEv && eids.length === 0) {
        issues.push({
          fieldId: fieldDef.id,
          subfield: 'evidence_ids',
          reason: 'MISSING_EVIDENCE',
          message: `Field "${fieldDef.id}" has no linked evidence quote.`,
        });
      }
    } else if (fieldDef.type === 'item_list' && isStage4FieldItemList(entry) && entry.status === 'CODED') {
      entry.items.forEach((item, idx) => {
        if (fieldDef.id === 'physical_footprint' && ('resource' in item || 'limit_value' in item)) {
          issues.push({
            fieldId: fieldDef.id,
            itemIndex: idx,
            reason: 'LEGACY_PHYSICAL_FOOTPRINT_BUDGET_SHAPE',
            currentValue: JSON.stringify({ resource: item.resource, limit_value: item.limit_value, unit: item.unit }),
            message: `physical_footprint row ${idx + 1} holds legacy budget-shaped data (${String(item.resource ?? '')} ${String(item.limit_value ?? '')} ${String(item.unit ?? '')}).`,
          });
        }
        for (const [subKey, subDef] of Object.entries(fieldDef.item_fields ?? {})) {
          if (subDef.type !== 'single_choice' || !subDef.codes) continue;
          const val = typeof item[subKey] === 'string' ? (item[subKey] as string).trim() : '';
          if (val && !subDef.codes.some((c) => c.code === val)) {
            issues.push({
              fieldId: fieldDef.id,
              itemIndex: idx,
              subfield: subKey,
              reason: 'UNKNOWN_OR_REMOVED_CODE',
              currentValue: val,
              message: `${fieldDef.id} row ${idx + 1} subfield "${subKey}" has code "${val}" not in codebook ${effectiveCodebook.version ?? ''}.`,
            });
          }
        }
        if (typeof item.device_ref === 'string') {
          const dref = item.device_ref.trim();
          if (dref && dref !== 'NR' && !validUnitIds.has(dref)) {
            issues.push({
              fieldId: fieldDef.id,
              itemIndex: idx,
              subfield: 'device_ref',
              reason: 'DANGLING_DEVICE_REF',
              currentValue: dref,
              message: `${fieldDef.id} row ${idx + 1} references unknown hardware unit "${dref}".`,
            });
          }
        }
        if ((item.evidence_ids ?? []).length === 0) {
          issues.push({
            fieldId: fieldDef.id,
            itemIndex: idx,
            subfield: 'evidence_ids',
            reason: 'MISSING_EVIDENCE',
            message: `${fieldDef.id} row ${idx + 1} has no linked evidence quote.`,
          });
        }
      });
    }
  }

  for (const sub of findIncompleteSubfields(migratedPayload, effectiveCodebook)) {
    if (!issues.some((i) => i.fieldId === sub.fieldId && i.itemIndex === sub.itemIndex && i.subfield === sub.subfield)) {
      issues.push({
        fieldId: sub.fieldId,
        itemIndex: sub.itemIndex,
        subfield: sub.subfield,
        reason: 'MISSING_REQUIRED_SUBFIELD',
        message: sub.message,
      });
    }
  }

  return issues;
}
