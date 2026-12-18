import { normalizeDoi, normalizeTitle, parseYear } from '@/domain/identification/normalizer';
import type { SecondSourceMetadata } from './second-source-types';
import type { SnowballDirection } from './types';

export interface ParsedS2Citation {
  readonly doi: string;
  readonly metadata: Partial<SecondSourceMetadata>;
}

export function extractDoiFromOpenCitationsField(
  field: string | null | undefined
): string | null {
  if (!field || typeof field !== 'string') return null;
  const tokens = field.trim().split(/\s+/);
  for (const tok of tokens) {
    if (/^doi:/i.test(tok)) {
      const norm = normalizeDoi(tok);
      if (norm && /^10\.\d{4,9}\/\S+$/.test(norm)) {
        return norm;
      }
    }
  }
  const direct = normalizeDoi(field);
  if (direct && /^10\.\d{4,9}\/\S+$/.test(direct)) {
    return direct;
  }
  return null;
}

export function parseOpenCitationsEdges(
  rows: unknown,
  direction: SnowballDirection
): ReadonlyArray<{ readonly doi: string; readonly year: number | null }> {
  if (!Array.isArray(rows)) return [];
  const out: Array<{ readonly doi: string; readonly year: number | null }> = [];
  const fieldKey = direction === 'BACKWARD' ? 'cited' : 'citing';

  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawId = typeof rec[fieldKey] === 'string' ? rec[fieldKey] : null;
    const doi = extractDoiFromOpenCitationsField(rawId);
    if (!doi) continue;
    const year = parseYear(
      typeof rec.creation === 'string' ? rec.creation : null
    );
    out.push({ doi, year });
  }
  return out;
}

function parseS2Authors(rawAuthors: unknown): string | null {
  if (!Array.isArray(rawAuthors)) return null;
  const names: string[] = [];
  for (const a of rawAuthors) {
    if (a && typeof a === 'object') {
      const name = (a as Record<string, unknown>).name;
      if (typeof name === 'string' && name.trim()) {
        names.push(name.trim());
      }
    }
  }
  return names.length > 0 ? names.join('; ') : null;
}

export function parseSemanticScholarPaper(
  paper: unknown,
  opts?: { readonly allowNoDoi?: boolean }
): Partial<SecondSourceMetadata> | null {
  if (!paper || typeof paper !== 'object') return null;
  const obj = paper as Record<string, unknown>;
  const ext =
    obj.externalIds && typeof obj.externalIds === 'object'
      ? (obj.externalIds as Record<string, unknown>)
      : null;
  const rawDoi =
    ext && typeof ext.DOI === 'string'
      ? ext.DOI
      : ext && typeof ext.doi === 'string'
        ? ext.doi
        : null;
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim()
      : null;
  const year =
    typeof obj.year === 'number' && Number.isFinite(obj.year)
      ? obj.year
      : parseYear(typeof obj.year === 'string' ? obj.year : null);
  const realDoi = normalizeDoi(rawDoi);
  const doi =
    realDoi ??
    (opts?.allowNoDoi && title
      ? `nodoi:${normalizeTitle(title)}:${year ?? 'ny'}`
      : null);
  if (!doi) return null;
  const authors = parseS2Authors(obj.authors);
  const venue =
    typeof obj.venue === 'string' && obj.venue.trim()
      ? obj.venue.trim()
      : null;
  const abstract =
    typeof obj.abstract === 'string' && obj.abstract.trim()
      ? obj.abstract.trim()
      : null;
  const s2PublicationTypes = Array.isArray(obj.publicationTypes)
    ? obj.publicationTypes.filter((x): x is string => typeof x === 'string')
    : [];

  return {
    doi,
    title,
    authors,
    year,
    venue,
    abstract,
    s2PublicationTypes,
  };
}

export function parseSemanticScholarEdges(
  payload: unknown,
  direction: SnowballDirection
): ReadonlyArray<ParsedS2Citation> {
  if (!payload || typeof payload !== 'object') return [];
  const data = (payload as Record<string, unknown>).data;
  if (!Array.isArray(data)) return [];

  const nestedKey = direction === 'BACKWARD' ? 'citedPaper' : 'citingPaper';
  const out: ParsedS2Citation[] = [];
  for (const row of data) {
    if (!row || typeof row !== 'object') continue;
    const nested = (row as Record<string, unknown>)[nestedKey];
    const parsed = parseSemanticScholarPaper(nested, { allowNoDoi: true });
    if (parsed && parsed.doi) {
      out.push({ doi: parsed.doi, metadata: parsed });
    }
  }
  return out;
}

export function stripJatsXml(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCrossrefYear(msg: Record<string, unknown>): number | null {
  for (const key of ['issued', 'published-print', 'published-online', 'created']) {
    const part = msg[key];
    if (!part || typeof part !== 'object') continue;
    const dateParts = (part as Record<string, unknown>)['date-parts'];
    if (Array.isArray(dateParts) && Array.isArray(dateParts[0])) {
      const y = dateParts[0][0];
      if (typeof y === 'number' && Number.isFinite(y)) return y;
    }
  }
  return null;
}

function parseCrossrefAuthors(rawAuthors: unknown): string | null {
  if (!Array.isArray(rawAuthors)) return null;
  const names: string[] = [];
  for (const a of rawAuthors) {
    if (!a || typeof a !== 'object') continue;
    const obj = a as Record<string, unknown>;
    const family = typeof obj.family === 'string' ? obj.family.trim() : '';
    const given = typeof obj.given === 'string' ? obj.given.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (family && given) names.push(`${family}, ${given}`);
    else if (family) names.push(family);
    else if (name) names.push(name);
  }
  return names.length > 0 ? names.join('; ') : null;
}

export function parseCrossrefWork(
  payload: unknown
): Partial<SecondSourceMetadata> | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  const msg =
    root.message && typeof root.message === 'object'
      ? (root.message as Record<string, unknown>)
      : root;

  const doi = normalizeDoi(typeof msg.DOI === 'string' ? msg.DOI : null);
  if (!doi) return null;

  const titles = Array.isArray(msg.title) ? msg.title : [];
  const firstTitle =
    typeof titles[0] === 'string' && titles[0].trim()
      ? titles[0].trim()
      : null;
  const containers = Array.isArray(msg['container-title'])
    ? msg['container-title']
    : [];
  const venue =
    typeof containers[0] === 'string' && containers[0].trim()
      ? containers[0].trim()
      : null;
  const rawAbstract =
    typeof msg.abstract === 'string' ? stripJatsXml(msg.abstract) : '';
  const crossrefType =
    typeof msg.type === 'string' && msg.type.trim() ? msg.type.trim() : null;
  const language =
    typeof msg.language === 'string' && msg.language.trim()
      ? msg.language.trim()
      : null;

  return {
    doi,
    title: firstTitle,
    authors: parseCrossrefAuthors(msg.author),
    year: extractCrossrefYear(msg),
    venue,
    abstract: rawAbstract || null,
    crossrefType,
    language,
  };
}
