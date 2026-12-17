import type Database from 'better-sqlite3';
import type {
  UnpaywallClientPort,
  UnpaywallLookupOutcome,
} from '@/application/ports';
import {
  selectOaLocations,
  type RawUnpaywallApiResponse,
} from '@/domain/fulltext/unpaywall-location-selection';

const MAX_PDF_DOWNLOAD_BYTES = 100 * 1024 * 1024; // 100 MB limit
const DOWNLOAD_TIMEOUT_MS = 60_000; // 60s timeout

export class CachingUnpaywallClient implements UnpaywallClientPort {
  private readonly memoryCache = new Map<string, UnpaywallLookupOutcome>();

  constructor(
    private readonly sqlite?: Database.Database,
    private readonly baseUrl?: string
  ) {}

  isDoiCachedAsClosed(doi: string): boolean {
    const doiNorm = doi.trim().toLowerCase();
    for (const [key, outcome] of this.memoryCache.entries()) {
      if (key.startsWith(`${doiNorm}::`) && !outcome.isOpenAccess) return true;
    }
    if (this.sqlite) {
      try {
        const row = this.sqlite
          .prepare('SELECT is_oa, response_json FROM unpaywall_cache WHERE doi = ?')
          .get(doiNorm) as { is_oa: number; response_json: string | null } | undefined;
        if (row?.response_json) {
          const parsed = JSON.parse(row.response_json);
          if (parsed.oa_locations && parsed.oa_locations.length > 0) {
            return selectOaLocations(parsed).oaStatus === 'CLOSED';
          }
        }
        return false;
      } catch { /* Table may not exist */ }
    }
    return false;
  }

  async lookupOpenAccessByDoi(params: {
    readonly doi: string;
    readonly contactEmail: string;
  }): Promise<UnpaywallLookupOutcome> {
    const doiNorm = params.doi.trim().toLowerCase();
    const email = params.contactEmail.trim();
    if (!email || !email.includes('@')) {
      throw new Error(
        'A contact e-mail is required by Unpaywall. Configure Unpaywall in Settings before running OA lookups.'
      );
    }

    const cacheKey = `${doiNorm}::${email}`;
    const inMem = this.memoryCache.get(cacheKey);
    if (inMem) return inMem;

    if (this.sqlite) {
      const cached = this.checkSqliteCache(doiNorm);
      if (cached) {
        this.memoryCache.set(cacheKey, cached);
        return cached;
      }
    }

    const outcome = await this.fetchUnpaywallOutcome(doiNorm, email);
    if (outcome.status !== 'ERROR') {
      this.memoryCache.set(cacheKey, outcome);
      if (outcome.status === 'NOT_FOUND') {
        this.writeSqliteCache(doiNorm, outcome);
      }
    }
    return outcome;
  }

  private checkSqliteCache(doiNorm: string): UnpaywallLookupOutcome | null {
    if (!this.sqlite) return null;
    try {
      const row = this.sqlite
        .prepare('SELECT is_oa, oa_url, response_json FROM unpaywall_cache WHERE doi = ?')
        .get(doiNorm) as { is_oa: number; oa_url: string | null; response_json: string | null } | undefined;
      if (!row) return null;

      if (row.response_json) {
        try {
          const parsed = JSON.parse(row.response_json) as RawUnpaywallApiResponse;
          if (parsed.oa_locations && parsed.oa_locations.length > 0) {
            const reevaluated = selectOaLocations(parsed);
            return this.buildOutcomeFromSelection(reevaluated);
          }
        } catch { /* ignore parse error */ }
      }
      if (row.is_oa === 1 && row.oa_url) {
        return {
          isOpenAccess: true,
          oaUrl: row.oa_url,
          pdfUrl: row.oa_url,
          landingUrl: null,
          oaStatus: 'OA_PDF',
          fullTextPages: null,
          status: 'SUCCESS',
          httpStatus: 200,
          reason: `Open-access location found (cached): ${row.oa_url}`,
        };
      }
      return null;
    } catch { return null; }
  }

  private buildOutcomeFromSelection(
    selection: ReturnType<typeof selectOaLocations>
  ): UnpaywallLookupOutcome {
    return {
      isOpenAccess: selection.isOpenAccess,
      oaUrl: selection.chosenCandidate?.urlForPdf ?? selection.landingUrl ?? selection.preprintUrl ?? null,
      pdfUrl: selection.chosenCandidate?.urlForPdf ?? null,
      landingUrl: selection.landingUrl,
      preprintUrl: selection.preprintUrl,
      oaStatus: selection.oaStatus,
      fullTextPages: null,
      status: selection.isOpenAccess ? 'SUCCESS' : 'PAYWALLED',
      httpStatus: 200,
      reason: selection.reason,
      candidates: selection.candidates.map((c) => ({
        urlForPdf: c.urlForPdf,
        landingUrl: c.landingUrl,
        version: c.version,
        hostType: c.hostType,
        license: c.license,
        priority: c.priority,
      })),
      chosenLocation: selection.chosenCandidate
        ? {
            version: selection.chosenCandidate.version,
            hostType: selection.chosenCandidate.hostType,
            license: selection.chosenCandidate.license,
          }
        : undefined,
    };
  }

  private writeSqliteCache(doiNorm: string, outcome: UnpaywallLookupOutcome): void {
    if (!this.sqlite) return;
    try {
      this.sqlite
        .prepare(
          `INSERT OR REPLACE INTO unpaywall_cache (doi, is_oa, oa_url, response_json, cached_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(
          doiNorm,
          outcome.isOpenAccess ? 1 : 0,
          outcome.oaUrl,
          JSON.stringify(outcome),
          new Date().toISOString()
        );
    } catch { /* Ignore table errors */ }
  }

  private async fetchUnpaywallOutcome(doiNorm: string, email: string): Promise<UnpaywallLookupOutcome> {
    const base = this.baseUrl || process.env.UNPAYWALL_BASE_URL || 'https://api.unpaywall.org';
    const url = `${base}/v2/${encodeURIComponent(doiNorm)}?email=${encodeURIComponent(email)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal });
      if (res.status === 404) {
        return {
          isOpenAccess: false,
          oaUrl: null,
          oaStatus: 'CLOSED',
          fullTextPages: null,
          status: 'NOT_FOUND',
          httpStatus: 404,
          reason: `DOI not found in Unpaywall (404) for DOI ${doiNorm}.`,
        };
      }
      if (!res.ok) {
        return {
          isOpenAccess: false,
          oaUrl: null,
          oaStatus: 'ERROR',
          fullTextPages: null,
          status: 'ERROR',
          httpStatus: res.status,
          reason: `Unpaywall HTTP ${res.status} for DOI ${doiNorm}.`,
        };
      }
      const data = (await res.json()) as RawUnpaywallApiResponse;
      const selection = selectOaLocations(data);
      const outcome = this.buildOutcomeFromSelection(selection);
      if (this.sqlite && outcome.status !== 'ERROR') {
        try {
          this.sqlite
            .prepare(
              `INSERT OR REPLACE INTO unpaywall_cache (doi, is_oa, oa_url, response_json, cached_at)
               VALUES (?, ?, ?, ?, ?)`
            )
            .run(
              doiNorm,
              outcome.isOpenAccess ? 1 : 0,
              outcome.oaUrl,
              JSON.stringify({ ...data, ...outcome }),
              new Date().toISOString()
            );
        } catch { /* ignore */ }
      }
      return outcome;
    } catch (e) {
      return {
        isOpenAccess: false,
        oaUrl: null,
        oaStatus: 'ERROR',
        fullTextPages: null,
        status: 'ERROR',
        reason: e instanceof Error ? e.message : 'Network error during Unpaywall lookup.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async downloadOpenAccessPdf(url: string): Promise<Buffer> {
    if (!url || typeof url !== 'string') throw new Error('Valid URL is required to download PDF');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);

    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`Failed to download PDF from ${url}: HTTP ${res.status}`);

      const cl = res.headers.get('content-length');
      if (cl) {
        const declared = parseInt(cl, 10);
        if (!isNaN(declared) && declared > MAX_PDF_DOWNLOAD_BYTES) {
          throw new Error(`PDF exceeds 100 MB limit (${declared} bytes)`);
        }
      }

      const bytes = await this.readBoundedStream(res, url);
      if (
        bytes.length < 5 ||
        bytes[0] !== 0x25 ||
        bytes[1] !== 0x50 ||
        bytes[2] !== 0x44 ||
        bytes[3] !== 0x46 ||
        bytes[4] !== 0x2d
      ) {
        throw new Error('Downloaded content is not a valid PDF (missing %PDF- header)');
      }
      return bytes;
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))) {
        throw new Error(`PDF download timed out after 60s from ${url}`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  private async readBoundedStream(res: Response, url: string): Promise<Buffer> {
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.length;
          if (total > MAX_PDF_DOWNLOAD_BYTES) {
            await reader.cancel().catch(() => {});
            throw new Error(`PDF exceeds 100 MB limit from ${url}`);
          }
          chunks.push(value);
        }
      }
      return Buffer.concat(chunks);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_PDF_DOWNLOAD_BYTES) throw new Error(`PDF exceeds 100 MB limit from ${url}`);
    return buf;
  }
}
