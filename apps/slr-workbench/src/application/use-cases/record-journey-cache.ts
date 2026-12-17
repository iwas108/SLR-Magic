import type { JourneyDetailRawData } from '@/application/ports/journey-ports';
import { selectCodingOfRecordByRecordId } from '@/domain/coding/queue-filters';
import type { CodingRecordEntity } from '@/domain/coding/types';
import type { JourneyArm, JourneyFlowGraph, JourneyRecordRowDto } from '@/domain/journey/types';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import { computeEffectiveScreeningStatus, isStage2IncludedFinal } from '@/domain/screening/effective-status';
import type { LoadedCodingPaperItem } from './coding-record-dataset';
import { getPerfCacheRegistry } from './perf-cache-registry';
import { toDomainHumanDecisions } from './record-journey-detail-steps';

export interface JourneyBatchCacheEntry {
  readonly rows: readonly JourneyRecordRowDto[];
  readonly searchHaystacks: readonly string[];
  readonly sourceDbs: readonly string[];
  readonly postImportMergedCount: number;
  readonly lockedRecordIds: ReadonlySet<string>;
  metrics?: Prisma2020FlowMetrics;
  readonly flowByArm: Map<JourneyArm, JourneyFlowGraph>;
}

const JOURNEY_CACHE_LIMIT = 6;
const { journeyBatchCache } = getPerfCacheRegistry();

export function buildJourneyCacheKey(
  projectId: string,
  protocolVersionId: string | undefined,
  marker: string | null | undefined
): string | null {
  if (!marker) return null;
  return `${projectId}::${protocolVersionId ?? 'default'}::${marker}`;
}

export function getCachedJourneyBatch(cacheKey: string | null): JourneyBatchCacheEntry | undefined {
  if (!cacheKey) return undefined;
  const hit = journeyBatchCache.get(cacheKey);
  if (!hit) return undefined;
  journeyBatchCache.delete(cacheKey);
  journeyBatchCache.set(cacheKey, hit);
  return hit;
}

export function setCachedJourneyBatch(cacheKey: string | null, entry: JourneyBatchCacheEntry): void {
  if (!cacheKey) return;
  if (journeyBatchCache.has(cacheKey)) {
    journeyBatchCache.delete(cacheKey);
  } else if (journeyBatchCache.size >= JOURNEY_CACHE_LIMIT) {
    const oldest = journeyBatchCache.keys().next().value;
    if (oldest) journeyBatchCache.delete(oldest);
  }
  journeyBatchCache.set(cacheKey, entry);
}

export function clearRecordJourneyCache(): void {
  journeyBatchCache.clear();
}

export function resolveSingleRecordCodingItem(params: {
  readonly raw: JourneyDetailRawData;
  readonly targetRecordId: string;
  readonly lockedIds: ReadonlySet<string>;
  readonly allRecordCodings: readonly CodingRecordEntity[];
  readonly stage4ProtocolId: string | null;
}): LoadedCodingPaperItem | undefined {
  const { raw, targetRecordId, lockedIds, allRecordCodings, stage4ProtocolId } = params;
  if (raw.record.canonicalIntoId !== null || raw.record.primaryStudyRecordId !== null || lockedIds.has(targetRecordId)) {
    return undefined;
  }
  const s2Eff = computeEffectiveScreeningStatus({
    recordId: targetRecordId,
    stageResults: raw.stageResults.filter((r) => r.stage === 'STAGE_2'),
    humanDecisions: toDomainHumanDecisions(raw, 'STAGE_2'),
  });
  if (!isStage2IncludedFinal(s2Eff)) return undefined;
  const activeCodings = allRecordCodings.filter((c) => c.supersededBy === null);
  const picked = selectCodingOfRecordByRecordId(activeCodings, stage4ProtocolId).get(targetRecordId);
  if (!picked) return undefined;
  return {
    codingRecord: picked,
    exportRecord: {
      recordId: targetRecordId,
      bibtexKey: targetRecordId,
      companionRecordIds: [],
      companionDois: [],
      coderType: picked.coderType,
      codebookVersion: picked.codebookVersion,
      payload: picked.payload,
      derived: picked.derived,
    },
    recordId: targetRecordId,
    shortId: targetRecordId.slice(-8),
    citationKey: targetRecordId,
    title: raw.record.title,
    year: raw.record.year,
    coderType: picked.coderType,
    companionRecordIds: [],
  };
}
