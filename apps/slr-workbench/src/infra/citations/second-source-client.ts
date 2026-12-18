import type { RawHttpFetchResult, SecondSourceClientPort } from '@/application/ports/second-source-ports';
import { normalizeDoi } from '@/domain/identification/normalizer';
import type {
  SecondSourceRawDirection,
  SecondSourceRawSource,
} from '@/domain/snowballing/second-source-types';
import type { SnowballDirection } from '@/domain/snowballing/types';
import { isTestEnvironment } from '../db/connection';
import { fetchOpenAlexEdgesHelper } from './openalex-citation-client';

export interface SecondSourceClientOptions {
  readonly fetchFn?: typeof fetch;
  readonly sleepFn?: (ms: number) => Promise<void>;
  readonly nowMsFn?: () => number;
  readonly openCitationsMinIntervalMs?: number;
  readonly semanticScholarMinIntervalMs?: number;
  readonly semanticScholarKeyMinIntervalMs?: number;
  readonly crossrefMinIntervalMs?: number;
  readonly maxRetries?: number;
  readonly baseBackoffMs?: number;
  readonly timeoutMs?: number;
}

const MAX_RETRY_AFTER_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 30_000;

const OPENCITATIONS_BASE = 'https://api.opencitations.net/index/v2';
const SEMANTIC_SCHOLAR_BASE = 'https://api.semanticscholar.org/graph/v1';
const CROSSREF_BASE = 'https://api.crossref.org/works';
const S2_FIELDS = 'externalIds,title,authors,year,venue,abstract,publicationTypes';

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerVal: string | null, fallbackMs: number): number {
  if (!headerVal) return Math.min(fallbackMs, MAX_RETRY_AFTER_MS);
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, Math.round(secs * 1000)));
  }
  return Math.min(fallbackMs, MAX_RETRY_AFTER_MS);
}

export class HttpSecondSourceClient implements SecondSourceClientPort {
  private readonly fetchFn: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly nowMsFn: () => number;
  private readonly ocMinIntervalMs: number;
  private readonly s2MinIntervalMs: number;
  private readonly s2KeyMinIntervalMs: number;
  private readonly crMinIntervalMs: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly timeoutMs: number;
  private readonly lastRequestAt = new Map<SecondSourceRawSource, number>();

  constructor(options?: SecondSourceClientOptions) {
    if (isTestEnvironment() && !options?.fetchFn) {
      throw new Error(
        'Live citation API network calls are disabled in tests; inject a mock fetchFn.'
      );
    }
    this.fetchFn = options?.fetchFn ?? fetch;
    this.sleepFn = options?.sleepFn ?? defaultSleep;
    this.nowMsFn = options?.nowMsFn ?? (() => Date.now());
    // 180 req/min = 1 req per 333.3ms; default 340ms ensures <= 180 req/min
    this.ocMinIntervalMs = options?.openCitationsMinIntervalMs ?? 340;
    this.s2MinIntervalMs = options?.semanticScholarMinIntervalMs ?? 1050;
    this.s2KeyMinIntervalMs = options?.semanticScholarKeyMinIntervalMs ?? 150;
    this.crMinIntervalMs = options?.crossrefMinIntervalMs ?? 150;
    this.maxRetries = options?.maxRetries ?? 4;
    this.baseBackoffMs = options?.baseBackoffMs ?? 1000;
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  private async pace(source: SecondSourceRawSource, minIntervalMs: number): Promise<void> {
    if (minIntervalMs <= 0) return;
    const prev = this.lastRequestAt.get(source);
    const now = this.nowMsFn();
    if (prev !== undefined) {
      const elapsed = now - prev;
      if (elapsed < minIntervalMs) {
        await this.sleepFn(minIntervalMs - elapsed);
      }
    }
    this.lastRequestAt.set(source, this.nowMsFn());
  }

  private async fetchWithBackoff(params: {
    readonly source: SecondSourceRawSource;
    readonly direction: SecondSourceRawDirection;
    readonly url: string;
    readonly init: RequestInit;
    readonly minIntervalMs: number;
  }): Promise<RawHttpFetchResult> {
    let attempt = 0;
    while (true) {
      await this.pace(params.source, params.minIntervalMs);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await this.fetchFn(params.url, {
          ...params.init,
          signal: params.init.signal ?? controller.signal,
        });
        if ((res.status === 429 || res.status === 503) && attempt < this.maxRetries) {
          const fallbackWait = this.baseBackoffMs * Math.pow(2, attempt);
          const waitMs = parseRetryAfterMs(res.headers.get('retry-after'), fallbackWait);
          attempt += 1;
          await this.sleepFn(waitMs);
          continue;
        }
        const rawText = await res.text();
        let parsedJson: unknown = null;
        try {
          parsedJson = rawText ? JSON.parse(rawText) : null;
        } catch {
          parsedJson = null;
        }
        return {
          source: params.source,
          direction: params.direction,
          requestUrl: params.url,
          httpStatus: res.status,
          rawBodyJson: rawText || JSON.stringify({ status: res.status }),
          parsedJson,
          ...(res.ok ? {} : { error: `${params.source} HTTP ${res.status}` }),
        };
      } catch (err) {
        if (attempt < this.maxRetries) {
          const waitMs = this.baseBackoffMs * Math.pow(2, attempt);
          attempt += 1;
          await this.sleepFn(waitMs);
          continue;
        }
        const msg = err instanceof Error ? err.message : String(err);
        return {
          source: params.source,
          direction: params.direction,
          requestUrl: params.url,
          httpStatus: 0,
          rawBodyJson: JSON.stringify({ error: msg }),
          parsedJson: null,
          error: msg,
        };
      } finally {
        clearTimeout(timer);
      }
    }
  }

  async fetchOpenCitationsEdges(params: {
    readonly seedDoi: string;
    readonly direction: SnowballDirection;
    readonly accessToken?: string | null;
  }): Promise<RawHttpFetchResult> {
    const doiNorm = normalizeDoi(params.seedDoi) ?? params.seedDoi.trim();
    const endpoint = params.direction === 'BACKWARD' ? 'references' : 'citations';
    const url = `${OPENCITATIONS_BASE}/${endpoint}/doi:${encodeURIComponent(doiNorm)}`;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (params.accessToken?.trim()) {
      headers.authorization = params.accessToken.trim();
    }
    return this.fetchWithBackoff({
      source: 'OPENCITATIONS',
      direction: params.direction,
      url,
      init: { method: 'GET', headers },
      minIntervalMs: this.ocMinIntervalMs,
    });
  }

  async fetchSemanticScholarEdges(params: {
    readonly seedDoi: string;
    readonly direction: SnowballDirection;
    readonly apiKey?: string | null;
  }): Promise<ReadonlyArray<RawHttpFetchResult>> {
    const doiNorm = normalizeDoi(params.seedDoi) ?? params.seedDoi.trim();
    const endpoint = params.direction === 'BACKWARD' ? 'references' : 'citations';
    const headers: Record<string, string> = { Accept: 'application/json' };
    const hasKey = Boolean(params.apiKey?.trim());
    if (hasKey) headers['x-api-key'] = params.apiKey!.trim();
    const minIntervalMs = hasKey ? this.s2KeyMinIntervalMs : this.s2MinIntervalMs;

    const results: RawHttpFetchResult[] = [];
    let offset: number | null = 0;
    let pages = 0;
    while (offset !== null && pages < 20) {
      pages += 1;
      const url = `${SEMANTIC_SCHOLAR_BASE}/paper/DOI:${encodeURIComponent(doiNorm)}/${endpoint}?fields=${encodeURIComponent(S2_FIELDS)}&limit=1000&offset=${offset}`;
      const res = await this.fetchWithBackoff({
        source: 'SEMANTIC_SCHOLAR',
        direction: params.direction,
        url,
        init: { method: 'GET', headers },
        minIntervalMs,
      });
      results.push(res);
      const nextVal =
        res.parsedJson && typeof res.parsedJson === 'object'
          ? (res.parsedJson as Record<string, unknown>).next
          : undefined;
      offset = typeof nextVal === 'number' && Number.isFinite(nextVal) ? nextVal : null;
    }
    return results;
  }

  async fetchSemanticScholarBatchMetadata(params: {
    readonly dois: ReadonlyArray<string>;
    readonly apiKey?: string | null;
  }): Promise<ReadonlyArray<RawHttpFetchResult>> {
    if (params.dois.length === 0) return [];
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    const hasKey = Boolean(params.apiKey?.trim());
    if (hasKey) headers['x-api-key'] = params.apiKey!.trim();
    const minIntervalMs = hasKey ? this.s2KeyMinIntervalMs : this.s2MinIntervalMs;
    const url = `${SEMANTIC_SCHOLAR_BASE}/paper/batch?fields=${encodeURIComponent(S2_FIELDS)}`;

    const results: RawHttpFetchResult[] = [];
    for (let i = 0; i < params.dois.length; i += 100) {
      const chunk = params.dois.slice(i, i + 100).map((d) => `DOI:${d}`);
      const res = await this.fetchWithBackoff({
        source: 'SEMANTIC_SCHOLAR',
        direction: 'METADATA',
        url,
        init: { method: 'POST', headers, body: JSON.stringify({ ids: chunk }) },
        minIntervalMs,
      });
      results.push(res);
    }
    return results;
  }

  async fetchCrossrefWork(params: {
    readonly doi: string;
    readonly contactEmail?: string | null;
  }): Promise<RawHttpFetchResult> {
    const doiNorm = normalizeDoi(params.doi) ?? params.doi.trim();
    const email = params.contactEmail?.trim() ?? '';
    const query = email ? `?mailto=${encodeURIComponent(email)}` : '';
    const url = `${CROSSREF_BASE}/${encodeURIComponent(doiNorm)}${query}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': email ? `SLR-Magic/2.0 (mailto:${email})` : 'SLR-Magic/2.0',
    };
    return this.fetchWithBackoff({
      source: 'CROSSREF',
      direction: 'METADATA',
      url,
      init: { method: 'GET', headers },
      minIntervalMs: this.crMinIntervalMs,
    });
  }

  async fetchOpenAlexEdges(params: {
    readonly seedDoi: string;
    readonly direction: SnowballDirection;
    readonly contactEmail?: string | null;
  }): Promise<ReadonlyArray<RawHttpFetchResult>> {
    return fetchOpenAlexEdgesHelper({
      seedDoi: params.seedDoi,
      direction: params.direction,
      contactEmail: params.contactEmail,
      minIntervalMs: this.crMinIntervalMs,
      fetchWithBackoff: (req) => this.fetchWithBackoff(req),
    });
  }
}
