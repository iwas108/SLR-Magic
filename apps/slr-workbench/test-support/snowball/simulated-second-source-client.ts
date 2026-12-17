import type {
  RawHttpFetchResult,
  SecondSourceClientPort,
} from '@/application/ports/second-source-ports';
import type { SnowballDirection } from '@/domain/snowballing/types';

export class SimulatedSecondSourceClient implements SecondSourceClientPort {
  async fetchOpenCitationsEdges(params: {
    readonly seedDoi: string;
    readonly direction: SnowballDirection;
  }): Promise<RawHttpFetchResult> {
    const isBack = params.direction === 'BACKWARD';
    const body = isBack
      ? [{ cited: 'doi:10.1109/oc.back.2024.01', creation: '2024' }]
      : [{ citing: 'doi:10.1109/oc.fwd.2026.01', creation: '2026' }];
    return {
      source: 'OPENCITATIONS',
      direction: params.direction,
      requestUrl: `https://api.opencitations.net/index/v2/${isBack ? 'references' : 'citations'}/doi:${encodeURIComponent(params.seedDoi)}`,
      httpStatus: 200,
      rawBodyJson: JSON.stringify(body),
      parsedJson: body,
    };
  }

  async fetchSemanticScholarEdges(params: {
    readonly seedDoi: string;
    readonly direction: SnowballDirection;
  }): Promise<ReadonlyArray<RawHttpFetchResult>> {
    const isBack = params.direction === 'BACKWARD';
    const key = isBack ? 'citedPaper' : 'citingPaper';
    const body = {
      data: [
        {
          [key]: {
            externalIds: {
              DOI: isBack ? '10.1109/s2.back.2023.01' : '10.1109/s2.fwd.2026.02',
            },
            title: isBack
              ? 'Simulated S2 Backward Digital Twin Paper'
              : 'Simulated S2 Forward Digital Twin Paper',
            authors: [{ name: 'Alice Researcher' }],
            year: isBack ? 2023 : 2026,
            venue: 'IEEE IoT Journal',
            abstract: 'Simulated Semantic Scholar abstract on edge digital twins.',
            publicationTypes: ['JournalArticle'],
          },
        },
      ],
    };
    return [
      {
        source: 'SEMANTIC_SCHOLAR',
        direction: params.direction,
        requestUrl: `https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(params.seedDoi)}/${isBack ? 'references' : 'citations'}`,
        httpStatus: 200,
        rawBodyJson: JSON.stringify(body),
        parsedJson: body,
      },
    ];
  }

  async fetchSemanticScholarBatchMetadata(params: {
    readonly dois: ReadonlyArray<string>;
  }): Promise<ReadonlyArray<RawHttpFetchResult>> {
    const rows = params.dois.map((doi) => ({
      externalIds: { DOI: doi },
      title: `Simulated Metadata for ${doi}`,
      authors: [{ name: 'Bob Author' }],
      year: 2025,
      venue: 'Sensors',
      abstract: `Simulated abstract for ${doi}.`,
      publicationTypes: ['JournalArticle'],
    }));
    return [
      {
        source: 'SEMANTIC_SCHOLAR',
        direction: 'METADATA',
        requestUrl: 'https://api.semanticscholar.org/graph/v1/paper/batch',
        httpStatus: 200,
        rawBodyJson: JSON.stringify(rows),
        parsedJson: rows,
      },
    ];
  }

  async fetchCrossrefWork(params: {
    readonly doi: string;
  }): Promise<RawHttpFetchResult> {
    const body = {
      message: {
        DOI: params.doi,
        title: [`Crossref Fallback Title for ${params.doi}`],
        author: [{ family: 'Smith', given: 'Jane' }],
        issued: { 'date-parts': [[2024]] },
        'container-title': ['Proceedings of Edge AI'],
        type: 'proceedings-article',
        language: 'en',
      },
    };
    return {
      source: 'CROSSREF',
      direction: 'METADATA',
      requestUrl: `https://api.crossref.org/works/${encodeURIComponent(params.doi)}`,
      httpStatus: 200,
      rawBodyJson: JSON.stringify(body),
      parsedJson: body,
    };
  }
}
