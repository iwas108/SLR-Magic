import { describe, expect, it } from 'vitest';
import {
  rankOaPdfCandidates,
  selectOaLocations,
  type RawOaLocation,
  type RawUnpaywallApiResponse,
} from '../fulltext/unpaywall-location-selection';

describe('unpaywall-location-selection', () => {
  it('ranks publishedVersion publisher before repository, before acceptedVersion', () => {
    const locations: RawOaLocation[] = [
      {
        url_for_pdf: 'https://example.org/accepted-repo.pdf',
        url_for_landing_page: 'https://example.org/landing-accepted',
        version: 'acceptedVersion',
        host_type: 'repository',
        license: 'cc-by',
      },
      {
        url_for_pdf: 'https://example.org/accepted-pub.pdf',
        url: 'https://example.org/url-accepted',
        version: 'acceptedVersion',
        host_type: 'publisher',
        license: '', // empty license branch
      },
      {
        url_for_pdf: 'https://example.org/published-repo.pdf',
        version: 'publishedVersion',
        host_type: 'repository',
      },
      {
        url_for_pdf: 'https://example.org/published-pub.pdf',
        version: 'publishedVersion',
        host_type: 'publisher',
      },
      {
        url_for_pdf: 'https://example.org/published-other.pdf',
        version: 'publishedVersion',
        host_type: 'other',
      },
      {
        url_for_pdf: 'https://example.org/accepted-other.pdf',
        version: 'acceptedVersion',
        host_type: 'other',
      },
      {
        url_for_pdf: 'https://example.org/preprint.pdf',
        version: 'submittedVersion',
        host_type: 'repository',
      },
      {
        url_for_pdf: '',
        version: 'publishedVersion',
      },
      {
        url_for_pdf: 'https://example.org/published-pub.pdf', // duplicate URL
        version: 'publishedVersion',
      },
    ];

    const ranked = rankOaPdfCandidates(locations);
    expect(ranked.map((r) => r.urlForPdf)).toEqual([
      'https://example.org/published-pub.pdf',
      'https://example.org/published-repo.pdf',
      'https://example.org/published-other.pdf',
      'https://example.org/accepted-pub.pdf',
      'https://example.org/accepted-repo.pdf',
      'https://example.org/accepted-other.pdf',
    ]);
  });

  it('selects PMC publishedVersion when best_oa_location has null url_for_pdf (DOI 10.1038/s41467-024-48133-3 example)', () => {
    const data: RawUnpaywallApiResponse = {
      doi: '10.1038/s41467-024-48133-3',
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

    const res = selectOaLocations(data);
    expect(res.oaStatus).toBe('OA_PDF');
    expect(res.isOpenAccess).toBe(true);
    expect(res.chosenCandidate?.urlForPdf).toBe(
      'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11111111/pdf/41467_2024_Article_48133.pdf'
    );
    expect(res.chosenCandidate?.hostType).toBe('repository');
    expect(res.chosenCandidate?.version).toBe('publishedVersion');
    expect(res.chosenCandidate?.license).toBe('cc-by');
  });

  it('never auto-attaches a submittedVersion (preprint) and reports OA_PREPRINT_ONLY', () => {
    const data: RawUnpaywallApiResponse = {
      doi: '10.1101/2026.01.01.123456',
      is_oa: true,
      best_oa_location: {
        url_for_pdf: 'https://biorxiv.org/content/early/2026/01/01/123456.full.pdf',
        version: 'submittedVersion',
        host_type: 'repository',
      },
      oa_locations: [
        {
          url_for_pdf: 'https://biorxiv.org/content/early/2026/01/01/123456.full.pdf',
          version: 'submittedVersion',
          host_type: 'repository',
        },
      ],
    };

    const res = selectOaLocations(data);
    expect(res.oaStatus).toBe('OA_PREPRINT_ONLY');
    expect(res.isOpenAccess).toBe(false);
    expect(res.candidates.length).toBe(0);
    expect(res.chosenCandidate).toBeNull();
    expect(res.preprintUrl).toBe('https://biorxiv.org/content/early/2026/01/01/123456.full.pdf');
    expect(res.reason).toContain('Open-access preprint only (submittedVersion)');
  });

  it('handles preprint with only landing page or generic url or empty url or empty version', () => {
    const resLanding = selectOaLocations({
      oa_locations: [{ url_for_landing_page: 'https://biorxiv.org/landing', version: 'submittedVersion' }],
    });
    expect(resLanding.oaStatus).toBe('OA_PREPRINT_ONLY');
    expect(resLanding.preprintUrl).toBe('https://biorxiv.org/landing');

    const resGeneric = selectOaLocations({
      oa_locations: [{ url: 'https://biorxiv.org/generic', version: 'preprint' }],
    });
    expect(resGeneric.oaStatus).toBe('OA_PREPRINT_ONLY');
    expect(resGeneric.preprintUrl).toBe('https://biorxiv.org/generic');

    const resEmpty = selectOaLocations({
      oa_locations: [
        { version: 'submittedVersion' },
        { url: 'https://example.org/fallback-landing' },
      ],
    });
    expect(resEmpty.oaStatus).toBe('OA_LANDING_ONLY');
    expect(resEmpty.landingUrl).toBe('https://example.org/fallback-landing');
  });

  it('reports OA_LANDING_ONLY when only landing page is available', () => {
    const dataLanding: RawUnpaywallApiResponse = {
      doi: '10.1000/landing-only',
      is_oa: true,
      best_oa_location: {
        url_for_landing_page: 'https://publisher.com/article/landing',
        version: 'publishedVersion',
      },
    };

    const resLanding = selectOaLocations(dataLanding);
    expect(resLanding.oaStatus).toBe('OA_LANDING_ONLY');
    expect(resLanding.isOpenAccess).toBe(false);
    expect(resLanding.landingUrl).toBe('https://publisher.com/article/landing');

    const dataUrl: RawUnpaywallApiResponse = {
      doi: '10.1000/url-only',
      best_oa_location: {
        url: 'https://publisher.com/article/url',
        version: 'publishedVersion',
      },
    };
    const resUrl = selectOaLocations(dataUrl);
    expect(resUrl.oaStatus).toBe('OA_LANDING_ONLY');
    expect(resUrl.landingUrl).toBe('https://publisher.com/article/url');

    const resEmptyLocation = selectOaLocations({
      oa_locations: [{}, { url: 'https://example.org/second-landing' }],
    });
    expect(resEmptyLocation.oaStatus).toBe('OA_LANDING_ONLY');
    expect(resEmptyLocation.landingUrl).toBe('https://example.org/second-landing');
  });

  it('handles candidate location defaults when version or host_type are missing', () => {
    const res = selectOaLocations({
      oa_locations: [
        { url_for_pdf: 'https://example.org/anon.pdf', version: 'published' },
        { url_for_pdf: 'https://example.org/anon-pub.pdf', version: 'published', host_type: 'publisher' },
      ],
    });
    expect(res.oaStatus).toBe('OA_PDF');
    expect(res.chosenCandidate?.hostType).toBe('publisher');
    expect(res.chosenCandidate?.version).toBe('published');
    expect(res.chosenCandidate?.landingUrl).toBeNull();
  });

  it('handles is_oa true with no landing URL gracefully', () => {
    const data: RawUnpaywallApiResponse = {
      doi: '10.1000/no-urls',
      is_oa: true,
      oa_locations: [],
    };

    const res = selectOaLocations(data);
    expect(res.oaStatus).toBe('OA_LANDING_ONLY');
    expect(res.isOpenAccess).toBe(false);
    expect(res.landingUrl).toBeNull();
  });

  it('reports CLOSED when not OA and no locations', () => {
    const data: RawUnpaywallApiResponse = {
      doi: '10.1000/paywalled',
      is_oa: false,
      oa_locations: [],
    };

    const res = selectOaLocations(data);
    expect(res.oaStatus).toBe('CLOSED');
    expect(res.isOpenAccess).toBe(false);
    expect(res.candidates.length).toBe(0);
  });
});
