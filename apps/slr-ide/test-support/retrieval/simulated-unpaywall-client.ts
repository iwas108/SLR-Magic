import type Database from 'better-sqlite3';
import type {
  UnpaywallClientPort,
  UnpaywallLookupOutcome,
} from '@/application/ports';
import {
  selectOaLocations,
  type RawUnpaywallApiResponse,
} from '@/domain/fulltext/unpaywall-location-selection';

export class SimulatedUnpaywallClient implements UnpaywallClientPort {
  private readonly memoryCache = new Map<string, UnpaywallLookupOutcome>();
  private readonly customFixtures = new Map<string, RawUnpaywallApiResponse>();
  private readonly customDownloads = new Map<string, Buffer | Error>();

  constructor(private readonly sqlite?: Database.Database) {}

  setCustomFixture(doi: string, fixture: RawUnpaywallApiResponse): void {
    this.customFixtures.set(doi.trim().toLowerCase(), fixture);
  }

  setCustomDownload(url: string, res: Buffer | Error): void {
    this.customDownloads.set(url.trim(), res);
  }

  isDoiCachedAsClosed(doi: string): boolean {
    const doiNorm = doi.trim().toLowerCase();
    const inMem = this.memoryCache.get(doiNorm);
    if (inMem && !inMem.isOpenAccess) return true;
    if (this.sqlite) {
      try {
        const row = this.sqlite
          .prepare('SELECT is_oa, response_json FROM unpaywall_cache WHERE doi = ?')
          .get(doiNorm) as { is_oa: number; response_json?: string } | undefined;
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

    if (this.isDoiCachedAsClosed(doiNorm)) {
      return {
        isOpenAccess: false,
        oaUrl: null,
        pdfUrl: null,
        landingUrl: null,
        oaStatus: 'CLOSED',
        fullTextPages: null,
        status: 'PAYWALLED',
        reason: 'No open-access copy available in Unpaywall (cached).',
      };
    }

    if (doiNorm.includes('error')) {
      return {
        isOpenAccess: false,
        oaUrl: null,
        pdfUrl: null,
        landingUrl: null,
        oaStatus: 'ERROR',
        fullTextPages: null,
        status: 'ERROR',
        httpStatus: 500,
        reason: 'Simulated Unpaywall API error (HTTP 500).',
      };
    }

    let rawData: RawUnpaywallApiResponse;
    if (this.customFixtures.has(doiNorm)) {
      rawData = this.customFixtures.get(doiNorm)!;
    } else if (doiNorm === '10.1038/s41467-024-48133-3' || doiNorm.includes('pmc-fallback')) {
      rawData = {
        doi: doiNorm,
        is_oa: true,
        best_oa_location: {
          url: 'https://www.nature.com/articles/s41467-024-48133-3',
          url_for_landing_page: 'https://www.nature.com/articles/s41467-024-48133-3',
          url_for_pdf: null,
          version: 'publishedVersion',
          host_type: 'publisher',
        },
        oa_locations: [
          {
            url: 'https://www.nature.com/articles/s41467-024-48133-3',
            url_for_landing_page: 'https://www.nature.com/articles/s41467-024-48133-3',
            url_for_pdf: null,
            version: 'publishedVersion',
            host_type: 'publisher',
          },
          {
            url: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11111111/',
            url_for_landing_page: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11111111/',
            url_for_pdf: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11111111/pdf/41467_2024_Article_48133.pdf',
            version: 'publishedVersion',
            host_type: 'repository',
            license: 'cc-by',
          },
        ],
      };
    } else if (doiNorm.includes('preprint')) {
      rawData = {
        doi: doiNorm,
        is_oa: true,
        best_oa_location: {
          url_for_pdf: 'https://biorxiv.org/content/early/2026/01/01/preprint.pdf',
          version: 'submittedVersion',
          host_type: 'repository',
        },
        oa_locations: [
          {
            url_for_pdf: 'https://biorxiv.org/content/early/2026/01/01/preprint.pdf',
            version: 'submittedVersion',
            host_type: 'repository',
          },
        ],
      };
    } else if (doiNorm.includes('html-fallback')) {
      rawData = {
        doi: doiNorm,
        is_oa: true,
        oa_locations: [
          {
            url_for_pdf: 'https://publisher.blocked.org/article.pdf',
            version: 'publishedVersion',
            host_type: 'publisher',
          },
          {
            url_for_pdf: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2222222/article.pdf',
            version: 'publishedVersion',
            host_type: 'repository',
            license: 'cc-by',
          },
        ],
      };
    } else if (doiNorm.includes('html-only')) {
      rawData = {
        doi: doiNorm,
        is_oa: true,
        oa_locations: [
          {
            url_for_pdf: 'https://publisher.blocked.org/article-only.pdf',
            version: 'publishedVersion',
            host_type: 'publisher',
          },
        ],
      };
    } else if (doiNorm.includes('landing')) {
      const landingUrl = `https://oa.example.org/landing/${encodeURIComponent(doiNorm)}`;
      rawData = {
        doi: doiNorm,
        is_oa: true,
        best_oa_location: { url_for_landing_page: landingUrl, version: 'publishedVersion' },
      };
    } else if (doiNorm.includes('closed') || doiNorm.includes('paywall')) {
      rawData = { doi: doiNorm, is_oa: false };
    } else {
      const pdfUrl = `https://oa.example.org/pdf/${encodeURIComponent(doiNorm)}.pdf`;
      rawData = {
        doi: doiNorm,
        is_oa: true,
        best_oa_location: { url_for_pdf: pdfUrl, version: 'publishedVersion', host_type: 'publisher' },
      };
    }

    const selection = selectOaLocations(rawData);
    const outcome: UnpaywallLookupOutcome = {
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

    this.memoryCache.set(doiNorm, outcome);
    if (this.sqlite) {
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
            JSON.stringify({ ...rawData, ...outcome }),
            new Date().toISOString()
          );
      } catch { /* ignore */ }
    }

    return outcome;
  }

  async downloadOpenAccessPdf(url: string): Promise<Buffer> {
    if (this.customDownloads.has(url)) {
      const res = this.customDownloads.get(url)!;
      if (res instanceof Error) throw res;
      return res;
    }
    if (url.includes('blocked') || url.includes('return-html')) {
      return Buffer.from('<!DOCTYPE html><html><body>Blocked scripted download</body></html>');
    }
    return Buffer.from(
      `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj\n4 0 obj\n<< /Length 50 >>\nstream\nBT /F1 12 Tf 100 700 Td (Mock OA PDF) Tj ET\nendstream\nendobj\nxref\n0 5\n0000000000 65535 f\n0000000009 00000 n\n0000000058 00000 n\n0000000115 00000 n\n0000000189 00000 n\ntrailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n290\n%%EOF`
    );
  }
}
