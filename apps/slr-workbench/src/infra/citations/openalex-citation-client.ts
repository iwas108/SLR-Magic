import type { RawHttpFetchResult } from '@/application/ports/second-source-ports';
import { normalizeDoi } from '@/domain/identification/normalizer';
import { extractOpenAlexReferencedIds } from '@/domain/snowballing/openalex-parser';
import type { SecondSourceRawDirection, SecondSourceRawSource } from '@/domain/snowballing/second-source-types';
import type { SnowballDirection } from '@/domain/snowballing/types';

const OPENALEX_BASE = 'https://api.openalex.org/works';
const OPENALEX_SELECT = 'id,doi,title,publication_year,authorships,primary_location,abstract_inverted_index,type,language';

export type BackoffFetcher = (params: {
  readonly source: SecondSourceRawSource;
  readonly direction: SecondSourceRawDirection;
  readonly url: string;
  readonly init: RequestInit;
  readonly minIntervalMs: number;
}) => Promise<RawHttpFetchResult>;

export async function fetchOpenAlexEdgesHelper(params: {
  readonly seedDoi: string;
  readonly direction: SnowballDirection;
  readonly contactEmail?: string | null;
  readonly minIntervalMs: number;
  readonly fetchWithBackoff: BackoffFetcher;
}): Promise<ReadonlyArray<RawHttpFetchResult>> {
  const doiNorm = normalizeDoi(params.seedDoi) ?? params.seedDoi.trim();
  const email = params.contactEmail?.trim() ?? '';
  const mailParam = email ? `&mailto=${encodeURIComponent(email)}` : '';
  const mailFirst = email ? `?mailto=${encodeURIComponent(email)}&` : '?';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': email ? `SLR-Magic/2.0 (mailto:${email})` : 'SLR-Magic/2.0',
  };

  const seedUrl = `${OPENALEX_BASE}/https://doi.org/${encodeURIComponent(doiNorm)}${mailFirst}select=id,referenced_works`;
  const seedRes = await params.fetchWithBackoff({
    source: 'OPENALEX',
    direction: params.direction,
    url: seedUrl,
    init: { method: 'GET', headers },
    minIntervalMs: params.minIntervalMs,
  });
  if (seedRes.httpStatus === 404) return [];
  if (seedRes.httpStatus < 200 || seedRes.httpStatus >= 300) return [seedRes];

  const { openAlexId, referencedWorkIds } = extractOpenAlexReferencedIds(seedRes.parsedJson);
  const results: RawHttpFetchResult[] = [];

  if (params.direction === 'BACKWARD') {
    for (let i = 0; i < referencedWorkIds.length; i += 50) {
      const chunk = referencedWorkIds.slice(i, i + 50);
      const url = `${OPENALEX_BASE}?filter=openalex:${chunk.join('|')}&per-page=200&select=${OPENALEX_SELECT}${mailParam}`;
      results.push(await params.fetchWithBackoff({ source: 'OPENALEX', direction: 'BACKWARD', url, init: { method: 'GET', headers }, minIntervalMs: params.minIntervalMs }));
    }
    return results;
  }

  if (!openAlexId) return [];
  for (let page = 1; page <= 5; page += 1) {
    const url = `${OPENALEX_BASE}?filter=cites:${encodeURIComponent(openAlexId)}&per-page=200&page=${page}&select=${OPENALEX_SELECT}${mailParam}`;
    const res = await params.fetchWithBackoff({ source: 'OPENALEX', direction: 'FORWARD', url, init: { method: 'GET', headers }, minIntervalMs: params.minIntervalMs });
    results.push(res);
    const count = Array.isArray((res.parsedJson as { results?: unknown[] } | null)?.results)
      ? ((res.parsedJson as { results: unknown[] }).results.length)
      : 0;
    if (res.httpStatus < 200 || res.httpStatus >= 300 || count < 200) break;
  }
  return results;
}
