import type {
  PdfishClientPort,
  SecondSourceClientPort,
  UnpaywallClientPort,
  UnpaywallLookupOutcome,
} from '@/application/ports';
import { HttpSecondSourceClient } from './citations/second-source-client';
import type { DatabaseHandle } from './db/connection';
import { HttpPdfishClient } from './pdfish/pdfish-client';
import { MultiSourceOaClient } from './oa/multi-source-oa-client';
import { CachingUnpaywallClient } from './unpaywall/unpaywall-client';

class FallbackOaUnpaywallClient implements UnpaywallClientPort {
  private readonly prefetchedPdfs = new Map<string, Buffer>();

  constructor(
    private readonly primary: CachingUnpaywallClient,
    private readonly oaFallback: MultiSourceOaClient
  ) {}

  isDoiCachedAsClosed(doi: string): boolean {
    return this.primary.isDoiCachedAsClosed(doi);
  }

  async downloadOpenAccessPdf(url: string): Promise<Buffer> {
    const cached = this.prefetchedPdfs.get(url);
    if (cached) {
      this.prefetchedPdfs.delete(url);
      return cached;
    }
    return this.primary.downloadOpenAccessPdf(url);
  }

  async lookupOpenAccessByDoi(params: {
    readonly doi: string;
    readonly contactEmail: string;
  }): Promise<UnpaywallLookupOutcome> {
    const res = await this.primary.lookupOpenAccessByDoi(params);
    if (res.isOpenAccess && res.pdfUrl) return res;
    try {
      const oaClient = params.contactEmail
        ? new MultiSourceOaClient({ contactEmail: params.contactEmail })
        : this.oaFallback;
      const oa = await oaClient.acquireOfficialOaPdf({ doi: params.doi });
      if (oa.ok && oa.pdfUrl) {
        if (oa.bytes) {
          if (this.prefetchedPdfs.size >= 32) {
            const firstKey = this.prefetchedPdfs.keys().next().value;
            if (firstKey) this.prefetchedPdfs.delete(firstKey);
          }
          this.prefetchedPdfs.set(oa.pdfUrl, oa.bytes);
        }
        return {
          ...res,
          isOpenAccess: true,
          oaStatus: 'OA_PDF',
          status: 'SUCCESS',
          oaUrl: oa.pdfUrl,
          pdfUrl: oa.pdfUrl,
          chosenLocation: { hostType: oa.provider ?? 'repository' },
        };
      }
    } catch {
      // keep primary outcome
    }
    return res;
  }
}

export async function resolveExternalClients(params: {
  readonly sqlite: DatabaseHandle['sqlite'];
  readonly isTestOrMemory: boolean;
  readonly unpaywallClient?: UnpaywallClientPort;
  readonly pdfishClient?: PdfishClientPort;
  readonly secondSourceClient?: SecondSourceClientPort;
}): Promise<{
  readonly unpaywallClient: UnpaywallClientPort;
  readonly pdfishClient: PdfishClientPort;
  readonly secondSourceClient: SecondSourceClientPort;
}> {
  const unpaywallClient =
    params.unpaywallClient ??
    (process.env.SLR_E2E === '1'
      ? new (await import('@/test-support/retrieval/simulated-unpaywall-client')).SimulatedUnpaywallClient(
          params.sqlite
        )
      : params.isTestOrMemory
        ? new CachingUnpaywallClient(params.sqlite)
        : new FallbackOaUnpaywallClient(
            new CachingUnpaywallClient(params.sqlite),
            new MultiSourceOaClient()
          ));

  const pdfishClient =
    params.pdfishClient ??
    (process.env.SLR_E2E === '1'
      ? new (await import('@/test-support/retrieval/simulated-pdfish-client')).SimulatedPdfishClient()
      : new HttpPdfishClient());

  const secondSourceClient =
    params.secondSourceClient ??
    (process.env.SLR_E2E === '1' || params.isTestOrMemory
      ? new (await import('@/test-support/snowball/simulated-second-source-client')).SimulatedSecondSourceClient()
      : new HttpSecondSourceClient());

  return { unpaywallClient, pdfishClient, secondSourceClient };
}
