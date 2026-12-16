import { normalizeDoi } from '../identification/normalizer';
import { sha256Hex } from '../shared/sha256';

export type PdfCheckStatus = 'OK' | 'NEEDS_REVIEW' | 'INVALID';

export interface FileCheckRecord {
  readonly id: string;
  readonly projectId: string;
  readonly fileId: string;
  readonly status: PdfCheckStatus;
  readonly reasonsJson: string;
  readonly titleSimilarity: number;
  readonly matchedRule: string;
  readonly settingsJson: string;
  readonly settingsHash: string;
  readonly checkedAt: string;
}

export type FileCheckDecisionAction = 'CONFIRM' | 'REPLACE' | 'REJECT';

export interface FileCheckDecisionRecord {
  readonly id: string;
  readonly projectId: string;
  readonly fileId: string;
  readonly action: FileCheckDecisionAction;
  readonly note: string;
  readonly actor: string;
  readonly createdAt: string;
}

export function isFileEligibleForScreening(
  check: { readonly status: PdfCheckStatus } | null | undefined,
  latestDecision?: { readonly action: FileCheckDecisionAction } | null
): boolean {
  if (latestDecision?.action === 'CONFIRM') return true;
  if (latestDecision?.action === 'REPLACE' || latestDecision?.action === 'REJECT') return false;
  if (!check) return false;
  return check.status === 'OK';
}

export interface PdfCheckSettings {
  readonly minSizeKbInvalid?: number;
  readonly minSizeKbSuspicious?: number;
  readonly fuzzyTitleThreshold?: number;
  readonly errorPhrases?: ReadonlyArray<string>;
  readonly tocKeywords?: ReadonlyArray<string>;
  readonly paperMarkers?: ReadonlyArray<string>;
}

export interface PdfCheckInput {
  readonly fileSizeBytes: number;
  readonly rawHeaderBytes: Uint8Array;
  readonly pageCount: number;
  readonly pageTexts: ReadonlyArray<string>;
  readonly recordDoi?: string | null;
  readonly recordTitle?: string | null;
  readonly extractionFailed?: boolean;
}

export interface PdfCheckResult {
  readonly status: PdfCheckStatus;
  readonly reasons: ReadonlyArray<string>;
  readonly titleSimilarityScore: number;
  readonly matchedRule: 'DOI_MATCH' | 'TITLE_FUZZY' | 'NONE';
}

export const DEFAULT_ERROR_PHRASES: readonly string[] = [
  'use of trademarks owned by the international doi foundation',
  'doi foundation',
  'this page cannot be found',
  'page not found',
  'error 404',
  'checking your browser',
  'please enable cookies',
  'access denied',
  'permission required',
];

export const DEFAULT_TOC_KEYWORDS: readonly string[] = [
  'conference schedule',
  'program of events',
  'table of contents',
  'program schedule',
  'conference program',
  'session schedule',
  'workshop program',
  'conference guide',
];

export const DEFAULT_PAPER_MARKERS: readonly string[] = [
  'abstract',
  'introduction',
  'references',
  'doi:',
];

export const DEFAULT_PDF_CHECK_SETTINGS: Required<PdfCheckSettings> = {
  minSizeKbInvalid: 5,
  minSizeKbSuspicious: 55,
  fuzzyTitleThreshold: 0.70,
  errorPhrases: DEFAULT_ERROR_PHRASES,
  tocKeywords: DEFAULT_TOC_KEYWORDS,
  paperMarkers: DEFAULT_PAPER_MARKERS,
};

export function computeSettingsHash(settings: PdfCheckSettings): string {
  return sha256Hex(JSON.stringify(settings));
}

export function normalizeTextForIdentity(t: string | null | undefined): string {
  if (!t) return '';
  return t
    .toLowerCase()
    .normalize('NFKC')
    .replace(/-\s+/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeLevenshteinRatio(s1: string, s2: string): number {
  if (s1 === s2) return 1.0;
  if (!s1 || !s2) return 0.0;
  const l1 = s1.length;
  const l2 = s2.length;
  const d: number[][] = [];
  for (let i = 0; i <= l1; i++) d[i] = [i];
  for (let j = 0; j <= l2; j++) d[0]![j] = j;

  for (let i = 1; i <= l1; i++) {
    for (let j = 1; j <= l2; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(
        d[i - 1]![j]! + 1,
        d[i]![j - 1]! + 1,
        d[i - 1]![j - 1]! + cost
      );
    }
  }
  const dist = d[l1]![l2]!;
  return Math.max(0, (l1 + l2 - dist) / (l1 + l2));
}

export function computeBestWindowSimilarity(title: string, text: string): number {
  const normTitle = normalizeTextForIdentity(title);
  const normText = normalizeTextForIdentity(text.slice(0, 4000));
  if (!normTitle || !normText) return 0;
  if (normText.includes(normTitle)) return 1.0;

  const titleWords = normTitle.split(' ');
  const textWords = normText.split(' ');
  const k = titleWords.length;
  if (textWords.length < k) {
    return Math.round(computeLevenshteinRatio(normTitle, normText) * 10000) / 10000;
  }
  let best = 0;
  for (let i = 0; i <= textWords.length - k; i++) {
    const chunk = textWords.slice(i, i + k).join(' ');
    const sim = computeLevenshteinRatio(normTitle, chunk);
    if (sim > best) best = sim;
  }
  return Math.round(best * 10000) / 10000;
}

function hasPdfHeader(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 1024);
  for (let i = 0; i <= limit - 5; i++) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x44 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

export function evaluatePdfChecks(
  input: PdfCheckInput,
  settings: Required<PdfCheckSettings>
): PdfCheckResult {
  const minSizeKbInvalid = settings.minSizeKbInvalid;
  const minSizeKbSuspicious = settings.minSizeKbSuspicious;
  const fuzzyThreshold = settings.fuzzyTitleThreshold;
  const errorPhrases = settings.errorPhrases;
  const tocKeywords = settings.tocKeywords;
  const paperMarkers = settings.paperMarkers;

  const reasons: string[] = [];
  let isInvalid = false;

  // A.1 File is a PDF (header contains %PDF-)
  if (!hasPdfHeader(input.rawHeaderBytes)) {
    isInvalid = true;
    reasons.push('not a PDF');
  }

  // A.2 Size
  const sizeKb = input.fileSizeBytes / 1024;
  if (sizeKb < minSizeKbInvalid) {
    isInvalid = true;
    reasons.push(`file size < ${minSizeKbInvalid} KB`);
  } else if (sizeKb < minSizeKbSuspicious) {
    reasons.push('very small file');
  }

  // A.3 Pages
  if (input.extractionFailed || input.pageCount === 0) {
    isInvalid = true;
    reasons.push('corrupt');
  } else if (input.pageCount === 1) {
    reasons.push('single page (stub or abstract only?)');
  }

  if (isInvalid) {
    return {
      status: 'INVALID',
      reasons,
      titleSimilarityScore: 0,
      matchedRule: 'NONE',
    };
  }

  const page1Text = input.pageTexts[0] ?? '';
  const page1Lower = page1Text.toLowerCase();

  // A.4 Error and paywall pages on Page 1
  for (const phrase of errorPhrases) {
    if (page1Lower.includes(phrase)) {
      reasons.push('error or access page');
      break;
    }
  }

  // A.5 Not a paper (TOC/programme and no paper markers)
  const hasTocKeyword = tocKeywords.some((kw) => page1Lower.includes(kw));
  const hasPaperMarker = paperMarkers.some((marker) => page1Lower.includes(marker));
  if (hasTocKeyword && !hasPaperMarker) {
    reasons.push('not a paper (programme or contents page?)');
  }

  // No text layer check
  const allPagesUnder20 =
    input.pageTexts.length > 0 &&
    input.pageTexts.every((t) => t.trim().length < 20);
  if (allPagesUnder20) {
    reasons.push('no text layer (scanned?)');
  }

  // A.6 Right paper (Identity check)
  let matchedRule: 'DOI_MATCH' | 'TITLE_FUZZY' | 'NONE' = 'NONE';
  let titleSimilarityScore = 0;

  const normRecordDoi = normalizeDoi(input.recordDoi);
  const firstTwoPagesLower = input.pageTexts.slice(0, 2).join(' ').toLowerCase();

  if (normRecordDoi && firstTwoPagesLower.includes(normRecordDoi)) {
    matchedRule = 'DOI_MATCH';
    titleSimilarityScore = 1.0;
  } else if (input.recordTitle) {
    const haystack = input.pageTexts.slice(0, 2).join(' ');
    titleSimilarityScore = computeBestWindowSimilarity(input.recordTitle, haystack);
    if (titleSimilarityScore >= fuzzyThreshold) {
      matchedRule = 'TITLE_FUZZY';
    } else {
      reasons.push('possible wrong PDF');
    }
  }

  const status: PdfCheckStatus = reasons.length > 0 ? 'NEEDS_REVIEW' : 'OK';

  return {
    status,
    reasons,
    titleSimilarityScore,
    matchedRule,
  };
}
