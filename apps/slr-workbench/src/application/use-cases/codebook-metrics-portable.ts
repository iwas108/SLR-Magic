import type {
  CodebookField,
  HumanDecision,
  PortablePaperRecordV2,
  QuoteSpan,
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

function isNrToken(raw: unknown): boolean {
  return typeof raw === 'string' && raw.trim().toUpperCase() === 'NR';
}

function extractEntryValue(
  entry: Stage4FieldEntry | undefined,
  labelMap: ReadonlyMap<string, string> | undefined,
): unknown {
  if (!entry) return null;
  if ('status' in entry && entry.status === 'NR') return null;
  if ('codes' in entry && Array.isArray(entry.codes)) {
    const filtered = entry.codes.filter((c) => !isNrToken(c)).map((code) => labelMap?.get(code) ?? code);
    return filtered.length > 0 ? filtered : null;
  }
  if (isStage4FieldItemList(entry)) {
    const items = entry.items
      .map(
        (item) =>
          item.metric_verbatim ?? item.model_verbatim ?? item.dimension ?? item.value ?? 'Item',
      )
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0 && !isNrToken(v));
    return items.length > 0 ? items : null;
  }
  if (isStage4FieldMeasurement(entry)) {
    const v = entry.value;
    if (v !== undefined && v !== null && v !== '' && !isNrToken(v)) {
      if (typeof v === 'boolean') return v;
      return entry.unit ? `${v} ${entry.unit}` : v;
    }
    if (entry.status && entry.status !== 'NR') return entry.status;
    return null;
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

const VERIFIED_STATUSES = new Set([
  'EXACT',
  'FUZZY',
  'NORMALISED',
  'ELLIPSIS',
  'TABLE_CELLS',
]);

function extractVerifiedQuotes(r: CodingRecordEntity): QuoteSpan[] {
  const evidenceById = new Map((r.payload.evidence ?? []).map((ev) => [ev.id, ev]));
  const quotes: QuoteSpan[] = [];
  for (const [fieldId, entry] of Object.entries(r.payload.fields ?? {})) {
    if (!entry) continue;
    const ids = new Set<string>('evidence_ids' in entry && Array.isArray(entry.evidence_ids) ? entry.evidence_ids : []);
    if (isStage4FieldItemList(entry)) {
      for (const item of entry.items) {
        for (const eid of item.evidence_ids ?? []) ids.add(eid);
      }
    }
    for (const eid of ids) {
      const ev = evidenceById.get(eid);
      if (!ev || !ev.quote?.trim()) continue;
      quotes.push({
        fieldKey: fieldId,
        pageNumber: typeof ev.page === 'number' && ev.page >= 1 ? Math.trunc(ev.page) : 1,
        quoteText: ev.quote,
        verified: Boolean(ev.quote_verified && VERIFIED_STATUSES.has(ev.quote_verified)),
      });
    }
  }
  return quotes;
}

export function toPortableRecords(
  codingRecords: readonly CodingRecordEntity[],
  codebook: Codebook,
  recordById: ReadonlyMap<string, CanonicalRecord>,
  qaByRecordId?: ReadonlyMap<string, Record<string, number>>,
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
    const verifiedQuotes = extractVerifiedQuotes(r);
    return {
      id: r.recordId,
      ...resolveBibliographicMeta(r.recordId, recordById),
      provenanceBadge,
      finalDecision: 'INCLUDE',
      finalStage: 4,
      extracted,
      quality: qaByRecordId?.get(r.recordId) ?? {},
      ...(verifiedQuotes.length > 0 ? { verifiedQuotes } : {}),
    };
  });
}

export function mergeHitlDecisions(
  existing: PortablePaperRecordV2[],
  decisions: readonly HumanDecision[],
  recordById: ReadonlyMap<string, CanonicalRecord>,
): PortablePaperRecordV2[] {
  const indexById = new Map(existing.map((r, idx) => [r.id, idx]));
  const merged = [...existing];
  for (const d of decisions) {
    if (d.decision.trim().toUpperCase() !== 'INCLUDE') continue;
    const existingIdx = indexById.get(d.paperId);
    if (existingIdx !== undefined) {
      const prev = merged[existingIdx]!;
      merged[existingIdx] = {
        ...prev,
        provenanceBadge: d.provenanceBadge,
        quality: { ...(prev.quality ?? {}), ...(d.quality ?? {}) },
        verifiedQuotes:
          d.verifiedQuotes && d.verifiedQuotes.length > 0 ? d.verifiedQuotes : prev.verifiedQuotes,
        rationale: d.rationale || prev.rationale,
      };
      continue;
    }
    indexById.set(d.paperId, merged.length);
    merged.push({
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
  return merged;
}
