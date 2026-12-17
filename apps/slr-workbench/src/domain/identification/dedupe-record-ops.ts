import type { CanonicalRecord } from './types';

export function extractFirstAuthorSurname(authors?: string | null): string {
  if (!authors) return '';
  const firstAuthor = authors.split(';')[0]?.trim() ?? '';
  if (!firstAuthor) return '';
  const commaParts = firstAuthor.split(',');
  const raw = commaParts.length > 1 ? commaParts[0]! : (firstAuthor.split(/\s+/).pop() ?? '');
  return raw.toLowerCase().replace(/[^a-z]/g, '');
}

export function matchExactDuplicate(
  candidate: {
    readonly doiNorm: string | null;
    readonly titleNorm: string;
    readonly year: number | null;
    readonly authors?: string;
  },
  target: {
    readonly doiNorm: string | null;
    readonly titleNorm: string;
    readonly year: number | null;
    readonly authors?: string;
  }
): 'DOI' | 'TITLE_YEAR' | null {
  if (candidate.doiNorm !== null && target.doiNorm !== null) {
    if (candidate.doiNorm === target.doiNorm) {
      return 'DOI';
    }
    // Never merge records with two different DOIs on title
    return null;
  }

  if (
    candidate.titleNorm.length >= 20 &&
    candidate.titleNorm === target.titleNorm
  ) {
    if (
      candidate.year === null ||
      target.year === null ||
      candidate.year === target.year
    ) {
      return 'TITLE_YEAR';
    }
  }

  if (
    candidate.titleNorm.length >= 4 &&
    candidate.titleNorm.length < 20 &&
    candidate.titleNorm === target.titleNorm &&
    candidate.year !== null &&
    target.year !== null &&
    candidate.year === target.year
  ) {
    const surnameA = extractFirstAuthorSurname(candidate.authors);
    const surnameB = extractFirstAuthorSurname(target.authors);
    if (surnameA.length >= 2 && surnameA === surnameB) {
      return 'TITLE_YEAR';
    }
  }

  return null;
}

export function enrichCanonicalRecord(
  existing: CanonicalRecord,
  incoming: {
    readonly abstract: string;
    readonly authors: string;
    readonly year: number | null;
    readonly doi: string | null;
    readonly doiNorm: string | null;
    readonly authorKeywords: string;
    readonly indexTerms: string;
    readonly venue: string;
    readonly documentType: string;
    readonly dbRecordId: string | null;
    readonly citationCount: number | null;
  },
  nowIso: string
): { readonly record: CanonicalRecord; readonly changed: boolean } {
  const pickRicher = (a: string, b: string): string => {
    const ta = a.trim();
    const tb = b.trim();
    if (!ta) return tb;
    if (!tb) return ta;
    return tb.length > ta.length + 10 ? tb : ta;
  };
  const nextAbstract = pickRicher(existing.abstract, incoming.abstract);
  const nextAuthors = pickRicher(existing.authors, incoming.authors);
  const nextYear = existing.year ?? incoming.year;
  const nextDoi = existing.doi ?? incoming.doi;
  const nextDoiNorm = existing.doiNorm ?? incoming.doiNorm;
  const nextAuthorKeywords = pickRicher(existing.authorKeywords, incoming.authorKeywords);
  const nextIndexTerms = pickRicher(existing.indexTerms, incoming.indexTerms);
  const nextVenue = pickRicher(existing.venue, incoming.venue);
  const nextDocType = existing.documentType || incoming.documentType;
  const nextDbRecordId = existing.dbRecordId ?? incoming.dbRecordId;
  const nextCitations =
    existing.citationCount !== null && incoming.citationCount !== null
      ? Math.max(existing.citationCount, incoming.citationCount)
      : (existing.citationCount ?? incoming.citationCount);

  const changed =
    nextAbstract !== existing.abstract ||
    nextAuthors !== existing.authors ||
    nextYear !== existing.year ||
    nextDoi !== existing.doi ||
    nextAuthorKeywords !== existing.authorKeywords ||
    nextIndexTerms !== existing.indexTerms ||
    nextVenue !== existing.venue ||
    nextDocType !== existing.documentType ||
    nextDbRecordId !== existing.dbRecordId ||
    nextCitations !== existing.citationCount;

  if (!changed) {
    return { record: existing, changed: false };
  }

  return {
    changed: true,
    record: {
      ...existing,
      abstract: nextAbstract,
      authors: nextAuthors,
      year: nextYear,
      doi: nextDoi,
      doiNorm: nextDoiNorm,
      authorKeywords: nextAuthorKeywords,
      indexTerms: nextIndexTerms,
      venue: nextVenue,
      documentType: nextDocType,
      dbRecordId: nextDbRecordId,
      citationCount: nextCitations,
      updatedAt: nowIso,
    },
  };
}
