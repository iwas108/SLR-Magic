import type { JourneyRepositoryPort } from '@/application/ports/journey-ports';
import type { ReportingExportSnapshot } from '@/application/ports/reporting-ports';
import { buildJourneyFlowGraph } from '@/domain/journey/flow-builder';
import type { JourneyArm, JourneyFlowGraph, JourneyRecordRowDto, RecordJourneyDetailDto } from '@/domain/journey/types';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import type { CodingDatasetDepsWithLock, LoadedCodingDataset } from './coding-record-dataset';
import { buildRecordJourneyDetailDto } from './record-journey-detail-builder';
import {
  getJourneyFlow,
  getRecordJourneyDetail,
  listAllJourneyRecordsForArchive,
  listJourneySourceRows,
  type RecordJourneyUseCaseDeps,
} from './record-journey-use-case';

function computeArchiveJourneyFlowFromRows(params: {
  readonly arm: JourneyArm;
  readonly metrics: Prisma2020FlowMetrics;
  readonly rows: readonly JourneyRecordRowDto[];
}): JourneyFlowGraph {
  const { arm, metrics, rows } = params;
  const postImportMergedCount = rows.filter((r) => r.canonicalIntoId !== null).length;
  const armPrimaryIncluded = rows.filter(
    (r) =>
      r.canonicalIntoId === null &&
      r.primaryStudyRecordId === null &&
      r.buckets.includes('total_included') &&
      (arm === 'ALL' || r.arm === arm)
  );
  const withheldStage4Count = armPrimaryIncluded.filter((r) => r.codingStatus === 'WITHHELD_D38').length;
  const armS3Count = arm !== 'ALL' ? armPrimaryIncluded.filter((r) => r.qaBand !== null).length : undefined;
  const armCodedCount = arm !== 'ALL' ? armPrimaryIncluded.filter((r) => r.codingStatus === 'CODED').length : undefined;
  const armTotalStudies = arm !== 'ALL' ? armPrimaryIncluded.length : metrics.totalStudiesIncluded;
  const effectiveCoded = armCodedCount ?? metrics.studiesCodedInStage4;
  const pendingStage4Count = Math.max(0, armTotalStudies - effectiveCoded - withheldStage4Count);
  return buildJourneyFlowGraph({
    arm,
    metrics,
    postImportMergedCount,
    withheldStage4Count,
    pendingStage4Count,
    s3AppraisedCount: armS3Count,
    codedStage4Count: armCodedCount,
  });
}

export function buildArchiveJourneySection(params: {
  readonly deps: CodingDatasetDepsWithLock & { readonly journey?: JourneyRepositoryPort };
  readonly projectId: string;
  readonly pvId?: string;
  readonly variant: 'light' | 'full';
  readonly metrics: Prisma2020FlowMetrics;
  readonly dataset: LoadedCodingDataset;
  readonly activeCodebookSha256: string | null;
  readonly snapshot?: ReportingExportSnapshot;
}) {
  const { deps, projectId, pvId, variant, metrics, dataset, activeCodebookSha256, snapshot } = params;
  const emptyFlow = (arm: JourneyArm): JourneyFlowGraph => ({
    arm, totalIngested: 0, preImportAutomationRemoved: 0, preImportOtherRemoved: 0,
    importDuplicatesRemoved: 0, postImportMergedCount: 0,
    reconciliationStatus: metrics.reconciliation.status, prismaMetrics: metrics, nodes: [], links: [],
  });

  if (!deps.journey) {
    return {
      flowAll: emptyFlow('ALL'), flowDatabases: emptyFlow('DATABASES'), flowOtherMethods: emptyFlow('OTHER_METHODS'),
      records: [] as readonly JourneyRecordRowDto[], sourceDbs: [] as readonly string[],
      sourceRows: [] as Awaited<ReturnType<typeof listJourneySourceRows>> extends never ? never : readonly import('@/domain/journey/types').JourneySourceRowDto[],
      detailsByRecordId: {} as Record<string, RecordJourneyDetailDto>,
    };
  }

  const jDeps = deps as unknown as RecordJourneyUseCaseDeps;
  const recListRes = listAllJourneyRecordsForArchive(jDeps, projectId, pvId, snapshot);
  const records = recListRes.ok ? recListRes.value.rows : [];
  const sourceDbs = recListRes.ok ? recListRes.value.sourceDbs : [];

  const fAllRes = records.length === 0 ? getJourneyFlow(jDeps, projectId, { protocolVersionId: pvId, arm: 'ALL' }) : null;
  const flowAll = records.length > 0
    ? computeArchiveJourneyFlowFromRows({ arm: 'ALL', metrics, rows: records })
    : (fAllRes?.ok ? fAllRes.value : emptyFlow('ALL'));
  const flowDatabases = records.length > 0
    ? computeArchiveJourneyFlowFromRows({ arm: 'DATABASES', metrics, rows: records })
    : emptyFlow('DATABASES');
  const flowOtherMethods = records.length > 0
    ? computeArchiveJourneyFlowFromRows({ arm: 'OTHER_METHODS', metrics, rows: records })
    : emptyFlow('OTHER_METHODS');

  let sourceRows: readonly import('@/domain/journey/types').JourneySourceRowDto[] = [];
  if (variant === 'full') {
    if (deps.journey.listAllJourneySourceRowsBulk) {
      sourceRows = deps.journey.listAllJourneySourceRowsBulk(projectId);
    } else {
      const collected: Array<import('@/domain/journey/types').JourneySourceRowDto> = [];
      let srcPage = 1;
      while (true) {
        const srcRes = listJourneySourceRows(jDeps, projectId, { page: srcPage, pageSize: 200 });
        if (!srcRes.ok || srcRes.value.items.length === 0) break;
        collected.push(...srcRes.value.items);
        if (collected.length >= srcRes.value.total || srcRes.value.items.length < 200) break;
        srcPage += 1;
      }
      sourceRows = collected;
    }
  }

  const detailTargets = variant === 'full'
    ? records
    : records.filter((r) => r.buckets.includes('total_included') || r.buckets.includes('db_assessed') || r.buckets.includes('other_assessed'));

  const detailsByRecordId: Record<string, RecordJourneyDetailDto> = {};
  if (deps.journey.listRecordJourneyRawDetailsBulk) {
    const rawMap = deps.journey.listRecordJourneyRawDetailsBulk(
      projectId,
      detailTargets.map((r) => r.recordId),
      pvId
    );
    const codingByRec = new Map(dataset.items.map((it) => [it.recordId, it]));
    const supMap = deps.coding.countSupersessionsByRecord?.(projectId);
    for (const row of detailTargets) {
      const raw = rawMap.get(row.recordId);
      if (!raw) continue;
      const supersessionCount = supMap
        ? (supMap.get(row.recordId) ?? 0) // invariant-ok: record absent from supersession group count has 0 supersessions
        : deps.coding.listByRecordId(projectId, row.recordId).filter((c) => c.supersededBy !== null).length;
      detailsByRecordId[row.recordId] = buildRecordJourneyDetailDto({
        raw,
        codingItem: codingByRec.get(row.recordId),
        blindLockState: dataset.blindLockState,
        activeCodebookSha256,
        supersessionCount,
      });
    }
  } else {
    for (const row of detailTargets) {
      const detRes = getRecordJourneyDetail(jDeps, projectId, {
        recordId: row.recordId,
        protocolVersionId: pvId,
        preloaded: { dataset },
      });
      if (detRes.ok) detailsByRecordId[row.recordId] = detRes.value;
    }
  }

  return { flowAll, flowDatabases, flowOtherMethods, records, sourceDbs, sourceRows, detailsByRecordId };
}
