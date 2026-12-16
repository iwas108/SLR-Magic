import {
  collectUnmappedIssues,
  LEGACY_MIGRATION_ISSUE_REASONS,
  type HumanMigrationUnmappedIssue,
} from './human-coding-migration-issues';
import { nextEvidenceId } from './evidence-helpers';
import {
  isStage4FieldItemList,
  type CodingRecordStatus,
  type Stage4EvidenceItem,
  type Stage4FieldEntry,
  type Stage4FieldItemList,
  type Stage4ItemListItem,
  type Stage4Payload,
} from './types';
import type { CodebookDef, CodebookFieldDef } from './validate';

export type { HumanMigrationUnmappedIssue };

export interface HumanMigrationExactMapping {
  readonly fieldId: string;
  readonly itemIndex?: number;
  readonly kind:
    | 'METRIC_CODE_TO_METRIC_TYPE'
    | 'METRIC_TEXT_TO_METRIC_VERBATIM'
    | 'NR_SENTINEL_TO_STATUS_NR'
    | 'EVIDENCE_TEXT_TO_EVIDENCE_IDS'
    | 'MODEL_VERBATIM_TO_NAME_VERBATIM'
    | 'CASE_CANONICALIZE_CODE'
    | 'STRIP_INTERNAL_IS_AI';
  readonly description: string;
  readonly fromValue: string;
  readonly toValue: string;
}

export interface HumanMigrationAnalysis {
  readonly exactMappings: readonly HumanMigrationExactMapping[];
  readonly unmappedItems: readonly HumanMigrationUnmappedIssue[];
}

export interface HumanMigrationPaperReport {
  readonly recordId: string;
  readonly shortId: string;
  readonly title: string;
  readonly codingRecordId: string;
  readonly codebookVersion: string;
  readonly exactMappings: readonly HumanMigrationExactMapping[];
  readonly unmappedItems: readonly HumanMigrationUnmappedIssue[];
  readonly needsAction: boolean;
}

export interface HumanMigrationPreviewResult {
  readonly activeProtocolVersionId: string | null;
  readonly activeProtocolSemver: string | null;
  readonly codebookVersion: string | null;
  readonly totalHumanRecords: number;
  readonly papersNeedingAction: number;
  readonly papers: readonly HumanMigrationPaperReport[];
}

export interface HumanMigrationApplyResult {
  readonly updatedCount: number;
  readonly appliedByRecord: ReadonlyArray<{
    readonly recordId: string;
    readonly codingRecordId: string;
    readonly appliedMappings: readonly HumanMigrationExactMapping[];
    readonly remainingUnmappedCount: number;
    readonly status: CodingRecordStatus;
  }>;
  readonly preview: HumanMigrationPreviewResult;
}

function getAllowedCodeMap(codes?: ReadonlyArray<{ readonly code: string }>): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of codes ?? []) {
    map.set(c.code.trim().toUpperCase(), c.code);
  }
  return map;
}

function isNrSentinelItem(item: Stage4ItemListItem): boolean {
  return item.model_verbatim === 'NR' && item.dimension === 'NR';
}

function migrateItemListEntry(
  fieldDef: CodebookFieldDef,
  entry: Stage4FieldItemList,
  evidence: Stage4EvidenceItem[],
  mappings: HumanMigrationExactMapping[]
): Stage4FieldItemList {
  if (entry.status === 'NR') return entry;
  if (entry.items.length === 1 && isNrSentinelItem(entry.items[0]!)) {
    mappings.push({
      fieldId: fieldDef.id,
      itemIndex: 0,
      kind: 'NR_SENTINEL_TO_STATUS_NR',
      description: `Convert legacy NR sentinel item in ${fieldDef.id} to status='NR' with empty items`,
      fromValue: '{ model_verbatim: "NR", dimension: "NR" }',
      toValue: '{ status: "NR", items: [] }',
    });
    return { ...entry, status: 'NR', items: [] };
  }

  const itemFields = fieldDef.item_fields ?? {};
  const metricTypeMap = getAllowedCodeMap(itemFields.metric_type?.codes);

  const nextItems = entry.items.map((rawItem, idx) => {
    const item: Record<string, unknown> = { ...rawItem };
    if ('is_ai' in item) {
      delete item.is_ai;
      mappings.push({
        fieldId: fieldDef.id,
        itemIndex: idx,
        kind: 'STRIP_INTERNAL_IS_AI',
        description: `Remove internal UI flag is_ai on ${fieldDef.id} row ${idx + 1}`,
        fromValue: 'is_ai',
        toValue: '(removed)',
      });
    }

    if (fieldDef.id === 'runtime_measurements' && typeof item.metric === 'string') {
      const rawMetric = item.metric.trim();
      const upperMetric = rawMetric.toUpperCase();
      if (rawMetric && metricTypeMap.has(upperMetric) && !String(item.metric_type ?? '').trim()) {
        const canonical = metricTypeMap.get(upperMetric)!;
        item.metric_type = canonical;
        delete item.metric;
        mappings.push({
          fieldId: fieldDef.id,
          itemIndex: idx,
          kind: 'METRIC_CODE_TO_METRIC_TYPE',
          description: `Map exact code "${rawMetric}" in metric → metric_type "${canonical}"`,
          fromValue: `metric: "${rawMetric}"`,
          toValue: `metric_type: "${canonical}"`,
        });
      } else if (rawMetric && !String(item.metric_verbatim ?? '').trim()) {
        item.metric_verbatim = rawMetric;
        delete item.metric;
        mappings.push({
          fieldId: fieldDef.id,
          itemIndex: idx,
          kind: 'METRIC_TEXT_TO_METRIC_VERBATIM',
          description: `Move free-text metric "${rawMetric}" → metric_verbatim (metric_type remains unmapped)`,
          fromValue: `metric: "${rawMetric}"`,
          toValue: `metric_verbatim: "${rawMetric}"`,
        });
      }
    }

    if (
      (fieldDef.id === 'models' || fieldDef.id === 'protocols') &&
      typeof item.model_verbatim === 'string' &&
      item.model_verbatim.trim() &&
      !String(item.name_verbatim ?? '').trim()
    ) {
      const val = item.model_verbatim.trim();
      item.name_verbatim = val;
      delete item.model_verbatim;
      mappings.push({
        fieldId: fieldDef.id,
        itemIndex: idx,
        kind: 'MODEL_VERBATIM_TO_NAME_VERBATIM',
        description: `Move legacy model_verbatim "${val}" → name_verbatim`,
        fromValue: `model_verbatim: "${val}"`,
        toValue: `name_verbatim: "${val}"`,
      });
    }

    for (const [subKey, subDef] of Object.entries(itemFields)) {
      if (subDef.type !== 'single_choice' || !subDef.codes) continue;
      const rawVal = typeof item[subKey] === 'string' ? (item[subKey] as string).trim() : '';
      if (!rawVal) continue;
      const codeMap = getAllowedCodeMap(subDef.codes);
      const canonical = codeMap.get(rawVal.toUpperCase());
      if (canonical && canonical !== item[subKey]) {
        const prev = String(item[subKey]);
        item[subKey] = canonical;
        mappings.push({
          fieldId: fieldDef.id,
          itemIndex: idx,
          kind: 'CASE_CANONICALIZE_CODE',
          description: `Normalize ${fieldDef.id}.${subKey} "${prev}" → "${canonical}"`,
          fromValue: prev,
          toValue: canonical,
        });
      }
    }

    const evText = typeof item.evidence_text === 'string' ? item.evidence_text.trim() : '';
    const eids = Array.isArray(item.evidence_ids) ? (item.evidence_ids as string[]) : [];
    if (evText && eids.length === 0) {
      const eid = nextEvidenceId(evidence);
      const loc = typeof item.location === 'string' ? item.location.trim() : '';
      evidence.push({ id: eid, quote: evText, location: loc });
      item.evidence_ids = [eid];
      delete item.evidence_text;
      mappings.push({
        fieldId: fieldDef.id,
        itemIndex: idx,
        kind: 'EVIDENCE_TEXT_TO_EVIDENCE_IDS',
        description: `Move legacy evidence_text on ${fieldDef.id} row ${idx + 1} → evidence ${eid}`,
        fromValue: evText,
        toValue: eid,
      });
    }

    return item as Stage4ItemListItem;
  });

  return { ...entry, items: nextItems };
}

export interface HumanMigrationScopeOptions {
  readonly allowedFieldIds?: ReadonlySet<string>;
}

function normalizeSemver(v?: string | null): string {
  return (v ?? '').trim().replace(/^v/i, '');
}

export function shouldIgnoreNativeFormatMigration(params: {
  readonly sourceCodebookVersion?: string | null;
  readonly targetCodebookVersion?: string | null;
  readonly exactMappings: readonly HumanMigrationExactMapping[];
  readonly unmappedItems: readonly HumanMigrationUnmappedIssue[];
}): boolean {
  if (params.exactMappings.length > 0) return false;
  if (params.unmappedItems.some((u) => LEGACY_MIGRATION_ISSUE_REASONS.has(u.reason))) {
    return false;
  }
  const source = normalizeSemver(params.sourceCodebookVersion);
  const target = normalizeSemver(params.targetCodebookVersion);
  return Boolean(source && target && source === target);
}

export function applyExactHumanCodingMappings(
  payload: Stage4Payload,
  codebook: CodebookDef,
  options?: HumanMigrationScopeOptions
): {
  readonly migratedPayload: Stage4Payload;
  readonly appliedMappings: readonly HumanMigrationExactMapping[];
  readonly remainingUnmapped: readonly HumanMigrationUnmappedIssue[];
} {
  const effectiveCodebook: CodebookDef = options?.allowedFieldIds
    ? { ...codebook, fields: (codebook.fields ?? []).filter((f) => options.allowedFieldIds!.has(f.id)) }
    : codebook;
  const evidence: Stage4EvidenceItem[] = (payload.evidence ?? []).map((e) => ({ ...e }));
  const nextFields: Record<string, Stage4FieldEntry> = { ...(payload.fields ?? {}) };
  const mappings: HumanMigrationExactMapping[] = [];

  for (const fieldDef of effectiveCodebook.fields ?? []) {
    const entry = nextFields[fieldDef.id];
    if (!entry) continue;
    if (fieldDef.type === 'item_list' && isStage4FieldItemList(entry)) {
      nextFields[fieldDef.id] = migrateItemListEntry(fieldDef, entry, evidence, mappings);
    } else if ((fieldDef.type === 'single_choice' || fieldDef.type === 'multi_choice') && 'codes' in entry && Array.isArray(entry.codes)) {
      const codeMap = getAllowedCodeMap(fieldDef.codes);
      let changed = false;
      const nextCodes = entry.codes.map((c) => {
        const canonical = codeMap.get(c.trim().toUpperCase());
        if (canonical && canonical !== c) {
          changed = true;
          mappings.push({
            fieldId: fieldDef.id,
            kind: 'CASE_CANONICALIZE_CODE',
            description: `Normalize ${fieldDef.id} code "${c}" → "${canonical}"`,
            fromValue: c,
            toValue: canonical,
          });
          return canonical;
        }
        return c;
      });
      if (changed) nextFields[fieldDef.id] = { ...entry, codes: nextCodes };
    }
  }

  const migratedPayload: Stage4Payload = { ...payload, evidence, fields: nextFields };
  const remainingUnmapped = collectUnmappedIssues(migratedPayload, effectiveCodebook, options?.allowedFieldIds);
  return { migratedPayload, appliedMappings: mappings, remainingUnmapped };
}

export function analyzeHumanCodingForCodebook(
  payload: Stage4Payload,
  codebook: CodebookDef,
  options?: HumanMigrationScopeOptions
): HumanMigrationAnalysis {
  const { appliedMappings, remainingUnmapped } = applyExactHumanCodingMappings(payload, codebook, options);
  return { exactMappings: appliedMappings, unmappedItems: remainingUnmapped };
}
