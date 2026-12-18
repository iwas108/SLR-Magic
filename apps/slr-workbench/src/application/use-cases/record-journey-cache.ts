import type { JourneyDetailRawData } from '@/application/ports/journey-ports';
import { selectCodingOfRecordByRecordId } from '@/domain/coding/queue-filters';
import type { CodingRecordEntity } from '@/domain/coding/types';
import type { JourneyArm, JourneyFlowGraph, JourneyRecordRowDto } from '@/domain/journey/types';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import {
  computeEffectiveScreeningStatus,
  isStage1IncludedFinal,
  isStage2IncludedFinal,
} from '@/domain/screening/effective-status';
import { isEdgeDtCodebook } from '@/domain/coding/generic-consistency-dsl';
import { deriveRecordJourneyRow } from '@/domain/journey/record-journey-deriver';
import type { EnabledStagesConfig } from '@/domain/project/workflow-config';
import type { LoadedCodingDataset, LoadedCodingPaperItem } from './coding-record-dataset';
import { extractRmnDimensionStatuses } from './record-journey-detail-steps';
import type { JourneyRepositoryPort } from '@/application/ports/journey-ports';
import { getPerfCacheRegistry } from './perf-cache-registry';
import { toDomainHumanDecisions } from './record-journey-detail-steps';

export interface JourneyBatchCacheEntry {
  readonly rows: readonly JourneyRecordRowDto[];
  readonly searchHaystacks: readonly string[];
  readonly sourceDbs: readonly string[];
  readonly postImportMergedCount: number;
  readonly lockedRecordIds: ReadonlySet<string>;
  readonly exclusionCodes?: readonly string[];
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

export function deriveJourneyRowsFromBatch(
  batch: ReturnType<JourneyRepositoryPort['getJourneySnapshotRecords']>,
  dataset: LoadedCodingDataset,
  enabledStages?: EnabledStagesConfig,
  qaMaxTotal?: number
): { readonly rows: JourneyRecordRowDto[]; readonly sourceDbs: string[] } {
  const lockedIds = dataset.blindLockState.lockedRecordIds;
  const codingByRec = new Map(dataset.items.map((it) => [it.recordId, it]));
  const sourceDbsSet = new Set<string>();
  const rows: JourneyRecordRowDto[] = [];
  for (const rec of batch.records) {
    sourceDbsSet.add(rec.sourceDb);
    const codingItem = codingByRec.get(rec.recordId);
    let codingStatus: 'CODED' | 'PENDING' | 'WITHHELD_D38' | 'COMPANION_D23' | 'NA' = 'PENDING';
    let rCount: number | null = null;
    if (rec.primaryStudyRecordId) {
      codingStatus = 'COMPANION_D23';
    } else if (lockedIds.has(rec.recordId)) {
      codingStatus = 'WITHHELD_D38';
    } else if (codingItem) {
      codingStatus = 'CODED';
      if (isEdgeDtCodebook(dataset.codebook)) {
        const dims = extractRmnDimensionStatuses(codingItem.codingRecord.derived);
        rCount = Object.values(dims).filter((v) => v === 'R').length;
      }
    }
    rows.push(deriveRecordJourneyRow({ ...rec, enabledStages, qaMaxTotal, coding: { status: codingStatus, rCount } }));
  }
  return { rows, sourceDbs: Array.from(sourceDbsSet).sort() };
}

export function resolveSingleRecordCodingItem(params: {
  readonly raw: JourneyDetailRawData;
  readonly targetRecordId: string;
  readonly lockedIds: ReadonlySet<string>;
  readonly allRecordCodings: readonly CodingRecordEntity[];
  readonly stage4ProtocolId: string | null;
  readonly stage2Enabled?: boolean;
}): LoadedCodingPaperItem | undefined {
  const { raw, targetRecordId, lockedIds, allRecordCodings, stage4ProtocolId, stage2Enabled } = params;
  if (raw.record.canonicalIntoId !== null || raw.record.primaryStudyRecordId !== null || lockedIds.has(targetRecordId)) {
    return undefined;
  }
  const checkStage = stage2Enabled === false ? 'STAGE_1' : 'STAGE_2';
  const eff = computeEffectiveScreeningStatus({
    recordId: targetRecordId,
    stageResults: raw.stageResults.filter((r) => r.stage === checkStage),
    humanDecisions: toDomainHumanDecisions(raw, checkStage),
  });
  const okDownstream = stage2Enabled === false ? isStage1IncludedFinal(eff) : isStage2IncludedFinal(eff);
  if (!okDownstream) return undefined;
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
