import {
  normalizeDoi,
  normalizeTitle,
} from '@/domain/identification/normalizer';
import { computeTitleSimilarity } from '@/domain/identification/fuzzy-dedupe';

export interface ProjectRecordMatchCandidate {
  readonly id: string;
  readonly doi?: string | null;
  readonly title: string;
  readonly year?: number | null;
  readonly authors?: string | null;
  readonly canonicalIntoId?: string | null;
}

export interface CandidateIndexEntry {
  readonly candidate: ProjectRecordMatchCandidate;
  readonly titleNorm: string;
  readonly surname: string | null;
}

export interface CandidateIndex {
  readonly doiMap: ReadonlyMap<string, ProjectRecordMatchCandidate>;
  readonly titleYearMap: ReadonlyMap<string, ProjectRecordMatchCandidate>;
  readonly canonicalMap: ReadonlyMap<string, string | null>;
  readonly entries: ReadonlyArray<CandidateIndexEntry>;
}

export function extractFirstAuthorSurname(
  authors?: string | null
): string | null {
  if (!authors) return null;
  const trimmed = authors.trim();
  if (!trimmed) return null;

  // Split by first delimiter (; or ' and ' or line break)
  const firstAuthor = trimmed.split(/;|(?:\band\b)|\n/i)[0]?.trim();
  if (!firstAuthor) return null;

  let surname: string;
  if (firstAuthor.includes(',')) {
    const parts = firstAuthor.split(',').map((p) => p.trim()).filter(Boolean);
    const beforeComma = parts[0] ?? '';
    const words = beforeComma.split(/\s+/).filter(Boolean);
    const afterCommaIsInitials =
      parts.length > 1 && /^[A-Z](\.|\s|$)/i.test(parts[1]!);
    if (words.length > 1 && parts.length > 1 && !afterCommaIsInitials) {
      surname = words[words.length - 1]!;
    } else {
      surname = beforeComma;
    }
  } else {
    // "John Smith" -> "Smith", "Bin Chen" -> "Chen", "C. Puerto-Santana" -> "Puerto-Santana"
    const words = firstAuthor.split(/\s+/).filter(Boolean);
    surname = words[words.length - 1]!;
  }

  // Remove initials/periods, keep hyphenated names (e.g. "Puerto-Santana")
  const cleaned = surname.toLowerCase().replace(/[^a-z0-9-\s]/g, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function isSurnameMatch(
  surnameA: string | null,
  surnameB: string | null
): boolean {
  if (!surnameA || !surnameB) return false;
  const a = surnameA.toLowerCase().trim();
  const b = surnameB.toLowerCase().trim();
  if (a === b) return true;

  // Handle compound or hyphenated surnames (e.g. "Puerto-Santana" matching "Santana" or "Puerto",
  // or "van der Waals" matching "Waals")
  const partsA = a.split(/[-\s]+/).filter(Boolean);
  const partsB = b.split(/[-\s]+/).filter(Boolean);
  if (partsA.length > 1 && partsA.includes(b)) return true;
  if (partsB.length > 1 && partsB.includes(a)) return true;
  if (partsA.some((p) => partsB.includes(p))) return true;

  return false;
}

export function resolveRootId(
  recordId: string,
  canonicalMap: ReadonlyMap<string, string | null>
): string {
  let curr = recordId;
  const visited = new Set<string>();
  while (!visited.has(curr)) {
    visited.add(curr);
    const intoId = canonicalMap.get(curr);
    if (!intoId) return curr;
    curr = intoId;
  }
  return curr;
}

export function buildCandidateIndex(
  records: ReadonlyArray<ProjectRecordMatchCandidate>
): CandidateIndex {
  const doiMap = new Map<string, ProjectRecordMatchCandidate>();
  const titleYearMap = new Map<string, ProjectRecordMatchCandidate>();
  const canonicalMap = new Map<string, string | null>();
  const entries: CandidateIndexEntry[] = [];

  for (const rec of records) {
    canonicalMap.set(rec.id, rec.canonicalIntoId ?? null);
    const normDoi = normalizeDoi(rec.doi);
    if (normDoi && !doiMap.has(normDoi)) {
      doiMap.set(normDoi, rec);
    }
    const normTitle = normalizeTitle(rec.title);
    if (normTitle) {
      const yearKey = `${normTitle}::${rec.year ?? ''}`;
      if (!titleYearMap.has(yearKey)) {
        titleYearMap.set(yearKey, rec);
      }
      entries.push({
        candidate: rec,
        titleNorm: normTitle,
        surname: extractFirstAuthorSurname(rec.authors),
      });
    }
  }

  return { doiMap, titleYearMap, canonicalMap, entries };
}

export function matchCitationToCandidate(
  citation: {
    readonly doi?: string | null;
    readonly title: string;
    readonly year?: number | null;
    readonly authors?: string | null;
  },
  index: CandidateIndex
): {
  readonly matchedRecordId: string;
  readonly matchedBy: 'DOI' | 'TITLE_YEAR' | 'FUZZY_TITLE_AUTHOR';
} | null {
  // 1. Normalized DOI match
  const normCitDoi = normalizeDoi(citation.doi);
  if (normCitDoi) {
    const match = index.doiMap.get(normCitDoi);
    if (match) {
      return {
        matchedRecordId: resolveRootId(match.id, index.canonicalMap),
        matchedBy: 'DOI',
      };
    }
  }

  // 2. Exact Title + Year match
  const normCitTitle = normalizeTitle(citation.title);
  if (!normCitTitle) return null;

  const yearKey = `${normCitTitle}::${citation.year ?? ''}`;
  const exactMatch = index.titleYearMap.get(yearKey);
  if (exactMatch) {
    return {
      matchedRecordId: resolveRootId(exactMatch.id, index.canonicalMap),
      matchedBy: 'TITLE_YEAR',
    };
  }

  // 3. Fuzzy title >= 0.90 + year + first author surname
  const citSurname = extractFirstAuthorSurname(citation.authors);
  if (!citSurname || citation.year === null || citation.year === undefined) {
    return null;
  }

  for (const entry of index.entries) {
    if (entry.candidate.year !== citation.year) continue;
    if (!entry.surname || !isSurnameMatch(citSurname, entry.surname)) continue;

    // Length ratio pre-check
    const minLen = Math.min(normCitTitle.length, entry.titleNorm.length);
    const maxLen = Math.max(normCitTitle.length, entry.titleNorm.length);
    if (minLen / maxLen < 0.9 * 0.85) continue;

    const sim = computeTitleSimilarity(normCitTitle, entry.titleNorm);
    if (sim >= 0.9) {
      return {
        matchedRecordId: resolveRootId(entry.candidate.id, index.canonicalMap),
        matchedBy: 'FUZZY_TITLE_AUTHOR',
      };
    }
  }

  return null;
}
