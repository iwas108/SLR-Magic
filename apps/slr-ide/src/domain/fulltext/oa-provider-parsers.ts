export interface OpenAlexOaParseResult {
  readonly isOpenAccess: boolean;
  readonly pdfUrl: string | null;
  readonly landingUrl: string | null;
  readonly license: string | null;
}

export interface EuropePmcOaParseResult {
  readonly isOpenAccess: boolean;
  readonly pdfUrl: string | null;
  readonly pmcid: string | null;
}

const ARXIV_DOI_RE = /(?:^10\.48550\/arxiv\.|arxiv:\s*)(\d{4}\.\d{4,5}(?:v\d+)?)/i;
const ARXIV_URL_RE = /arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5}(?:v\d+)?)/i;

export function extractArxivIdFromDoiOrText(doiOrText?: string | null): string | null {
  if (!doiOrText) return null;
  const trimmed = doiOrText.trim();
  if (!trimmed) return null;

  const doiMatch = ARXIV_DOI_RE.exec(trimmed);
  if (doiMatch?.[1]) return doiMatch[1];

  const urlMatch = ARXIV_URL_RE.exec(trimmed);
  if (urlMatch?.[1]) return urlMatch[1];

  return null;
}

export function buildArxivPdfUrl(arxivId: string): string {
  const clean = arxivId.trim().replace(/^arxiv:/i, '');
  return `https://arxiv.org/pdf/${encodeURIComponent(clean)}.pdf`;
}

export function parseOpenAlexOaResponse(raw: unknown): OpenAlexOaParseResult {
  if (!raw || typeof raw !== 'object') {
    return { isOpenAccess: false, pdfUrl: null, landingUrl: null, license: null };
  }
  const obj = raw as Record<string, unknown>;
  const oa =
    obj.open_access && typeof obj.open_access === 'object'
      ? (obj.open_access as Record<string, unknown>)
      : null;
  const bestLoc =
    obj.best_oa_location && typeof obj.best_oa_location === 'object'
      ? (obj.best_oa_location as Record<string, unknown>)
      : null;

  const pdfUrl =
    typeof bestLoc?.pdf_url === 'string' && bestLoc.pdf_url.trim().length > 0
      ? bestLoc.pdf_url.trim()
      : null;
  const landingUrl =
    typeof bestLoc?.landing_page_url === 'string' &&
    bestLoc.landing_page_url.trim().length > 0
      ? bestLoc.landing_page_url.trim()
      : typeof oa?.oa_url === 'string' && oa.oa_url.trim().length > 0
        ? oa.oa_url.trim()
        : null;
  const license =
    typeof bestLoc?.license === 'string' && bestLoc.license.trim().length > 0
      ? bestLoc.license.trim()
      : null;
  const isOpenAccess = Boolean(oa?.is_oa) || Boolean(pdfUrl);

  return {
    isOpenAccess,
    pdfUrl,
    landingUrl,
    license,
  };
}

export function parseEuropePmcOaResponse(raw: unknown): EuropePmcOaParseResult {
  if (!raw || typeof raw !== 'object') {
    return { isOpenAccess: false, pdfUrl: null, pmcid: null };
  }
  const obj = raw as Record<string, unknown>;
  const resultList =
    obj.resultList && typeof obj.resultList === 'object'
      ? (obj.resultList as Record<string, unknown>)
      : null;
  const results = Array.isArray(resultList?.result)
    ? (resultList.result as Array<Record<string, unknown>>)
    : [];
  const first = results[0];
  if (!first) {
    return { isOpenAccess: false, pdfUrl: null, pmcid: null };
  }

  const pmcid =
    typeof first.pmcid === 'string' && first.pmcid.trim().length > 0
      ? first.pmcid.trim()
      : null;
  const isOaFlag =
    first.isOpenAccess === 'Y' || first.inEPMC === 'Y' || first.hasPDF === 'Y';

  const fullTextList =
    first.fullTextUrlList && typeof first.fullTextUrlList === 'object'
      ? (first.fullTextUrlList as Record<string, unknown>)
      : null;
  const urlItems = Array.isArray(fullTextList?.fullTextUrl)
    ? (fullTextList.fullTextUrl as Array<Record<string, unknown>>)
    : [];

  let pdfUrl: string | null = null;
  for (const item of urlItems) {
    if (
      String(item.documentStyle ?? '').toLowerCase() === 'pdf' &&
      typeof item.url === 'string' &&
      item.url.trim().length > 0
    ) {
      pdfUrl = item.url.trim();
      break;
    }
  }
  if (!pdfUrl && pmcid && isOaFlag) {
    pdfUrl = `https://europepmc.org/backend/ptpmcrender.fcgi?accid=${encodeURIComponent(pmcid)}&blobtype=pdf`;
  }

  return {
    isOpenAccess: Boolean(isOaFlag && (pdfUrl || pmcid)),
    pdfUrl,
    pmcid,
  };
}
