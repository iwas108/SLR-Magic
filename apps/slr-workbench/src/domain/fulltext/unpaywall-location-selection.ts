export interface RawOaLocation {
  readonly url_for_pdf?: string | null;
  readonly url_for_landing_page?: string | null;
  readonly url?: string | null;
  readonly version?: string | null;
  readonly host_type?: string | null;
  readonly license?: string | null;
  readonly is_best?: boolean;
}

export interface RawUnpaywallApiResponse {
  readonly is_oa?: boolean;
  readonly best_oa_location?: RawOaLocation | null;
  readonly oa_locations?: readonly RawOaLocation[] | null;
  readonly title?: string | null;
  readonly doi?: string | null;
}

export interface RankedPdfCandidate {
  readonly urlForPdf: string;
  readonly landingUrl: string | null;
  readonly version: string;
  readonly hostType: string;
  readonly license: string | null;
  readonly priority: number;
}

export type SelectedOaStatus =
  | 'OA_PDF'
  | 'OA_LANDING_ONLY'
  | 'OA_PREPRINT_ONLY'
  | 'CLOSED';

export interface LocationSelectionResult {
  readonly oaStatus: SelectedOaStatus;
  readonly isOpenAccess: boolean;
  readonly candidates: readonly RankedPdfCandidate[];
  readonly chosenCandidate: RankedPdfCandidate | null;
  readonly landingUrl: string | null;
  readonly preprintUrl: string | null;
  readonly reason: string;
}

function normalizeStr(val?: string | null): string {
  if (!val) return '';
  return val.trim().toLowerCase();
}

function calculateCandidatePriority(version: string, hostType: string): number | null {
  const isPreprint = version === 'submittedversion' || version.includes('submitted') || version.includes('preprint');
  if (isPreprint) return null;

  const isAccepted = version === 'acceptedversion' || version.includes('accepted');
  if (isAccepted) {
    if (hostType === 'publisher') return 4;
    if (hostType === 'repository') return 5;
    return 6;
  }

  if (hostType === 'publisher') return 1;
  if (hostType === 'repository') return 2;
  return 3;
}

function resolveCandidateLandingUrl(loc: RawOaLocation): string | null {
  const landing = loc.url_for_landing_page?.trim();
  if (landing) return landing;
  const generic = loc.url?.trim();
  if (generic) return generic;
  return null;
}

export function rankOaPdfCandidates(
  locations: readonly RawOaLocation[]
): readonly RankedPdfCandidate[] {
  const candidates: RankedPdfCandidate[] = [];
  const seenUrls = new Set<string>();

  for (const loc of locations) {
    const rawPdf = loc.url_for_pdf?.trim();
    if (!rawPdf || seenUrls.has(rawPdf)) continue;

    const versionNorm = normalizeStr(loc.version);
    const hostTypeNorm = normalizeStr(loc.host_type);
    const priority = calculateCandidatePriority(versionNorm, hostTypeNorm);

    if (priority !== null) {
      seenUrls.add(rawPdf);
      const landingUrl = resolveCandidateLandingUrl(loc);
      const version = loc.version?.trim() || 'publishedVersion';
      const hostType = loc.host_type ? loc.host_type.trim() : 'repository';
      const license = loc.license ? loc.license.trim() : null;

      candidates.push({
        urlForPdf: rawPdf,
        landingUrl,
        version,
        hostType,
        license: license || null,
        priority,
      });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates;
}

function findPreprintLocation(
  locations: readonly RawOaLocation[]
): { readonly url: string; readonly version: string } | null {
  for (const loc of locations) {
    const v = normalizeStr(loc.version);
    const isPreprint = v === 'submittedversion' || v.includes('submitted') || v.includes('preprint');
    if (isPreprint) {
      const pdf = loc.url_for_pdf?.trim();
      const landing = loc.url_for_landing_page?.trim();
      const generic = loc.url?.trim();
      const url = pdf || landing || generic;
      if (url) {
        return { url, version: loc.version!.trim() };
      }
    }
  }
  return null;
}

function findFirstLandingPage(locations: readonly RawOaLocation[]): string | null {
  for (const loc of locations) {
    const landing = loc.url_for_landing_page?.trim();
    if (landing) return landing;
    const generic = loc.url?.trim();
    if (generic) return generic;
  }
  return null;
}

export function selectOaLocations(
  apiData: RawUnpaywallApiResponse
): LocationSelectionResult {
  const allLocations: RawOaLocation[] = [];
  if (apiData.oa_locations && apiData.oa_locations.length > 0) {
    allLocations.push(...apiData.oa_locations);
  } else if (apiData.best_oa_location) {
    allLocations.push(apiData.best_oa_location);
  }

  const candidates = rankOaPdfCandidates(allLocations);
  if (candidates.length > 0) {
    const top = candidates[0]!;
    return {
      oaStatus: 'OA_PDF',
      isOpenAccess: true,
      candidates,
      chosenCandidate: top,
      landingUrl: top.landingUrl,
      preprintUrl: null,
      reason: `Open-access PDF located: ${top.urlForPdf} (${top.version}, ${top.hostType})`,
    };
  }

  const preprint = findPreprintLocation(allLocations);
  if (preprint) {
    return {
      oaStatus: 'OA_PREPRINT_ONLY',
      isOpenAccess: false,
      candidates: [],
      chosenCandidate: null,
      landingUrl: null,
      preprintUrl: preprint.url,
      reason: `Open-access preprint only (${preprint.version}): ${preprint.url}`,
    };
  }

  const landingUrl = findFirstLandingPage(allLocations);
  if (apiData.is_oa || landingUrl) {
    return {
      oaStatus: 'OA_LANDING_ONLY',
      isOpenAccess: false,
      candidates: [],
      chosenCandidate: null,
      landingUrl: landingUrl ?? null,
      preprintUrl: null,
      reason: landingUrl
        ? `Open-access landing page only (no direct PDF): ${landingUrl}`
        : 'Open-access landing page reported without URL.',
    };
  }

  return {
    oaStatus: 'CLOSED',
    isOpenAccess: false,
    candidates: [],
    chosenCandidate: null,
    landingUrl: null,
    preprintUrl: null,
    reason: 'No open-access copy available in Unpaywall (closed access).',
  };
}
