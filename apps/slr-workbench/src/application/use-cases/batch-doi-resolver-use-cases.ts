import { computeTitleSimilarity } from '@/domain/identification/fuzzy-dedupe';
import { normalizeDoi, normalizeTitle } from '@/domain/identification/normalizer';
import type { CanonicalRecord } from '@/domain/identification/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { updateRecordDoi, type RecordDoiUseCaseDeps } from './record-doi-use-cases';

export interface BatchDoiResolveSummary {
  readonly scanned: number;
  readonly resolved: number;
  readonly skippedConflict: number;
  readonly notFound: number;
  readonly errors: number;
  readonly items: ReadonlyArray<{
    readonly recordId: string;
    readonly title: string;
    readonly doi: string | null;
    readonly provider: 'OPENALEX' | 'CROSSREF' | null;
    readonly status: 'RESOLVED' | 'CONFLICT' | 'NOT_FOUND' | 'ERROR';
  }>;
}

const DEFAULT_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'SLR-Magic/2.1 (https://github.com/slr-magic; mailto:support@slr-magic.local)',
};

async function fetchJsonWithTimeout(fetchFn: typeof fetch, url: string, timeoutMs = 8000): Promise<unknown> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { headers: DEFAULT_HEADERS, signal: ac.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isMatchingCandidate(
  record: CanonicalRecord,
  candTitle: string | undefined,
  candYear: number | null
): boolean {
  if (!candTitle) return false;
  const sim = computeTitleSimilarity(record.titleNorm, normalizeTitle(candTitle));
  if (sim < 0.92) return false;
  if (record.year !== null && candYear !== null && Math.abs(record.year - candYear) > 1) {
    return false;
  }
  return true;
}

async function lookupDoiOpenAlex(
  fetchFn: typeof fetch,
  record: CanonicalRecord,
  contactEmail?: string
): Promise<string | null> {
  const mailtoParam = contactEmail ? `&mailto=${encodeURIComponent(contactEmail)}` : '';
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(record.title)}&per-page=3${mailtoParam}`;
  const data = (await fetchJsonWithTimeout(fetchFn, url)) as {
    results?: Array<{ doi?: string; title?: string; publication_year?: number }>;
  } | null;
  for (const w of data?.results ?? []) {
    if (!w.doi || !isMatchingCandidate(record, w.title, w.publication_year ?? null)) continue;
    const norm = normalizeDoi(w.doi);
    if (norm) return norm;
  }
  return null;
}

async function lookupDoiCrossref(
  fetchFn: typeof fetch,
  record: CanonicalRecord,
  contactEmail?: string
): Promise<string | null> {
  const mailtoParam = contactEmail ? `&mailto=${encodeURIComponent(contactEmail)}` : '';
  const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(record.title)}&rows=3${mailtoParam}`;
  const data = (await fetchJsonWithTimeout(fetchFn, url)) as {
    message?: { items?: Array<{ DOI?: string; title?: string[]; published?: { 'date-parts'?: number[][] } }> };
  } | null;
  for (const item of data?.message?.items ?? []) {
    const title = item.title?.[0];
    const year = item.published?.['date-parts']?.[0]?.[0] ?? null;
    if (!item.DOI || !isMatchingCandidate(record, title, year)) continue;
    const norm = normalizeDoi(item.DOI);
    if (norm) return norm;
  }
  return null;
}

export async function resolveMissingDoisBatch(
  deps: RecordDoiUseCaseDeps,
  projectId: string,
  options: { readonly limit?: number; readonly contactEmail?: string; readonly fetchFn?: typeof fetch } = {}
): Promise<Result<BatchDoiResolveSummary>> {
  const limit = Math.min(50, Math.max(1, options.limit ?? 20));
  const fetchFn = options.fetchFn ?? fetch;
  const candidates = deps.identification
    .listRecords(projectId)
    .filter((r) => r.canonicalIntoId === null && (!r.doiNorm || r.doiNorm.trim().length === 0) && r.titleNorm.length >= 8)
    .slice(0, limit);

  if (candidates.length === 0) {
    return ok({ scanned: 0, resolved: 0, skippedConflict: 0, notFound: 0, errors: 0, items: [] });
  }

  let resolved = 0;
  let skippedConflict = 0;
  let notFound = 0;
  let errors = 0;
  const items: Array<BatchDoiResolveSummary['items'][number]> = [];

  for (const rec of candidates) {
    try {
      let provider: 'OPENALEX' | 'CROSSREF' | null = null;
      let doi = await lookupDoiOpenAlex(fetchFn, rec, options.contactEmail);
      if (doi) {
        provider = 'OPENALEX';
      } else {
        doi = await lookupDoiCrossref(fetchFn, rec, options.contactEmail);
        if (doi) provider = 'CROSSREF';
      }
      if (!doi) {
        notFound += 1;
        items.push({ recordId: rec.id, title: rec.title, doi: null, provider: null, status: 'NOT_FOUND' });
        continue;
      }
      const updateRes = updateRecordDoi(deps, projectId, { recordId: rec.id, doi });
      if (updateRes.ok) {
        resolved += 1;
        items.push({ recordId: rec.id, title: rec.title, doi, provider, status: 'RESOLVED' });
      } else if (updateRes.code === 'CONFLICT') {
        skippedConflict += 1;
        items.push({ recordId: rec.id, title: rec.title, doi, provider, status: 'CONFLICT' });
      } else {
        errors += 1;
        items.push({ recordId: rec.id, title: rec.title, doi, provider, status: 'ERROR' });
      }
    } catch {
      errors += 1;
      items.push({ recordId: rec.id, title: rec.title, doi: null, provider: null, status: 'ERROR' });
    }
  }

  if (candidates.length > 0 && typeof resolved !== 'number') {
    return err('VALIDATION_ERROR', 'Batch DOI resolution failed.');
  }
  return ok({ scanned: candidates.length, resolved, skippedConflict, notFound, errors, items });
}
