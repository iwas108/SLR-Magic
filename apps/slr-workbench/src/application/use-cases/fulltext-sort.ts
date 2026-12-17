import type { CanonicalRecord } from '@/domain/identification/types';
import type {
  FullTextFilterCounts,
  FullTextQueueFilter,
  FullTextQueueItemDto,
  FullTextSortField,
  SortDirection,
} from './fulltext-dto';

export function compareQueueItems(
  a: FullTextQueueItemDto,
  b: FullTextQueueItemDto,
  sortBy: FullTextSortField,
  sortDir: SortDirection
): number {
  let cmp = 0;
  switch (sortBy) {
    case 'title': {
      cmp = (a.record.title || '').localeCompare(b.record.title || '');
      break;
    }
    case 'year': {
      const yA = a.record.year ?? -Infinity;
      const yB = b.record.year ?? -Infinity;
      cmp = yA - yB;
      break;
    }
    case 'retrievalStatus': {
      const rank = (s: string) => (s === 'RETRIEVED' ? 1 : s === 'SOUGHT' ? 2 : 3);
      cmp = rank(a.retrieval.status) - rank(b.retrieval.status);
      break;
    }
    case 'checkStatus': {
      const rank = (i: FullTextQueueItemDto) => {
        if (i.fileDecision?.action === 'CONFIRM') return 1;
        if (i.fileCheck?.status === 'OK') return 2;
        if (i.fileCheck?.status === 'NEEDS_REVIEW') return 3;
        if (i.fileCheck?.status === 'INVALID' || i.fileDecision?.action === 'REJECT' || i.fileDecision?.action === 'REPLACE') return 4;
        return 5;
      };
      cmp = rank(a) - rank(b);
      break;
    }
    case 'pages': {
      const pA = a.retrieval.activeFile?.pageCount ?? a.extractedPageCount ?? 0; // invariant-ok: sorting fallback
      const pB = b.retrieval.activeFile?.pageCount ?? b.extractedPageCount ?? 0; // invariant-ok: sorting fallback
      cmp = pA - pB;
      break;
    }
    case 'extractorVersion': {
      const rank = (i: FullTextQueueItemDto) => {
        if (i.needsV2) return 1;
        if (i.retrieval.status === 'RETRIEVED' && (!i.extractorVersion || i.extractedPageCount === 0)) return 0;
        if (i.extractorVersion === 1) return 2;
        if (i.extractorVersion && i.extractorVersion >= 2) return 3;
        return 4;
      };
      cmp = rank(a) - rank(b);
      break;
    }
    case 'textQuality': {
      const rank = (i: FullTextQueueItemDto) => {
        const flags = i.retrieval.hygiene?.flags ?? [];
        if (flags.includes('GARBLED_TEXT')) return 1;
        if (flags.includes('SHORT_FULLTEXT')) return 2;
        if (i.retrieval.status === 'RETRIEVED' && i.retrieval.hygiene) return 3;
        return 4;
      };
      cmp = rank(a) - rank(b);
      break;
    }
  }
  if (cmp === 0) {
    cmp = a.record.id.localeCompare(b.record.id);
  }
  return sortDir === 'desc' ? -cmp : cmp;
}

export const ALL_FULLTEXT_QUEUE_FILTERS: readonly FullTextQueueFilter[] = [
  'ALL_SOUGHT',
  'ALL_ATTACHED',
  'PENDING',
  'RETRIEVED',
  'NOT_RETRIEVED',
  'EMPTY_DOI',
  'NEEDS_V2',
  'NEEDS_V3',
  'NO_TEXT',
  'NEEDS_CHECK',
  'HYGIENE_FLAGGED',
  'CHECK_OK',
  'CHECK_NEEDS_REVIEW',
  'CHECK_INVALID',
  'CONFIRMED_WITH_WARNINGS',
];

export interface FullTextFilterContext {
  readonly soughtIdSet: ReadonlySet<string>;
  readonly attachedIdSet: ReadonlySet<string>;
}

export function isFileUndecided(item: FullTextQueueItemDto): boolean {
  const action = item.fileDecision?.action;
  return action !== 'CONFIRM' && action !== 'REJECT' && action !== 'REPLACE';
}

export function hasFileWarnings(item: FullTextQueueItemDto): boolean {
  return (
    item.fileCheck?.status === 'NEEDS_REVIEW' ||
    item.fileCheck?.status === 'INVALID' ||
    Boolean(item.retrieval.hygiene?.needsHumanReview)
  );
}

export function isCheckNeedsReview(item: FullTextQueueItemDto): boolean {
  return item.fileCheck?.status === 'NEEDS_REVIEW' && isFileUndecided(item);
}

export function isHygieneFlagged(item: FullTextQueueItemDto): boolean {
  return hasFileWarnings(item) && isFileUndecided(item);
}

export function isCheckInvalid(item: FullTextQueueItemDto): boolean {
  return item.fileCheck?.status === 'INVALID' && isFileUndecided(item);
}

export function isConfirmedWithWarnings(item: FullTextQueueItemDto): boolean {
  return item.fileDecision?.action === 'CONFIRM' && hasFileWarnings(item);
}

function isInCheckScope(
  item: FullTextQueueItemDto,
  context: FullTextFilterContext
): boolean {
  return context.soughtIdSet.size > 0
    ? context.soughtIdSet.has(item.record.id)
    : context.attachedIdSet.has(item.record.id);
}

export function matchesFullTextQueueFilter(
  item: FullTextQueueItemDto,
  filter: FullTextQueueFilter,
  context: FullTextFilterContext
): boolean {
  const isSought = context.soughtIdSet.has(item.record.id);
  switch (filter) {
    case 'ALL_SOUGHT':
      return isSought;
    case 'ALL_ATTACHED':
      return context.attachedIdSet.has(item.record.id);
    case 'PENDING':
      return isSought && item.retrieval.status === 'SOUGHT';
    case 'RETRIEVED':
      return isSought && item.retrieval.status === 'RETRIEVED';
    case 'NOT_RETRIEVED':
      return isSought && item.retrieval.status === 'NOT_RETRIEVED';
    case 'EMPTY_DOI':
      return isSought && (!item.record.doiNorm || item.record.doiNorm.trim().length === 0);
    case 'NEEDS_V2':
      return Boolean(item.needsV2);
    case 'NEEDS_V3':
      return Boolean(item.retrieval.activeFile && (item.extractorVersion === null || item.extractorVersion === undefined || item.extractorVersion < 3));
    case 'NO_TEXT':
      return item.retrieval.status === 'RETRIEVED' && (!item.extractorVersion || item.extractedPageCount === 0);
    case 'NEEDS_CHECK':
      return item.retrieval.status === 'RETRIEVED' && (!item.fileCheck || item.fileDecision?.action === 'REJECT' || item.fileDecision?.action === 'REPLACE');
    case 'HYGIENE_FLAGGED':
      return isInCheckScope(item, context) && isHygieneFlagged(item);
    case 'CHECK_OK':
      return isInCheckScope(item, context) && item.fileCheck?.status === 'OK' && item.fileDecision?.action !== 'REJECT' && item.fileDecision?.action !== 'REPLACE';
    case 'CHECK_NEEDS_REVIEW':
      return isInCheckScope(item, context) && isCheckNeedsReview(item);
    case 'CHECK_INVALID':
      return isInCheckScope(item, context) && isCheckInvalid(item);
    case 'CONFIRMED_WITH_WARNINGS':
      return isInCheckScope(item, context) && isConfirmedWithWarnings(item);
  }
}

export function getFullTextFilterCount(
  counts: FullTextFilterCounts,
  filter: FullTextQueueFilter
): number {
  switch (filter) {
    case 'ALL_SOUGHT': return counts.allSought;
    case 'ALL_ATTACHED': return counts.allAttached;
    case 'PENDING': return counts.pending;
    case 'RETRIEVED': return counts.retrieved;
    case 'NOT_RETRIEVED': return counts.notRetrieved;
    case 'EMPTY_DOI': return counts.emptyDoi;
    case 'NEEDS_V2': return counts.needsV2;
    case 'NEEDS_V3': return typeof counts.needsV3 === 'number' ? counts.needsV3 : 0;
    case 'NO_TEXT': return counts.noText;
    case 'NEEDS_CHECK': return counts.needsCheck;
    case 'HYGIENE_FLAGGED': return counts.hygieneFlagged;
    case 'CHECK_OK': return counts.checkOk;
    case 'CHECK_NEEDS_REVIEW': return counts.checkNeedsReview;
    case 'CHECK_INVALID': return counts.checkInvalid;
    case 'CONFIRMED_WITH_WARNINGS': return counts.confirmedWithWarnings;
  }
}

export function computeFullTextFilterCounts(params: {
  readonly allItems: readonly FullTextQueueItemDto[];
  readonly soughtRecords: readonly CanonicalRecord[];
  readonly attachedRecords: readonly CanonicalRecord[];
}): FullTextFilterCounts {
  const context: FullTextFilterContext = {
    soughtIdSet: new Set(params.soughtRecords.map((r) => r.id)),
    attachedIdSet: new Set(params.attachedRecords.map((r) => r.id)),
  };

  const counts: Record<FullTextQueueFilter, number> = {
    ALL_SOUGHT: 0,
    ALL_ATTACHED: 0,
    PENDING: 0,
    RETRIEVED: 0,
    NOT_RETRIEVED: 0,
    EMPTY_DOI: 0,
    NEEDS_V2: 0,
    NEEDS_V3: 0,
    NO_TEXT: 0,
    NEEDS_CHECK: 0,
    HYGIENE_FLAGGED: 0,
    CHECK_OK: 0,
    CHECK_NEEDS_REVIEW: 0,
    CHECK_INVALID: 0,
    CONFIRMED_WITH_WARNINGS: 0,
  };

  for (const item of params.allItems) {
    for (const filter of ALL_FULLTEXT_QUEUE_FILTERS) {
      if (matchesFullTextQueueFilter(item, filter, context)) {
        counts[filter] += 1;
      }
    }
  }

  return {
    allSought: counts.ALL_SOUGHT,
    allAttached: counts.ALL_ATTACHED,
    pending: counts.PENDING,
    retrieved: counts.RETRIEVED,
    notRetrieved: counts.NOT_RETRIEVED,
    emptyDoi: counts.EMPTY_DOI,
    needsV2: counts.NEEDS_V2,
    needsV3: counts.NEEDS_V3,
    noText: counts.NO_TEXT,
    needsCheck: counts.NEEDS_CHECK,
    hygieneFlagged: counts.HYGIENE_FLAGGED,
    checkOk: counts.CHECK_OK,
    checkNeedsReview: counts.CHECK_NEEDS_REVIEW,
    checkInvalid: counts.CHECK_INVALID,
    confirmedWithWarnings: counts.CONFIRMED_WITH_WARNINGS,
  };
}
