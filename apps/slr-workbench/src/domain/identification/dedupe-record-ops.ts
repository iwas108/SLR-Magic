import type { CanonicalRecord } from './types';

export function matchExactDuplicate(
  candidate: {
    readonly doiNorm: string | null;
    readonly titleNorm: string;
    readonly year: number | null;
  },
  target: {
    readonly doiNorm: string | null;
    readonly titleNorm: string;
    readonly year: number | null;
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
  const nextAbstract = existing.abstract || incoming.abstract;
  const nextAuthors = existing.authors || incoming.authors;
  const nextYear = existing.year ?? incoming.year;
  const nextDoi = existing.doi ?? incoming.doi;
  const nextDoiNorm = existing.doiNorm ?? incoming.doiNorm;
  const nextAuthorKeywords = existing.authorKeywords || incoming.authorKeywords;
  const nextIndexTerms = existing.indexTerms || incoming.indexTerms;
  const nextVenue = existing.venue || incoming.venue;
  const nextDocType = existing.documentType || incoming.documentType;
  const nextDbRecordId = existing.dbRecordId ?? incoming.dbRecordId;
  const nextCitations = existing.citationCount ?? incoming.citationCount;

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
