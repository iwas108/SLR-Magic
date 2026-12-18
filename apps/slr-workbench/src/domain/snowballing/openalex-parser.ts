import { normalizeDoi, normalizeTitle } from '@/domain/identification/normalizer';
import type { SecondSourceMetadata } from './second-source-types';

export interface ParsedOpenAlexCitation {
  readonly doi: string;
  readonly metadata: Partial<SecondSourceMetadata>;
}

export function reconstructOpenAlexAbstract(invertedIndex: unknown): string | null {
  if (!invertedIndex || typeof invertedIndex !== 'object' || Array.isArray(invertedIndex)) return null;
  const words: Array<{ pos: number; word: string }> = [];
  for (const [word, positions] of Object.entries(invertedIndex as Record<string, unknown>)) {
    if (!Array.isArray(positions)) continue;
    for (const p of positions) {
      if (typeof p === 'number' && Number.isInteger(p) && p >= 0) {
        words.push({ pos: p, word });
      }
    }
  }
  if (words.length === 0) return null;
  words.sort((a, b) => a.pos - b.pos);
  return words.map((w) => w.word).join(' ').trim() || null;
}

export function parseOpenAlexWork(work: unknown): ParsedOpenAlexCitation | null {
  if (!work || typeof work !== 'object') return null;
  const obj = work as Record<string, unknown>;
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : null;
  const year = typeof obj.publication_year === 'number' && Number.isFinite(obj.publication_year) ? obj.publication_year : null;
  const realDoi = normalizeDoi(typeof obj.doi === 'string' ? obj.doi : null);
  const doi = realDoi ?? (title ? `nodoi:${normalizeTitle(title)}:${year ?? 'ny'}` : null);
  if (!doi) return null;

  const names: string[] = [];
  if (Array.isArray(obj.authorships)) {
    for (const a of obj.authorships) {
      const disp = (a as { author?: { display_name?: unknown } } | null)?.author?.display_name;
      if (typeof disp === 'string' && disp.trim()) names.push(disp.trim());
    }
  }
  const primaryLoc = obj.primary_location as { source?: { display_name?: unknown } } | null | undefined;
  const venue = typeof primaryLoc?.source?.display_name === 'string' && primaryLoc.source.display_name.trim()
    ? primaryLoc.source.display_name.trim()
    : null;
  const oaType = typeof obj.type === 'string' && obj.type.trim() ? obj.type.trim() : null;
  const language = typeof obj.language === 'string' && obj.language.trim() ? obj.language.trim() : null;
  const abstract = reconstructOpenAlexAbstract(obj.abstract_inverted_index);

  return {
    doi,
    metadata: {
      doi,
      title,
      authors: names.length > 0 ? names.join('; ') : null,
      year,
      venue,
      abstract,
      crossrefType: oaType,
      language,
      s2PublicationTypes: [],
    },
  };
}

export function parseOpenAlexWorksList(payload: unknown): ReadonlyArray<ParsedOpenAlexCitation> {
  if (!payload || typeof payload !== 'object') return [];
  const results = (payload as Record<string, unknown>).results;
  if (!Array.isArray(results)) return [];
  const out: ParsedOpenAlexCitation[] = [];
  for (const row of results) {
    const parsed = parseOpenAlexWork(row);
    if (parsed) out.push(parsed);
  }
  return out;
}

export function extractOpenAlexReferencedIds(workPayload: unknown): {
  readonly openAlexId: string | null;
  readonly referencedWorkIds: readonly string[];
} {
  if (!workPayload || typeof workPayload !== 'object') {
    return { openAlexId: null, referencedWorkIds: [] };
  }
  const obj = workPayload as Record<string, unknown>;
  const rawId = typeof obj.id === 'string' ? obj.id.trim() : '';
  const openAlexId = rawId ? rawId.replace(/^https?:\/\/openalex\.org\//i, '') : null;
  const refs = Array.isArray(obj.referenced_works)
    ? obj.referenced_works
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim().replace(/^https?:\/\/openalex\.org\//i, ''))
    : [];
  return { openAlexId, referencedWorkIds: refs };
}
