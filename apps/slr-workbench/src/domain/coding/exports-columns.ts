import {
  isStage4FieldMeasurement,
  type CodingDerivedVariables,
  type Stage4EvidenceItem,
  type Stage4FieldEntry,
} from './types';
import { V2_METRIC_TYPES } from './derive';
import type { CodebookDef } from './validate';

export const CODING_LONG_BASE_HEADERS: readonly string[] = [
  'paper_id',
  'bibtex_key',
  'field_id',
  'item_index',
  'subfield',
  'code',
  'label',
  'other_text',
  'value',
  'unit',
  'evidence_ids',
  'quotes',
  'locations',
  'quote_verified',
  'coder_type',
  'codebook_version',
  'companion_record_ids',
  'companion_dois',
  'function',
  'model_update',
  'edge_functions',
  'edge_model_families',
  'updated_on_edge',
  'accuracy_reporting',
  'accuracy_metric_verbatim',
];

export const CODING_LONG_EXTRA_SUBFIELD_COLS: readonly string[] = [
  'dimension',
  'metric_type',
  'metric_verbatim',
  'statistic',
  'scope',
  'measured_on',
  'phase',
  'device_ref',
  'configuration',
  'deployed',
  'location',
  'rmn_item',
  'rmn_item_reason',
  'unit_id',
  'model_verbatim',
  'spec_verbatim',
  'cost_verbatim',
  'tier',
  'role',
  'name_verbatim',
  'family',
  'host',
  'asset_nature',
  'layer',
  'resource',
  'limit_value',
  'kind',
  'single_run',
];

export function resolveCodingLongExtraColumns(codebook: CodebookDef): readonly string[] {
  const known = new Set<string>([
    ...CODING_LONG_BASE_HEADERS,
    ...CODING_LONG_EXTRA_SUBFIELD_COLS,
  ]);
  const extra = [...CODING_LONG_EXTRA_SUBFIELD_COLS];
  const dynamicKeys: string[] = [];
  for (const field of codebook.fields ?? []) {
    if ((field.type === 'item_list' || field.type === 'measurement') && field.item_fields) {
      for (const subKey of Object.keys(field.item_fields)) {
        if (!known.has(subKey)) {
          known.add(subKey);
          dynamicKeys.push(subKey);
        }
      }
    }
  }
  dynamicKeys.sort();
  return [...extra, ...dynamicKeys];
}

export function formatItemSubfieldCsv(val: unknown): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (Array.isArray(val)) return escapeCsv(val.map((v) => String(v)).join('; '));
  return escapeCsv(String(val));
}

const MEASUREMENT_WRAPPER_KEYS: ReadonlySet<string> = new Set([
  'status',
  'confidence',
  'needs_review',
  'note',
]);

export function extractSchemaItemAndMeasurementSubfields(
  schema: Record<string, unknown>
): Readonly<Record<string, readonly string[]>> {
  const propsRoot = schema.properties as Record<string, unknown> | undefined;
  const fieldsNode = propsRoot?.fields as Record<string, unknown> | undefined;
  const fieldsProps = fieldsNode?.properties as Record<string, Record<string, unknown>> | undefined;
  if (!fieldsProps) return {};

  const out: Record<string, readonly string[]> = {};
  for (const [fieldId, fieldSchema] of Object.entries(fieldsProps)) {
    const fProps = fieldSchema?.properties as Record<string, Record<string, unknown>> | undefined;
    if (!fProps) continue;
    const itemsNode = fProps.items as Record<string, unknown> | undefined;
    const itemsInner = itemsNode?.items as Record<string, unknown> | undefined;
    const itemProps = itemsInner?.properties as Record<string, unknown> | undefined;
    if (itemProps) {
      out[fieldId] = Object.keys(itemProps);
      continue;
    }
    if (fProps.status && !fProps.codes) {
      out[fieldId] = Object.keys(fProps).filter((k) => !MEASUREMENT_WRAPPER_KEYS.has(k));
    }
  }
  return out;
}

export function resolveMeasurementFields(codebook: CodebookDef): readonly string[] {
  return (codebook.fields ?? [])
    .filter((f) => f.type === 'measurement')
    .map((f) => f.id);
}

export function getWideMeasurementCols(fieldIds: readonly string[]): readonly string[] {
  return fieldIds.flatMap((fid) => [
    `${fid}_status`,
    `${fid}_value`,
    `${fid}_unit`,
    `${fid}_single_run`,
    `${fid}_location`,
    `${fid}_verbatim`,
  ]);
}

export function stringifyScalarValue(val: unknown): string {
  return val === undefined || val === null ? '' : String(val);
}

export function formatWideMeasurementVals(
  entry: Stage4FieldEntry | undefined,
  evidenceList: readonly Stage4EvidenceItem[]
): readonly string[] {
  if (!entry || !isStage4FieldMeasurement(entry)) {
    return ['', '', '', '', '', ''];
  }
  const val = stringifyScalarValue(entry.value);
  const unit = entry.unit ?? '';
  const status = entry.status ?? (val.trim() ? 'CODED' : 'NR');
  const singleRun = typeof entry.single_run === 'boolean' ? (entry.single_run ? '1' : '0') : '';
  const loc = entry.location ?? '';

  const eids = entry.evidence_ids ?? [];
  const joinedQuotes = evidenceList
    .filter((e) => eids.includes(e.id))
    .map((e) => e.quote)
    .join(' || ');
  const noteText = String((entry as Record<string, unknown>).note ?? '').trim();
  const evidenceText = typeof entry.evidence_text === 'string' ? entry.evidence_text.trim() : '';
  const fallbackValUnit = status === 'CODED' ? [val.trim(), unit.trim()].filter(Boolean).join(' ') : '';
  const verbatim = evidenceText || joinedQuotes || noteText || fallbackValUnit;

  return [
    escapeCsv(status),
    escapeCsv(val),
    escapeCsv(unit),
    escapeCsv(singleRun),
    escapeCsv(loc),
    escapeCsv(verbatim),
  ];
}

export function escapeCsv(val: string): string {
  if (
    val.includes(',') ||
    val.includes('"') ||
    val.includes('\n') ||
    val.includes('\r')
  ) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function getWideCsvDerivedCols(isV2: boolean): readonly string[] {
  const v2MetricStatusCols = V2_METRIC_TYPES.map((mt) => `status_${mt}`);
  return isV2
    ? [
        'status_LATENCY',
        'status_MEMORY',
        'status_ENERGY',
        'status_THERMAL',
        'status_NETWORK',
        'status_COMPUTE_UTIL',
        ...v2MetricStatusCols,
        'lowest_edge_twin_tier',
        'off_edge_twin_host',
        'footprint_status',
        'agri_label',
        'core_triad_R',
        'hil_flag',
        'partial_emulation_flag',
        'TARGET_NOT_EDGE_TWIN_HOST',
        'NO_R_DESPITE_EC6',
      ]
    : [
        'status_LATENCY',
        'status_MEMORY',
        'status_ENERGY',
        'status_THERMAL',
        'status_NETWORK',
        'status_COMPUTE_UTIL',
        'status_SIZE_MASS',
        'lowest_twin_tier',
        'agri_label',
        'full_footprint',
        'hil_flag',
      ];
}

export function getWideCsvDerivedVals(
  d: CodingDerivedVariables,
  isV2: boolean
): readonly string[] {
  const v2MetricStatusCols = V2_METRIC_TYPES.map((mt) => `status_${mt}`);
  return isV2
    ? [
        escapeCsv(d.status_LATENCY),
        escapeCsv(d.status_MEMORY),
        escapeCsv(d.status_ENERGY),
        escapeCsv(d.status_THERMAL),
        escapeCsv(d.status_NETWORK),
        escapeCsv(d.status_COMPUTE_UTIL),
        ...v2MetricStatusCols.map((col) => escapeCsv(String(d[col] ?? 'N'))),
        escapeCsv(String(d.lowest_edge_twin_tier ?? 'NR')),
        d.off_edge_twin_host ? '1' : '0',
        escapeCsv(String(d.footprint_status ?? 'NR')),
        escapeCsv(d.agri_label || '—'),
        d.core_triad_R ? '1' : '0',
        d.hil_flag ? '1' : '0',
        d.partial_emulation_flag ? '1' : '0',
        d.TARGET_NOT_EDGE_TWIN_HOST ? '1' : '0',
        d.NO_R_DESPITE_EC6 ? '1' : '0',
      ]
    : [
        escapeCsv(d.status_LATENCY),
        escapeCsv(d.status_MEMORY),
        escapeCsv(d.status_ENERGY),
        escapeCsv(d.status_THERMAL),
        escapeCsv(d.status_NETWORK),
        escapeCsv(d.status_COMPUTE_UTIL),
        escapeCsv(d.status_SIZE_MASS),
        escapeCsv(d.lowest_twin_tier),
        escapeCsv(d.agri_label || '—'),
        d.full_footprint ? '1' : '0',
        d.hil_flag ? '1' : '0',
      ];
}
