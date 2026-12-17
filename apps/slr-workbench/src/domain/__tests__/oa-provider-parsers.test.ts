import { describe, expect, it } from 'vitest';
import {
  buildArxivPdfUrl,
  extractArxivIdFromDoiOrText,
  parseEuropePmcOaResponse,
  parseOpenAlexOaResponse,
} from '../fulltext/oa-provider-parsers';

describe('oa-provider-parsers', () => {
  it('extracts arXiv IDs and builds canonical PDF URLs', () => {
    expect(extractArxivIdFromDoiOrText(null)).toBeNull();
    expect(extractArxivIdFromDoiOrText('   ')).toBeNull();
    expect(extractArxivIdFromDoiOrText('10.1000/not-arxiv')).toBeNull();
    expect(extractArxivIdFromDoiOrText('10.48550/arXiv.2401.12345')).toBe('2401.12345');
    expect(extractArxivIdFromDoiOrText('arXiv:2401.12345v2')).toBe('2401.12345v2');
    expect(extractArxivIdFromDoiOrText('https://arxiv.org/abs/2311.09876')).toBe('2311.09876');
    expect(buildArxivPdfUrl('arXiv:2401.12345v2')).toBe('https://arxiv.org/pdf/2401.12345v2.pdf');
  });

  it('parses OpenAlex OA responses cleanly', () => {
    expect(parseOpenAlexOaResponse(null)).toEqual({
      isOpenAccess: false,
      pdfUrl: null,
      landingUrl: null,
      license: null,
    });
    expect(parseOpenAlexOaResponse({})).toEqual({
      isOpenAccess: false,
      pdfUrl: null,
      landingUrl: null,
      license: null,
    });

    expect(
      parseOpenAlexOaResponse({
        open_access: { is_oa: true, oa_url: 'https://example.org/oa' },
        best_oa_location: {
          pdf_url: ' https://example.org/paper.pdf ',
          landing_page_url: 'https://example.org/landing',
          license: 'cc-by',
        },
      })
    ).toEqual({
      isOpenAccess: true,
      pdfUrl: 'https://example.org/paper.pdf',
      landingUrl: 'https://example.org/landing',
      license: 'cc-by',
    });

    expect(
      parseOpenAlexOaResponse({
        open_access: { is_oa: true, oa_url: 'https://example.org/oa' },
        best_oa_location: {},
      })
    ).toEqual({
      isOpenAccess: true,
      pdfUrl: null,
      landingUrl: 'https://example.org/oa',
      license: null,
    });
  });

  it('parses Europe PMC OA responses cleanly', () => {
    expect(parseEuropePmcOaResponse(null)).toEqual({
      isOpenAccess: false,
      pdfUrl: null,
      pmcid: null,
    });
    expect(parseEuropePmcOaResponse({})).toEqual({
      isOpenAccess: false,
      pdfUrl: null,
      pmcid: null,
    });
    expect(parseEuropePmcOaResponse({ resultList: {} })).toEqual({
      isOpenAccess: false,
      pdfUrl: null,
      pmcid: null,
    });
    expect(parseEuropePmcOaResponse({ resultList: { result: [] } })).toEqual({
      isOpenAccess: false,
      pdfUrl: null,
      pmcid: null,
    });
    expect(parseEuropePmcOaResponse({ resultList: { result: [{}] } })).toEqual({
      isOpenAccess: false,
      pdfUrl: null,
      pmcid: null,
    });

    expect(
      parseEuropePmcOaResponse({
        resultList: {
          result: [
            {
              pmcid: 'PMC1234567',
              isOpenAccess: 'Y',
              fullTextUrlList: {
                fullTextUrl: [
                  { documentStyle: 'html', url: 'https://europepmc.org/html' },
                  { documentStyle: 'pdf', url: 'https://europepmc.org/paper.pdf' },
                ],
              },
            },
          ],
        },
      })
    ).toEqual({
      isOpenAccess: true,
      pdfUrl: 'https://europepmc.org/paper.pdf',
      pmcid: 'PMC1234567',
    });

    expect(
      parseEuropePmcOaResponse({
        resultList: {
          result: [{ pmcid: 'PMC7654321', inEPMC: 'Y' }],
        },
      })
    ).toEqual({
      isOpenAccess: true,
      pdfUrl: 'https://europepmc.org/backend/ptpmcrender.fcgi?accid=PMC7654321&blobtype=pdf',
      pmcid: 'PMC7654321',
    });
  });
});
