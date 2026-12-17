import { normalizeDoi } from '../identification/normalizer';

export interface SearchableRecordLike {
  readonly id: string;
  readonly title: string;
  readonly authors?: string | null;
  readonly doi?: string | null;
  readonly doiNorm?: string | null;
  readonly venue?: string | null;
  readonly year?: number | string | null;
  readonly dbRecordId?: string | null;
}

export interface RecordSearchOptions {
  readonly fileName?: string | null;
  readonly queueNumber?: number | null;
}

export interface ParsedRecordSearchQuery {
  readonly raw: string;
  readonly normalized: string;
  readonly isEmpty: boolean;
  readonly isEmptyDoiQuery: boolean;
  readonly idToken: string | null;
  readonly doiToken: string | null;
  readonly queueIndex: number | null;
  readonly isExplicitQueueQuery: boolean;
  readonly words: readonly string[];
}

const EMPTY_DOI_QUERIES = new Set(['doi:empty', 'empty:doi', 'has:no-doi']);
const QUEUE_PAPER_RE = /^paper\s*#?\s*(\d{1,5})$/i;
const QUEUE_HASH_RE = /^#(\d{1,5})$/;
const ID_PREFIX_RE = /^(?:(?:paper|record)\s+id\s*:\s*|id\s*:\s*|#)/i;
const DOI_PREFIX_RE = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i;

export function parseRecordSearchQuery(rawQuery: string): ParsedRecordSearchQuery {
  const normalized = rawQuery.trim().toLowerCase();
  if (!normalized) {
    return {
      raw: rawQuery,
      normalized: '',
      isEmpty: true,
      isEmptyDoiQuery: false,
      idToken: null,
      doiToken: null,
      queueIndex: null,
      isExplicitQueueQuery: false,
      words: [],
    };
  }

  if (EMPTY_DOI_QUERIES.has(normalized)) {
    return {
      raw: rawQuery,
      normalized,
      isEmpty: false,
      isEmptyDoiQuery: true,
      idToken: null,
      doiToken: null,
      queueIndex: null,
      isExplicitQueueQuery: false,
      words: [normalized],
    };
  }

  const paperQueueMatch = QUEUE_PAPER_RE.exec(normalized);
  const hashQueueMatch = paperQueueMatch ? null : QUEUE_HASH_RE.exec(normalized);
  const rawQueueDigits = paperQueueMatch?.[1] ?? hashQueueMatch?.[1] ?? null;
  const parsedQueueNumber = rawQueueDigits ? Number.parseInt(rawQueueDigits, 10) : null;
  const queueIndex = parsedQueueNumber !== null && parsedQueueNumber >= 1 ? parsedQueueNumber : null;
  const isExplicitQueueQuery = paperQueueMatch !== null && queueIndex !== null;

  const idPrefixMatch = ID_PREFIX_RE.exec(normalized);
  const strippedId = idPrefixMatch ? normalized.slice(idPrefixMatch[0].length).trim() : normalized;
  const idToken = !isExplicitQueueQuery && strippedId.length > 0 && !/\s/.test(strippedId) ? strippedId : null;

  const doiToken = DOI_PREFIX_RE.test(normalized) ? normalizeDoi(normalized) : null;

  return {
    raw: rawQuery,
    normalized,
    isEmpty: false,
    isEmptyDoiQuery: false,
    idToken,
    doiToken,
    queueIndex,
    isExplicitQueueQuery,
    words: normalized.split(/\s+/),
  };
}

export function hasRecordDoi(record: Pick<SearchableRecordLike, 'doi' | 'doiNorm'>): boolean {
  return Boolean(
    (record.doiNorm && record.doiNorm.trim().length > 0) ||
      (record.doi && record.doi.trim().length > 0)
  );
}

export function matchesRecordSearchQuery(
  record: SearchableRecordLike,
  rawQuery: string,
  options?: RecordSearchOptions
): boolean {
  const parsed = parseRecordSearchQuery(rawQuery);
  if (parsed.isEmpty) return true;
  if (parsed.isEmptyDoiQuery) return !hasRecordDoi(record);

  const queueNumber = options?.queueNumber ?? null;
  if (parsed.queueIndex !== null && queueNumber !== null) {
    if (queueNumber === parsed.queueIndex) return true;
    if (parsed.isExplicitQueueQuery) return false;
    return record.id.toLowerCase() === String(parsed.queueIndex);
  }

  const recId = record.id.toLowerCase();
  const dbRecId = record.dbRecordId ? record.dbRecordId.toLowerCase() : '';
  if (parsed.idToken !== null) {
    if (recId.includes(parsed.idToken)) return true;
    if (dbRecId && dbRecId.includes(parsed.idToken)) return true;
  }

  const doiLower = record.doi ? record.doi.toLowerCase() : '';
  const doiNormLower = record.doiNorm ? record.doiNorm.toLowerCase() : '';
  if (parsed.doiToken !== null) {
    return doiLower.includes(parsed.doiToken) || doiNormLower.includes(parsed.doiToken);
  }

  const haystack = [
    recId,
    dbRecId,
    record.title,
    record.authors ?? '',
    doiLower,
    doiNormLower,
    record.venue ?? '',
    record.year !== null && record.year !== undefined ? String(record.year) : '',
    options?.fileName ?? '',
  ]
    .join(' ')
    .toLowerCase();

  return parsed.words.every((w) => haystack.includes(w));
}
