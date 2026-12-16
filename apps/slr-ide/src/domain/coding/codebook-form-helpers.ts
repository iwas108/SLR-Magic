import { RUNTIME_DIMENSIONS, RUNTIME_DIMENSIONS_V2, parseCodebookMajorVersion } from './derive';
import type { Stage4ItemListItem } from './types';
import type {
  CodebookCodeDef,
  CodebookDef,
  CodebookFieldDef,
  CodebookItemFieldDef,
} from './validate';

export interface ItemFieldEntry {
  readonly key: string;
  readonly def: CodebookItemFieldDef;
}

export interface HardwareUnitRefOption {
  readonly unitId: string;
  readonly label: string;
}

const SUBFIELD_LABELS: Readonly<Record<string, string>> = {
  unit_id: 'Unit ID',
  model_verbatim: 'Model (verbatim)',
  spec_verbatim: 'Spec (verbatim)',
  cost_verbatim: 'Cost (verbatim)',
  tier: 'Tier',
  role: 'Role',
  dimension: 'Dimension',
  metric_type: 'Metric Type',
  metric_verbatim: 'Metric (verbatim)',
  value: 'Value',
  unit: 'Unit',
  statistic: 'Statistic',
  scope: 'Scope',
  measured_on: 'Measured On',
  phase: 'Phase',
  device_ref: 'Device Ref',
  configuration: 'Configuration',
  deployed: 'Deployed',
  location: 'Location',
  resource: 'Resource',
  limit_value: 'Limit Value',
  kind: 'Kind',
  name_verbatim: 'Name (verbatim)',
  family: 'Family',
  function: 'Function',
  host: 'Host',
  model_update: 'Model Update',
  accuracy_reporting: 'Accuracy Reporting',
  accuracy_metric_verbatim: 'Accuracy Metric (verbatim)',
  asset_nature: 'Asset Nature',
  layer: 'Layer',
  single_run: 'Single Run',
  evidence_ids: 'Evidence',
};

const DIMENSION_METRIC_PREFIX: Readonly<Record<string, string>> = {
  LATENCY: 'LAT_',
  MEMORY: 'MEM_',
  ENERGY: 'EN_',
  THERMAL: 'TH_',
  NETWORK: 'NET_',
  COMPUTE_UTIL: 'CU_',
};

export function formatItemFieldLabel(subKey: string): string {
  if (SUBFIELD_LABELS[subKey]) return SUBFIELD_LABELS[subKey]!;
  return subKey
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function getItemFieldEntries(fieldDef: CodebookFieldDef): readonly ItemFieldEntry[] {
  const itemFields = fieldDef.item_fields ?? {};
  return Object.entries(itemFields).map(([key, def]) => ({ key, def }));
}

export function nextHardwareUnitId(existingItems: readonly Stage4ItemListItem[]): string {
  let maxNum = 0;
  for (const item of existingItems) {
    const uid = typeof item.unit_id === 'string' ? item.unit_id.trim() : '';
    const match = /^H(\d+)$/i.exec(uid);
    if (match && match[1]) {
      const n = Number.parseInt(match[1], 10);
      if (!Number.isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `H${maxNum + 1}`;
}

export function buildDefaultItemFromCodebook(
  fieldDef: CodebookFieldDef,
  existingItems: readonly Stage4ItemListItem[] = []
): Stage4ItemListItem {
  const entries = getItemFieldEntries(fieldDef);
  const row: Record<string, unknown> = {};
  for (const { key, def } of entries) {
    if (def.type === 'evidence_ref') {
      row[key] = [];
    } else if (def.type === 'boolean') {
      row[key] = undefined;
    } else if (fieldDef.id === 'hardware_units' && key === 'unit_id') {
      row[key] = nextHardwareUnitId(existingItems);
    } else {
      row[key] = '';
    }
  }
  if (!('evidence_ids' in row)) {
    row.evidence_ids = [];
  }
  return row as Stage4ItemListItem;
}

export function getHardwareUnitRefOptions(
  hardwareItems: readonly Stage4ItemListItem[]
): readonly HardwareUnitRefOption[] {
  const seen = new Set<string>();
  const out: HardwareUnitRefOption[] = [];
  for (const item of hardwareItems) {
    const uid = typeof item.unit_id === 'string' ? item.unit_id.trim() : '';
    if (!uid || seen.has(uid)) continue;
    seen.add(uid);
    const model = typeof item.model_verbatim === 'string' ? item.model_verbatim.trim() : '';
    const tier = typeof item.tier === 'string' ? item.tier.trim() : '';
    const descParts = [model, tier].filter(Boolean);
    const label = descParts.length > 0 ? `${uid} — ${descParts.join(' · ')}` : uid;
    out.push({ unitId: uid, label });
  }
  return out;
}

export function getRuntimeDimensionCodes(codebook: CodebookDef): readonly string[] {
  const rtField = codebook.fields?.find((f) => f.id === 'runtime_measurements');
  const dimCodes = rtField?.item_fields?.dimension?.codes;
  if (dimCodes && dimCodes.length > 0) {
    return dimCodes.map((c) => c.code);
  }
  try {
    return parseCodebookMajorVersion(codebook.version) === 2
      ? RUNTIME_DIMENSIONS_V2
      : RUNTIME_DIMENSIONS;
  } catch {
    return RUNTIME_DIMENSIONS_V2;
  }
}

export function partitionMetricTypeCodes(
  codes: readonly CodebookCodeDef[],
  dimension?: string
): {
  readonly matching: readonly CodebookCodeDef[];
  readonly other: readonly CodebookCodeDef[];
} {
  const prefix = dimension ? DIMENSION_METRIC_PREFIX[dimension.trim().toUpperCase()] : undefined;
  if (!prefix) {
    return { matching: codes, other: [] };
  }
  const matching: CodebookCodeDef[] = [];
  const other: CodebookCodeDef[] = [];
  for (const c of codes) {
    if (c.code.startsWith(prefix) || c.code === 'OTHER') {
      matching.push(c);
    } else {
      other.push(c);
    }
  }
  return { matching, other };
}

export function resolveCodebookLabel(
  codebook: CodebookDef,
  fieldId: string,
  code: string,
  subKey?: string
): string {
  const field = codebook.fields?.find((f) => f.id === fieldId);
  if (!field) return code;
  const codeList = subKey ? field.item_fields?.[subKey]?.codes : field.codes;
  const match = codeList?.find((c) => c.code === code);
  return match?.label ?? code;
}
