import type {
  CodebookField,
  HumanDecision,
  PortablePaperRecordV2,
} from '@slr-magic/contracts';
import {
  isStage4FieldItemList,
  isStage4FieldMeasurement,
  type CodingRecordEntity,
  type Stage4FieldEntry,
} from '@/domain/coding/types';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { Codebook, CodebookField as IdeCodebookField } from '@/domain/protocol/codebook-types';

function mapIdeFieldTypeToContract(type: IdeCodebookField['type']): CodebookField['type'] {
  switch (type) {
    case 'single_choice':
      return 'enum';
    case 'multi_choice':
      return 'multi_enum';
    case 'measurement':
    case 'numeric':
      return 'number_with_unit';
    case 'boolean':
      return 'boolean';
    case 'free_text':
      return 'string';
    case 'item_list':
      return 'multi_enum';
  }
}

export function toContractCodebookFields(fields: readonly IdeCodebookField[]): CodebookField[] {
  return fields.map((f) => ({
    key: f.id,
    label: f.id,
    description: f.question,
    type: mapIdeFieldTypeToContract(f.type),
    required: true,
    requireQuoteGrounding: true,
    enumValues: f.codes?.map((c) => c.label),
  }));
}

function extractEntryValue(
  entry: Stage4FieldEntry | undefined,
  labelMap: ReadonlyMap<string, string> | undefined,
): unknown {
  if (!entry) return null;
  if ('codes' in entry && Array.isArray(entry.codes)) {
    return entry.codes.map((code) => labelMap?.get(code) ?? code);
  }
  if (isStage4FieldItemList(entry)) {
    return entry.items
      .map(
        (item) =>
          item.metric_verbatim ?? item.model_verbatim ?? item.dimension ?? item.value ?? 'Item',
      )
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  }
  if (isStage4FieldMeasurement(entry)) {
    if (entry.value) return entry.unit ? `${entry.value} ${entry.unit}` : entry.value;
    return entry.status ?? null;
  }
  return null;
}

export function parseAuthorList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.includes(';')) {
    return trimmed
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
  }
  return [trimmed];
}

function resolveBibliographicMeta(
  id: string,
  recordById: ReadonlyMap<string, CanonicalRecord>,
): Pick<PortablePaperRecordV2, 'canonicalDoi' | 'title' | 'authors' | 'year' | 'venue'> {
  const rec = recordById.get(id);
  return {
    canonicalDoi: rec?.doi?.trim() ? rec.doi.trim() : null,
    title: rec?.title?.trim() ? rec.title.trim() : id,
    authors: parseAuthorList(rec?.authors),
    year: typeof rec?.year === 'number' && Number.isFinite(rec.year) ? rec.year : null,
    venue: rec?.venue?.trim() ? rec.venue.trim() : null,
  };
}

export function toPortableRecords(
  codingRecords: readonly CodingRecordEntity[],
  codebook: Codebook,
  recordById: ReadonlyMap<string, CanonicalRecord>,
): PortablePaperRecordV2[] {
  const codeLabelMaps = new Map<string, Map<string, string>>();
  for (const field of codebook.fields) {
    if (field.codes && field.codes.length > 0) {
      codeLabelMaps.set(field.id, new Map(field.codes.map((c) => [c.code, c.label])));
    }
  }
  return codingRecords.map((r) => {
    const extracted: Record<string, unknown> = {};
    for (const [fieldId, entry] of Object.entries(r.payload.fields ?? {})) {
      const value = extractEntryValue(entry, codeLabelMaps.get(fieldId));
      if (value !== null) extracted[fieldId] = value;
    }
    const provenanceBadge =
      r.studyStatus === 'VERIFIED' || r.coderType === 'HUMAN' || r.coderType === 'CONSENSUS'
        ? 'HUMAN_VERIFIED'
        : 'PENDING';
    return {
      id: r.recordId,
      ...resolveBibliographicMeta(r.recordId, recordById),
      provenanceBadge,
      finalDecision: 'INCLUDE',
      finalStage: 4,
      extracted,
      quality: {},
    };
  });
}

export function mergeHitlDecisions(
  existing: PortablePaperRecordV2[],
  decisions: readonly HumanDecision[],
  recordById: ReadonlyMap<string, CanonicalRecord>,
): PortablePaperRecordV2[] {
  const seenIds = new Set(existing.map((r) => r.id));
  const extra: PortablePaperRecordV2[] = [];
  for (const d of decisions) {
    if (seenIds.has(d.paperId) || d.decision.trim().toUpperCase() !== 'INCLUDE') continue;
    seenIds.add(d.paperId);
    extra.push({
      id: d.paperId,
      ...resolveBibliographicMeta(d.paperId, recordById),
      provenanceBadge: d.provenanceBadge,
      finalDecision: d.decision,
      finalStage: 4,
      extracted: d.extracted ?? {},
      quality: d.quality ?? {},
      verifiedQuotes: d.verifiedQuotes,
      rationale: d.rationale,
    });
  }
  return [...existing, ...extra];
}
