import {
  normalizeDoi,
  normalizeTitle,
} from '@/domain/identification/normalizer';
import {
  buildCandidateIndex,
  matchCitationToCandidate,
  type ProjectRecordMatchCandidate,
} from './snowball-matcher';
import { findMissingBenchmarkMatch } from './missing-benchmarks';
import type {
  EvaluatedCitationRow,
  SnowballBatchEvaluation,
  SnowballDirection,
  SnowballParsedCitation,
  SnowballPrismaMetrics,
} from './types';

export type { ProjectRecordMatchCandidate };

export interface ExistingLinkRef {
  readonly seedRecordId: string;
  readonly foundRecordId: string;
  readonly direction: SnowballDirection;
}

export function isEligibleSeedRecord(record: {
  readonly id: string;
  readonly humanStage1Decision?: string | null;
  readonly isHumanStage1Confirmed?: boolean;
  readonly stage2Enabled?: boolean;
  readonly humanStage2Decision?: string | null;
  readonly isHumanStage2Confirmed?: boolean;
  readonly stage2Decision?: string | null;
  readonly isHumanConfirmed?: boolean;
  readonly isBenchmark?: boolean;
  readonly finalDecision?: string | null;
}): boolean {
  if (record.stage2Enabled === false) {
    if (record.isHumanStage1Confirmed === true || record.humanStage1Decision === 'INCLUDE') {
      return true;
    }
  }
  if (record.isHumanStage2Confirmed === true) return true;
  if (record.humanStage2Decision === 'INCLUDE') return true;
  if (record.stage2Decision === 'INCLUDE' && record.isHumanConfirmed === true) {
    return true;
  }
  return false;
}

export function matchCitationToRecord(
  citation: {
    readonly doi?: string | null;
    readonly title: string;
    readonly year?: number | null;
    readonly authors?: string | null;
  },
  records: ReadonlyArray<ProjectRecordMatchCandidate>
): {
  readonly matchedRecordId: string;
  readonly matchedBy: 'DOI' | 'TITLE_YEAR' | 'FUZZY_TITLE_AUTHOR';
} | null {
  const index = buildCandidateIndex(records);
  return matchCitationToCandidate(citation, index);
}

export function evaluateSnowballBatch(params: {
  readonly seedRecordId: string;
  readonly direction: SnowballDirection;
  readonly citations: ReadonlyArray<SnowballParsedCitation>;
  readonly existingProjectRecords: ReadonlyArray<ProjectRecordMatchCandidate>;
  readonly existingSnowballLinks: ReadonlyArray<ExistingLinkRef>;
  readonly enableEdgeDtMissingBenchmarks?: boolean;
}): SnowballBatchEvaluation {
  const {
    seedRecordId,
    direction,
    citations,
    existingProjectRecords,
    existingSnowballLinks,
    enableEdgeDtMissingBenchmarks = true,
  } = params;

  const candidateIndex = buildCandidateIndex(existingProjectRecords);
  const evaluatedRows: EvaluatedCitationRow[] = [];
  const seenDoisInBatch = new Set<string>();
  const seenTitlesInBatch = new Set<string>();
  const seenRecordIdsInBatch = new Set<string>();

  const otherSeedLinksByFound = new Map<string, Set<string>>();
  for (const l of existingSnowballLinks) {
    if (l.seedRecordId !== seedRecordId) {
      let set = otherSeedLinksByFound.get(l.foundRecordId);
      if (!set) {
        set = new Set();
        otherSeedLinksByFound.set(l.foundRecordId, set);
      }
      set.add(l.seedRecordId);
    }
  }

  let validRowsCount = 0;
  let invalidRowsCount = 0;
  let duplicateExistingCount = 0;
  let duplicateWithinBatchCount = 0;
  let newRecordsCount = 0;
  let selfCitationCount = 0;
  let crossSeedOverlapCount = 0;

  for (const [idx, cit] of citations.entries()) {
    const rawTitle = cit.title.trim();
    if (!rawTitle) {
      invalidRowsCount++;
      evaluatedRows.push({
        rowIndex: idx + 1,
        citation: cit,
        matchedRecordId: null,
        matchedBy: null,
        matchedBenchmarkKey: null,
        isDuplicateExisting: false,
        isDuplicateWithinBatch: false,
        isSelfCitation: false,
        isCrossSeedOverlap: false,
      });
      continue;
    }

    validRowsCount++;
    const normDoi = normalizeDoi(cit.doi);
    const normTitle = normalizeTitle(cit.title);

    // 1. Check duplicate within batch
    let isDupWithinBatch = false;
    if (normDoi && seenDoisInBatch.has(normDoi)) {
      isDupWithinBatch = true;
    } else if (normTitle && seenTitlesInBatch.has(normTitle)) {
      isDupWithinBatch = true;
    }

    // 2. Match against project records (DOI -> exact title+year -> fuzzy 0.90+year+author)
    const match = matchCitationToCandidate(cit, candidateIndex);
    const matchedRecordId = match?.matchedRecordId ?? null;
    const matchedBy = match?.matchedBy ?? null;

    if (matchedRecordId && seenRecordIdsInBatch.has(matchedRecordId)) {
      isDupWithinBatch = true;
    }

    // 3. Check self citation
    const isSelfCitation = Boolean(
      matchedRecordId && matchedRecordId === seedRecordId
    );
    if (isSelfCitation) {
      selfCitationCount++;
    }

    // 4. Check cross seed overlap
    const isCrossSeedOverlap = Boolean(
      matchedRecordId && otherSeedLinksByFound.has(matchedRecordId)
    );
    if (isCrossSeedOverlap) {
      crossSeedOverlapCount++;
    }

    // 5. Check if matching any of the 6 missing benchmark studies (Edge-DT only)
    const missingBenchMatch = enableEdgeDtMissingBenchmarks ? findMissingBenchmarkMatch(cit) : null;
    const matchedBenchmarkKey = missingBenchMatch ? missingBenchMatch.key : null;

    const isDupExisting = Boolean(matchedRecordId);
    if (isDupWithinBatch) {
      duplicateWithinBatchCount++;
    } else if (isDupExisting) {
      duplicateExistingCount++;
    } else {
      newRecordsCount++;
    }

    if (normDoi) seenDoisInBatch.add(normDoi);
    if (normTitle) seenTitlesInBatch.add(normTitle);
    if (matchedRecordId) seenRecordIdsInBatch.add(matchedRecordId);

    evaluatedRows.push({
      rowIndex: idx + 1,
      citation: cit,
      matchedRecordId,
      matchedBy,
      matchedBenchmarkKey,
      isDuplicateExisting: isDupExisting,
      isDuplicateWithinBatch: isDupWithinBatch,
      isSelfCitation,
      isCrossSeedOverlap,
    });
  }

  return {
    seedRecordId,
    direction,
    totalRows: citations.length,
    validRowsCount,
    invalidRowsCount,
    duplicateExistingCount,
    duplicateWithinBatchCount,
    newRecordsCount,
    selfCitationCount,
    crossSeedOverlapCount,
    evaluatedRows,
  };
}

export function computeSnowballPrismaMetrics(params: {
  readonly iterations: ReadonlyArray<{
    readonly id: string;
    readonly direction: SnowballDirection;
  }>;
  readonly links: ReadonlyArray<{
    readonly seedRecordId: string;
    readonly foundRecordId: string;
    readonly direction: SnowballDirection;
    readonly isNewRecord: boolean;
  }>;
  readonly uniqueSeedCount: number;
  readonly totalDbRecordsCount: number;
}): SnowballPrismaMetrics {
  const { iterations, links, uniqueSeedCount } = params;

  let backwardIterations = 0;
  let forwardIterations = 0;
  for (const it of iterations) {
    if (it.direction === 'BACKWARD') backwardIterations++;
    if (it.direction === 'FORWARD') forwardIterations++;
  }

  const uniqueFoundRecordIds = new Set<string>();
  let uniqueRecordsAdded = 0;
  let overlapWithDbSearches = 0;
  const seedRecordsMap = new Map<string, Set<string>>();

  for (const l of links) {
    if (!seedRecordsMap.has(l.foundRecordId)) {
      seedRecordsMap.set(l.foundRecordId, new Set());
    }
    seedRecordsMap.get(l.foundRecordId)!.add(l.seedRecordId);

    if (!uniqueFoundRecordIds.has(l.foundRecordId)) {
      uniqueFoundRecordIds.add(l.foundRecordId);
      if (l.isNewRecord) {
        uniqueRecordsAdded++;
      } else {
        overlapWithDbSearches++;
      }
    }
  }

  let crossSeedOverlaps = 0;
  for (const seeds of seedRecordsMap.values()) {
    if (seeds.size > 1) {
      crossSeedOverlaps += seeds.size - 1;
    }
  }

  return {
    totalSeeds: uniqueSeedCount,
    backwardIterations,
    forwardIterations,
    totalCitationsIdentified: links.length,
    uniqueRecordsAdded,
    overlapWithDbSearches,
    crossSeedOverlaps,
  };
}
