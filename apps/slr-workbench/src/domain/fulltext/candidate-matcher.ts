import { normalizeDoi, normalizeTitle } from '../identification/normalizer';
import { computeTitleSimilarity } from '../identification/fuzzy-dedupe';
import { computeLevenshteinRatio, normalizeTextForIdentity } from './pdf-checks';

export interface CandidatePdfInput {
  readonly fileName: string;
  readonly metadataDoi?: string | null;
  readonly metadataTitle?: string | null;
  readonly page1Text: string;
  readonly page2Text?: string | null;
}

export interface CandidateRecordInput {
  readonly id: string;
  readonly doiNorm: string | null;
  readonly title: string;
  readonly titleNorm: string;
}

export type CandidateConfidence = 'HIGH' | 'LOW_CONFIDENCE' | 'AMBIGUOUS';

export interface CandidateMatchedItem {
  readonly recordId: string;
  readonly matchedBy:
    | 'FILENAME_DOI'
    | 'METADATA_DOI'
    | 'PAGE1_DOI'
    | 'FIRST_TWO_PAGES_DOI'
    | 'TITLE_SIMILARITY';
  readonly score: number;
}

export interface CandidateMatchResult {
  readonly recordId: string;
  readonly matchedBy:
    | 'FILENAME_DOI'
    | 'METADATA_DOI'
    | 'PAGE1_DOI'
    | 'FIRST_TWO_PAGES_DOI'
    | 'TITLE_SIMILARITY';
  readonly score: number;
  readonly isAmbiguous?: boolean;
  readonly confidence?: CandidateConfidence;
  readonly candidates?: readonly CandidateMatchedItem[];
}

export function cleanFileNameToTitle(fileName: string): string {
  return fileName
    .replace(/\.(?:pdf|txt)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
}

export function extractNormalizedDoisFromCandidateText(raw: string): string[] {
  const withoutExt = raw.replace(/\.(?:pdf|txt)\b/gi, ' ');
  const decoded = withoutExt.replace(/%2F/gi, '/');
  const results = new Set<string>();

  const slashPattern = /(?:^|[^0-9])(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)/g;
  for (const match of decoded.matchAll(slashPattern)) {
    const cleaned = match[1]!.replace(/\.(?:pdf|txt)$/i, '');
    const norm = normalizeDoi(cleaned);
    if (norm && norm.includes('/') && norm.split('/')[1]!.length > 0) {
      results.add(norm);
    }
  }

  const underscorePattern = /(?:^|[^0-9])(10\.\d{4,9})_([-._;()/:A-Za-z0-9]+)/g;
  for (const match of decoded.matchAll(underscorePattern)) {
    const suffix = match[2]!.replace(/\.(?:pdf|txt)$/i, '');
    const norm = normalizeDoi(`${match[1]}/${suffix}`);
    if (norm && norm.includes('/') && norm.split('/')[1]!.length > 0) {
      results.add(norm);
    }
  }
  return [...results];
}

function tokenizeWords(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3);
}

function computeTitleTokenRecall(
  titleRaw: string,
  haystackWords: ReadonlySet<string>
): number {
  const titleTokens = tokenizeWords(titleRaw);
  if (titleTokens.length < 3) return 0;
  let hits = 0;
  for (const token of titleTokens) {
    if (haystackWords.has(token)) hits += 1;
  }
  return Math.round((hits / titleTokens.length) * 10000) / 10000;
}

function matchDois(
  candidate: CandidatePdfInput,
  candidateRecords: ReadonlyArray<CandidateRecordInput>
): CandidateMatchResult | null {
  const byDoi = new Map<string, string>();
  for (const rec of candidateRecords) {
    if (rec.doiNorm) byDoi.set(rec.doiNorm, rec.id);
  }

  const fileDois = extractNormalizedDoisFromCandidateText(candidate.fileName).filter((d) => byDoi.has(d));
  const metaNorm = candidate.metadataDoi ? normalizeDoi(candidate.metadataDoi) : null;
  const metaDois = metaNorm && byDoi.has(metaNorm) ? [metaNorm] : [];
  const p1Dois = extractNormalizedDoisFromCandidateText(candidate.page1Text).filter((d) => byDoi.has(d));
  const p2Dois = candidate.page2Text
    ? extractNormalizedDoisFromCandidateText(candidate.page2Text).filter((d) => byDoi.has(d))
    : [];

  const allMatchedDois = [...new Set([...fileDois, ...metaDois, ...p1Dois, ...p2Dois])];
  if (allMatchedDois.length === 0) return null;

  const distinctRecordIds = [...new Set(allMatchedDois.map((d) => byDoi.get(d)!))];
  if (distinctRecordIds.length > 1) {
    const candidates: CandidateMatchedItem[] = distinctRecordIds.map((recId) => ({
      recordId: recId,
      matchedBy: 'FIRST_TWO_PAGES_DOI' as const,
      score: 1.0,
    }));
    return {
      recordId: candidates[0]!.recordId,
      matchedBy: 'FIRST_TWO_PAGES_DOI',
      score: 1.0,
      isAmbiguous: true,
      confidence: 'AMBIGUOUS',
      candidates,
    };
  }

  const singleDoi = allMatchedDois[0]!;
  const recordId = byDoi.get(singleDoi)!;
  const matchedBy =
    fileDois.includes(singleDoi) ? 'FILENAME_DOI' :
    metaDois.includes(singleDoi) ? 'METADATA_DOI' :
    p1Dois.includes(singleDoi) ? 'PAGE1_DOI' : 'FIRST_TWO_PAGES_DOI';

  return {
    recordId,
    matchedBy,
    score: 1.0,
  };
}

function matchTitleSimilarity(
  candTitle: string,
  candidateRecords: ReadonlyArray<CandidateRecordInput>
): CandidateMatchResult | null {
  const candLen = candTitle.length;
  if (candLen === 0) return null;
  const matches: CandidateMatchedItem[] = [];

  for (const rec of candidateRecords) {
    const recLen = rec.title.trim().length;
    if (recLen === 0) continue;
    const lenRatio = Math.min(candLen, recLen) / Math.max(candLen, recLen);
    if (lenRatio < 0.6) continue;

    const diceScore = computeTitleSimilarity(normalizeTitle(candTitle), rec.titleNorm);
    const levScore = computeLevenshteinRatio(
      normalizeTextForIdentity(candTitle),
      normalizeTextForIdentity(rec.title)
    );
    const score = Math.max(diceScore, levScore);
    if (score >= 0.90) {
      matches.push({
        recordId: rec.id,
        matchedBy: 'TITLE_SIMILARITY',
        score: Math.round(score * 10000) / 10000,
      });
    }
  }

  if (matches.length === 0) return null;
  matches.sort((a, b) => b.score - a.score);

  if (matches.length > 1) {
    return {
      recordId: matches[0]!.recordId,
      matchedBy: 'TITLE_SIMILARITY',
      score: matches[0]!.score,
      isAmbiguous: true,
      confidence: 'AMBIGUOUS',
      candidates: matches,
    };
  }

  return {
    recordId: matches[0]!.recordId,
    matchedBy: 'TITLE_SIMILARITY',
    score: matches[0]!.score,
  };
}

function matchLowConfidenceFallback(
  candidate: CandidatePdfInput,
  candidateRecords: ReadonlyArray<CandidateRecordInput>,
  allowLowConfidence?: boolean
): CandidateMatchResult | null {
  const combinedText = `${cleanFileNameToTitle(candidate.fileName)} ${candidate.page1Text} ${candidate.page2Text ?? ''}`;
  const combinedCompactNorm = normalizeTitle(combinedText);
  const haystackWords = new Set(tokenizeWords(combinedText));

  for (const rec of candidateRecords) {
    const recNorm = normalizeTitle(rec.title);
    const words = tokenizeWords(rec.title);
    const isSubstantialTitle = Boolean(recNorm && recNorm.length >= 25 && words.length >= 4);

    if (recNorm && (allowLowConfidence || isSubstantialTitle) && combinedCompactNorm.includes(recNorm)) {
      return {
        recordId: rec.id,
        matchedBy: 'TITLE_SIMILARITY',
        score: 0.90,
        confidence: 'LOW_CONFIDENCE',
        candidates: [{ recordId: rec.id, matchedBy: 'TITLE_SIMILARITY', score: 0.90 }],
      };
    }
    if (rec.title && (allowLowConfidence || isSubstantialTitle)) {
      const score = computeTitleTokenRecall(rec.title, haystackWords);
      if (score >= 0.90) {
        return {
          recordId: rec.id,
          matchedBy: 'TITLE_SIMILARITY',
          score,
          confidence: 'LOW_CONFIDENCE',
          candidates: [{ recordId: rec.id, matchedBy: 'TITLE_SIMILARITY', score }],
        };
      }
    }
  }
  return null;
}

export function matchCandidatePdfToRecord(
  candidate: CandidatePdfInput,
  candidateRecords: ReadonlyArray<CandidateRecordInput>,
  options?: { readonly allowLowConfidence?: boolean }
): CandidateMatchResult | null {
  const doiMatch = matchDois(candidate, candidateRecords);
  if (doiMatch) return doiMatch;

  const candTitle = candidate.metadataTitle?.trim() || cleanFileNameToTitle(candidate.fileName);
  const titleMatch = matchTitleSimilarity(candTitle, candidateRecords);
  if (titleMatch) return titleMatch;

  return matchLowConfidenceFallback(candidate, candidateRecords, options?.allowLowConfidence);
}
