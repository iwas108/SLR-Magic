import type { CodingRecordEntity } from './types';

export type CodingQueueFilter =
  | 'ALL'
  | 'PILOT_SAMPLE'
  | 'INDEPENDENT_CORE'
  | 'UNCODED'
  | 'CODED'
  | 'FLAGGED'
  | 'NEEDS_REVIEW'
  | 'OTHER'
  | 'UNVERIFIED_QUOTES'
  | 'CONSISTENCY_FLAGS'
  | 'TARGET_NOT_EDGE'
  | 'NO_R_EC6'
  | 'ERROR';

export interface CodingQueueFilterOption {
  readonly value: CodingQueueFilter;
  readonly label: string;
  readonly rule: string;
}

export interface CodingQueueFilterItem {
  readonly record: { readonly id: string };
  readonly codingRecord: CodingRecordEntity | null;
}

export const CODING_QUEUE_FILTER_OPTIONS: readonly CodingQueueFilterOption[] = [
  { value: 'ALL', label: 'All', rule: 'Every paper in the Stage 4 coding queue.' },
  { value: 'PILOT_SAMPLE', label: 'Pilot sample', rule: 'Papers in the project Stage 3 & 4 pilot sample in sample order.' },
  { value: 'INDEPENDENT_CORE', label: 'Independent core check', rule: 'Papers in the independent core-field check sample in sample order.' },
  { value: 'UNCODED', label: 'Uncoded', rule: 'Papers without a valid AI coding or saved human/consensus review.' },
  { value: 'CODED', label: 'Coded', rule: 'Papers whose latest coding is a valid AI coding (VALID or VALID_WITH_FLAGS) or a saved human/consensus review (not INVALID or INCOMPLETE).' },
  { value: 'FLAGGED', label: 'Flagged', rule: 'Papers whose latest coding is not human-verified and has status VALID_WITH_FLAGS.' },
  { value: 'NEEDS_REVIEW', label: 'Needs Review', rule: 'Papers whose latest coding is not human-verified and has status VALID_WITH_FLAGS, INVALID, or INCOMPLETE, or has validation flags or unverified quotes.' },
  { value: 'OTHER', label: 'Other Codes', rule: 'Papers whose latest coding contains OTHER in any field codes array or item-list entry.' },
  { value: 'UNVERIFIED_QUOTES', label: 'Unverified Quotes', rule: 'Papers whose latest coding has unverifiedQuotes entries or evidence with quote_verified === UNVERIFIED.' },
  { value: 'CONSISTENCY_FLAGS', label: 'Consistency Flags', rule: 'Papers whose latest coding has a CONSISTENCY_VIOLATION or PROTOCOL_RULE_* flag.' },
  { value: 'TARGET_NOT_EDGE', label: 'Target Not Edge Twin', rule: 'Papers whose latest coding has derived.TARGET_NOT_EDGE_TWIN_HOST or flag TARGET_NOT_EDGE_TWIN_HOST.' },
  { value: 'NO_R_EC6', label: 'No R Despite EC-6', rule: 'Papers whose latest coding has derived.NO_R_DESPITE_EC6 or flag NO_R_DESPITE_EC6.' },
  { value: 'ERROR', label: 'Errors', rule: 'Papers whose latest coding has status INVALID.' },
];

export interface CodingPriorityRow {
  readonly id: string;
  readonly recordId: string;
  readonly protocolVersionId?: string | null;
  readonly coderType: string;
  readonly codingRole?: string | null;
  readonly status: string;
  readonly supersededBy?: string | null;
  readonly createdAt: string;
}

function isRowCoded(c: { readonly coderType: string; readonly status: string }): boolean {
  if (c.coderType === 'HUMAN' || c.coderType === 'CONSENSUS') {
    return c.status !== 'INVALID' && c.status !== 'INCOMPLETE';
  }
  return c.status === 'VALID' || c.status === 'VALID_WITH_FLAGS';
}

function coderRank(c: { readonly coderType: string; readonly status: string }): number {
  if (!isRowCoded(c)) return 0;
  return c.coderType === 'HUMAN' || c.coderType === 'CONSENSUS' ? 2 : 1;
}

function compareCodingPriority(
  a: CodingPriorityRow,
  b: CodingPriorityRow,
  activeProtocolVersionId: string | null
): number {
  const codedDiff = (isRowCoded(a) ? 1 : 0) - (isRowCoded(b) ? 1 : 0);
  if (codedDiff !== 0) return codedDiff;
  if (activeProtocolVersionId) {
    const pvDiff =
      (a.protocolVersionId === activeProtocolVersionId ? 1 : 0) -
      (b.protocolVersionId === activeProtocolVersionId ? 1 : 0);
    if (pvDiff !== 0) return pvDiff;
  }
  const rankDiff = coderRank(a) - coderRank(b);
  if (rankDiff !== 0) return rankDiff;
  if (a.createdAt !== b.createdAt) return a.createdAt > b.createdAt ? 1 : -1;
  return a.id > b.id ? 1 : a.id < b.id ? -1 : 0;
}

export function selectCodingOfRecordRows<T extends CodingPriorityRow>(
  rows: readonly T[],
  activeProtocolVersionId: string | null
): Map<string, T> {
  const byRecord = new Map<string, T[]>();
  for (const c of rows) {
    if (c.supersededBy !== null && c.supersededBy !== undefined) continue;
    if (c.codingRole === 'BLIND_CORE_CHECK') continue;
    const list = byRecord.get(c.recordId) ?? [];
    list.push(c);
    byRecord.set(c.recordId, list);
  }

  const selected = new Map<string, T>();
  for (const [recordId, candidates] of byRecord) {
    let best = candidates[0];
    if (!best) continue;
    for (let i = 1; i < candidates.length; i++) {
      const cand = candidates[i];
      if (cand && compareCodingPriority(cand, best, activeProtocolVersionId) > 0) {
        best = cand;
      }
    }
    selected.set(recordId, best);
  }
  return selected;
}

export function selectLatestCodingByRecordId(
  codingRecords: readonly CodingRecordEntity[],
  activeProtocolVersionId: string | null
): Map<string, CodingRecordEntity> {
  return selectCodingOfRecordRows(codingRecords, activeProtocolVersionId);
}

export function selectCodingOfRecordByRecordId(
  codingRecords: readonly CodingRecordEntity[],
  activeProtocolVersionId: string | null
): Map<string, CodingRecordEntity> {
  return selectCodingOfRecordRows(
    codingRecords.filter((c) => c.supersededBy === null && isRowCoded(c)),
    activeProtocolVersionId
  );
}

export function isHumanVerifiedCoding(c: CodingRecordEntity | null): boolean {
  return (
    c !== null &&
    (c.coderType === 'HUMAN' || c.coderType === 'CONSENSUS') &&
    c.status !== 'INVALID' &&
    c.status !== 'INCOMPLETE'
  );
}

export function isPaperCoded(c: CodingRecordEntity | null): boolean {
  if (!c) return false;
  if (c.coderType === 'HUMAN' || c.coderType === 'CONSENSUS') {
    return c.status !== 'INVALID' && c.status !== 'INCOMPLETE';
  }
  return c.status === 'VALID' || c.status === 'VALID_WITH_FLAGS';
}

function hasOtherCode(c: CodingRecordEntity): boolean {
  return Object.values(c.payload?.fields ?? {}).some((f) => {
    if (!f) return false;
    if ('codes' in f && Array.isArray(f.codes) && f.codes.includes('OTHER')) return true;
    if ('items' in f && Array.isArray(f.items)) {
      return f.items.some((it) => Object.values(it).includes('OTHER'));
    }
    return false;
  });
}

function hasUnverifiedQuotes(c: CodingRecordEntity): boolean {
  if (c.validation?.unverifiedQuotes && c.validation.unverifiedQuotes.length > 0) return true;
  return (c.payload?.evidence ?? []).some((ev) => ev.quote_verified === 'UNVERIFIED');
}

function hasValidationRule(c: CodingRecordEntity, rule: string): boolean {
  return c.validation?.flags?.some((f) => f.rule === rule) ?? false;
}

export function matchesCodingQueueFilter(
  item: CodingQueueFilterItem,
  filter: CodingQueueFilter,
  pilotRecordIdSet?: ReadonlySet<string>,
  independentCoreRecordIdSet?: ReadonlySet<string>
): boolean {
  const c = item.codingRecord;
  switch (filter) {
    case 'ALL':
      return true;
    case 'PILOT_SAMPLE':
      return Boolean(pilotRecordIdSet?.has(item.record.id));
    case 'INDEPENDENT_CORE':
      return Boolean(independentCoreRecordIdSet?.has(item.record.id));
    case 'UNCODED':
      return !isPaperCoded(c);
    case 'CODED':
      return isPaperCoded(c);
    case 'FLAGGED':
      return c !== null && !isHumanVerifiedCoding(c) && c.status === 'VALID_WITH_FLAGS';
    case 'NEEDS_REVIEW': {
      if (!c || isHumanVerifiedCoding(c)) return false;
      if (c.status === 'VALID_WITH_FLAGS' || c.status === 'INVALID' || c.status === 'INCOMPLETE') {
        return true;
      }
      return (
        (Array.isArray(c.validation?.flags) && c.validation.flags.length > 0) ||
        hasUnverifiedQuotes(c)
      );
    }
    case 'OTHER':
      return c !== null && hasOtherCode(c);
    case 'UNVERIFIED_QUOTES':
      return c !== null && hasUnverifiedQuotes(c);
    case 'CONSISTENCY_FLAGS':
      return c !== null && Boolean(c.validation?.flags?.some((f) => f.rule === 'CONSISTENCY_VIOLATION' || f.rule.startsWith('PROTOCOL_RULE_')));
    case 'TARGET_NOT_EDGE':
      return (
        c !== null &&
        (Boolean(c.derived?.TARGET_NOT_EDGE_TWIN_HOST) ||
          hasValidationRule(c, 'TARGET_NOT_EDGE_TWIN_HOST'))
      );
    case 'NO_R_EC6':
      return (
        c !== null &&
        (Boolean(c.derived?.NO_R_DESPITE_EC6) || hasValidationRule(c, 'NO_R_DESPITE_EC6'))
      );
    case 'ERROR':
      return c?.status === 'INVALID';
  }
}

export function filterCodingQueueItems<T extends CodingQueueFilterItem>(
  items: readonly T[],
  filter: CodingQueueFilter,
  pilotRecordIds: readonly string[],
  independentCoreRecordIds: readonly string[] = []
): T[] {
  if (filter === 'PILOT_SAMPLE' || filter === 'INDEPENDENT_CORE') {
    const sampleIds = filter === 'PILOT_SAMPLE' ? pilotRecordIds : independentCoreRecordIds;
    const byId = new Map(items.map((item) => [item.record.id, item]));
    return sampleIds
      .map((id) => byId.get(id))
      .filter((item): item is T => Boolean(item));
  }
  const pilotSet = new Set(pilotRecordIds);
  const coreSet = new Set(independentCoreRecordIds);
  return items.filter((item) => matchesCodingQueueFilter(item, filter, pilotSet, coreSet));
}

export function countCodingQueueFilters(
  items: readonly CodingQueueFilterItem[],
  pilotRecordIds: readonly string[],
  independentCoreRecordIds: readonly string[] = []
): Record<CodingQueueFilter, number> {
  const counts = {} as Record<CodingQueueFilter, number>;
  for (const opt of CODING_QUEUE_FILTER_OPTIONS) {
    counts[opt.value] = filterCodingQueueItems(
      items,
      opt.value,
      pilotRecordIds,
      independentCoreRecordIds
    ).length;
  }
  return counts;
}

export function computeCodingWorkbenchStats(items: readonly CodingQueueFilterItem[]): {
  readonly totalRecords: number;
  readonly codedCount: number;
  readonly aiCodedCount: number;
  readonly humanCodedCount: number;
  readonly validCount: number;
  readonly flaggedCount: number;
  readonly errorCount: number;
} {
  let codedCount = 0;
  let aiCodedCount = 0;
  let humanCodedCount = 0;
  let validCount = 0;
  let flaggedCount = 0;
  let errorCount = 0;

  for (const item of items) {
    const c = item.codingRecord;
    if (isPaperCoded(c)) {
      codedCount++;
      if (c?.coderType === 'AI') aiCodedCount++;
      else if (c?.coderType === 'HUMAN' || c?.coderType === 'CONSENSUS') humanCodedCount++;
    }
    if (c?.status === 'VALID') validCount++;
    if (matchesCodingQueueFilter(item, 'FLAGGED')) flaggedCount++;
    if (matchesCodingQueueFilter(item, 'ERROR')) errorCount++;
  }

  return {
    totalRecords: items.length,
    codedCount,
    aiCodedCount,
    humanCodedCount,
    validCount,
    flaggedCount,
    errorCount,
  };
}
