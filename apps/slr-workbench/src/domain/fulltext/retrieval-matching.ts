import { matchesRecordSearchQuery } from '../shared/record-search';

export function matchRecordIdFromFilename(
  fileName: string,
  knownRecordIds: ReadonlySet<string>
):
  | { kind: 'MATCHED'; recordId: string }
  | { kind: 'UNKNOWN_RECORD_ID'; candidateId: string }
  | { kind: 'NOT_RECORD_ID_PATTERN' } {
  const baseName = fileName.replace(/^.*[\\/]/, '');
  if (!/\.pdf$/i.test(baseName)) {
    return { kind: 'NOT_RECORD_ID_PATTERN' };
  }
  const stem = baseName.replace(/\.pdf$/i, '');
  const stemLower = stem.toLowerCase();

  const knownMap = new Map<string, string>();
  for (const id of knownRecordIds) {
    knownMap.set(id.toLowerCase(), id);
  }

  // Exact stem match
  const exact = knownMap.get(stemLower);
  if (exact) {
    return { kind: 'MATCHED', recordId: exact };
  }

  // Known ID followed by '_' (e.g. <record_id>_anything.pdf)
  for (const [knownLower, originalId] of knownMap.entries()) {
    if (stemLower.startsWith(knownLower + '_')) {
      return { kind: 'MATCHED', recordId: originalId };
    }
  }

  // Check if candidate matches record ID format (ULID 25-28 chars or rec-...)
  const candidatePrefix = stem.includes('_') ? stem.split('_')[0]! : stem;
  if (/^[0-9a-z]{25,28}$/i.test(candidatePrefix) || /^rec-[0-9a-z_-]+$/i.test(candidatePrefix)) {
    return { kind: 'UNKNOWN_RECORD_ID', candidateId: candidatePrefix };
  }
  if (/^rec[_-][0-9a-z_-]+$/i.test(stem)) {
    return { kind: 'UNKNOWN_RECORD_ID', candidateId: stem };
  }

  return { kind: 'NOT_RECORD_ID_PATTERN' };
}

export function matchesFullTextSearchQuery(
  record: {
    id: string;
    doi?: string | null;
    doiNorm?: string | null;
    title: string;
    authors?: string | null;
    venue?: string | null;
    year?: number | string | null;
    dbRecordId?: string | null;
  },
  fileName: string | null | undefined,
  rawQuery: string
): boolean {
  return matchesRecordSearchQuery(record, rawQuery, { fileName });
}
