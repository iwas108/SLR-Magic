import crypto from 'node:crypto';
import {
  PDFISH_MAX_FILE_SIZE_MB,
  isPdfHeaderValid,
} from '@slr-magic/contracts';
import type { UnpaywallClientPort } from '@/application/ports';
import type { OaProviderName } from '@/domain/fulltext/acquisition-hierarchy';
import {
  buildArxivPdfUrl,
  extractArxivIdFromDoiOrText,
  parseEuropePmcOaResponse,
  parseOpenAlexOaResponse,
} from '@/domain/fulltext/oa-provider-parsers';
import { normalizeDoi } from '@/domain/identification/normalizer';
import { isTestEnvironment } from '../db/connection';
import { readResponseBytesWithCap } from '../http/stream-byte-cap';

export interface MultiSourceOaResult {
  readonly ok: boolean;
  readonly provider: OaProviderName | null;
  readonly pdfUrl: string | null;
  readonly bytes: Buffer | null;
  readonly sha256: string | null;
  readonly error?: string;
}

export interface MultiSourceOaClientOptions {
  readonly fetchFn?: typeof fetch;
  readonly unpaywallClient?: UnpaywallClientPort;
  readonly contactEmail?: string;
  readonly timeoutMs?: number;
  readonly maxFileSizeMb?: number;
}

export class MultiSourceOaClient {
  private readonly fetchFn: typeof fetch;
  private readonly unpaywallClient?: UnpaywallClientPort;
  private readonly contactEmail: string;
  private readonly timeoutMs: number;
  private readonly maxBytes: number;

  constructor(options?: MultiSourceOaClientOptions) {
    if (isTestEnvironment() && !options?.fetchFn) {
      throw new Error(
        'Live OA HTTP requests are disabled in tests; inject a mock fetchFn.'
      );
    }
    this.fetchFn = options?.fetchFn ?? fetch;
    this.unpaywallClient = options?.unpaywallClient;
    this.contactEmail = options?.contactEmail?.trim() ?? '';
    this.timeoutMs = options?.timeoutMs ?? 20_000;
    const clampedMb = Math.min(
      Math.max(1, options?.maxFileSizeMb ?? 100),
      PDFISH_MAX_FILE_SIZE_MB
    );
    this.maxBytes = clampedMb * 1024 * 1024;
  }

  private async fetchWithTimeout(url: string, accept: string): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchFn(url, {
        method: 'GET',
        headers: {
          Accept: accept,
          'User-Agent': this.contactEmail
            ? `SLR-Magic/2.0 (mailto:${this.contactEmail})`
            : 'SLR-Magic/2.0',
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async downloadVerifiedPdf(
    provider: OaProviderName,
    pdfUrl: string
  ): Promise<MultiSourceOaResult> {
    try {
      const res = await this.fetchWithTimeout(pdfUrl, 'application/pdf');
      if (!res.ok) {
        return {
          ok: false,
          provider,
          pdfUrl,
          bytes: null,
          sha256: null,
          error: `${provider} PDF HTTP ${res.status}`,
        };
      }
      const bytes = await readResponseBytesWithCap(res, this.maxBytes, `${provider} PDF`);
      if (!isPdfHeaderValid(bytes)) {
        return {
          ok: false,
          provider,
          pdfUrl,
          bytes: null,
          sha256: null,
          error: `${provider} response missing %PDF- header.`,
        };
      }
      const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
      return { ok: true, provider, pdfUrl, bytes, sha256 };
    } catch (err) {
      return {
        ok: false,
        provider,
        pdfUrl,
        bytes: null,
        sha256: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async acquireOfficialOaPdf(params: {
    readonly doi?: string | null;
    readonly title?: string | null;
  }): Promise<MultiSourceOaResult> {
    const doiNorm = normalizeDoi(params.doi);

    if (doiNorm && this.unpaywallClient && this.contactEmail.includes('@')) {
      try {
        const upw = await this.unpaywallClient.lookupOpenAccessByDoi({
          doi: doiNorm,
          contactEmail: this.contactEmail,
        });
        if (upw.isOpenAccess && upw.pdfUrl) {
          const downloaded = await this.downloadVerifiedPdf('UNPAYWALL', upw.pdfUrl);
          if (downloaded.ok) return downloaded;
        }
      } catch {
        // Fall through to OpenAlex OA
      }
    }

    if (doiNorm) {
      try {
        const oaUrl = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doiNorm)}`;
        const res = await this.fetchWithTimeout(oaUrl, 'application/json');
        if (res.ok) {
          const parsed = parseOpenAlexOaResponse(await res.json());
          if (parsed.isOpenAccess && parsed.pdfUrl) {
            const downloaded = await this.downloadVerifiedPdf('OPENALEX_OA', parsed.pdfUrl);
            if (downloaded.ok) return downloaded;
          }
        }
      } catch {
        // Fall through to Europe PMC
      }
    }

    if (doiNorm) {
      try {
        const epmcUrl = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:${encodeURIComponent(doiNorm)}&format=json&resultType=core`;
        const res = await this.fetchWithTimeout(epmcUrl, 'application/json');
        if (res.ok) {
          const parsed = parseEuropePmcOaResponse(await res.json());
          if (parsed.isOpenAccess && parsed.pdfUrl) {
            const downloaded = await this.downloadVerifiedPdf('EUROPE_PMC', parsed.pdfUrl);
            if (downloaded.ok) return downloaded;
          }
        }
      } catch {
        // Fall through to arXiv
      }
    }

    const arxivId =
      extractArxivIdFromDoiOrText(params.doi) ??
      extractArxivIdFromDoiOrText(params.title);
    if (arxivId) {
      const arxivPdfUrl = buildArxivPdfUrl(arxivId);
      const downloaded = await this.downloadVerifiedPdf('ARXIV', arxivPdfUrl);
      if (downloaded.ok) return downloaded;
      return downloaded;
    }

    return {
      ok: false,
      provider: null,
      pdfUrl: null,
      bytes: null,
      sha256: null,
      error: 'No verified official Open Access PDF found across Unpaywall, OpenAlex OA, Europe PMC, or arXiv.',
    };
  }
}
