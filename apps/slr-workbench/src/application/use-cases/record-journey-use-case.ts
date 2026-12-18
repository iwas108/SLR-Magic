import type { EnabledStagesConfig } from '@/domain/project/workflow-config';
import { projectWorkflowConfigKey } from './project-workflow-use-cases';
import type { AppSettingsRepositoryPort, ProjectRepositoryPort, ReportingRepositoryPort } from '@/application/ports';
import type { HitlDecisionRepositoryPort } from '@/application/ports/hitl-ports';
import { computeQaMaxTotalFromProtocol } from '@/domain/protocol/qa-rubric-policy';
import { collectJourneyExclusionCodes, mapHitlDecisionsToProvenance } from './record-journey-stage4-fields';
import { loadCodingOfRecordDataset, type CodingDatasetDepsWithLock, type LoadedCodingPaperItem } from './coding-record-dataset';
import { resolveStage4BlindLockState } from './independent-core-blindness';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import { buildRecordJourneyDetailDto } from './record-journey-detail-builder';
import {
  buildJourneyCacheKey,
  deriveJourneyRowsFromBatch,
  getCachedJourneyBatch,
  resolveSingleRecordCodingItem,
  setCachedJourneyBatch,
  type JourneyBatchCacheEntry,
} from './record-journey-cache';
import { isEdgeDtCodebook } from '@/domain/coding/generic-consistency-dsl';
import type { CodebookDef } from '@/domain/coding/validate';
import { buildJourneyFlowGraph } from '@/domain/journey/flow-builder';
import type {
  JourneyArm,
  JourneyBucketId,
  JourneyFlowGraph,
  JourneyRecordRowDto,
  RecordJourneyDetailDto,
} from '@/domain/journey/types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { err, ok, type Result } from '@/domain/shared/result';
import type { ReportingExportSnapshot } from '@/application/ports/reporting-ports';
import { getOrCreateSharedSnapshot } from './reporting-read-cache';
import { filterJourneyRows } from './record-journey-export-diff';

import type { JourneyRepositoryPort, JourneySourceRowsPage } from '@/application/ports/journey-ports';

export type RecordJourneyUseCaseDeps = CodingDatasetDepsWithLock & {
  readonly projects: ProjectRepositoryPort;
  readonly reporting: ReportingRepositoryPort;
  readonly journey: JourneyRepositoryPort;
  readonly appSettings?: AppSettingsRepositoryPort;
  readonly hitlDecisions?: HitlDecisionRepositoryPort;
};

export interface JourneyRecordsFilter {
  readonly protocolVersionId?: string;
  readonly scope?: 'canonical' | 'all_with_dupes';
  readonly bucket?: JourneyBucketId;
  readonly arm?: JourneyArm;
  readonly sourceDb?: string;
  readonly exclusionCode?: string;
  readonly actor?: string;
  readonly qaBand?: string;
  readonly codingStatus?: string;
  readonly tag?: string;
  readonly q?: string;
  readonly page?: number;
  readonly pageSize?: number;
}

export interface JourneyRecordsPageDto {
  readonly items: readonly JourneyRecordRowDto[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly sourceDbs: readonly string[];
  readonly exclusionCodes?: readonly string[];
}

function getOrBuildJourneyBatch(
  deps: RecordJourneyUseCaseDeps,
  projectId: string,
  protocolVersionId?: string,
  preloadedSnapshot?: ReportingExportSnapshot
): JourneyBatchCacheEntry {
  const protocols = deps.protocols.listByProject(projectId);
  const active = selectActiveProtocolVersion(protocols, protocolVersionId);
  const marker = deps.reporting.getExportCountsCacheMarker?.(projectId) ?? null;
  const cacheKey = buildJourneyCacheKey(projectId, active?.id, marker);
  const cached = getCachedJourneyBatch(cacheKey);
  if (cached) return cached;

  const sharedSnap =
    preloadedSnapshot ??
    getOrCreateSharedSnapshot(deps, projectId, active?.id, { skipQuoteChecks: true });
  const batch = deps.journey.getJourneySnapshotRecords(projectId, active?.id, sharedSnap);
  const enabledStages = deps.appSettings?.get<{ enabledStages?: EnabledStagesConfig }>(projectWorkflowConfigKey(projectId))?.enabledStages;
  const qaMaxTotal = computeQaMaxTotalFromProtocol(active?.prompts.stage3.systemPrompt, active?.schemas.stage3) ?? undefined;
  const dataset = loadCodingOfRecordDataset(deps, projectId, protocolVersionId);
  const derived = deriveJourneyRowsFromBatch(batch, dataset, enabledStages, qaMaxTotal);
  const exclusionCodes = collectJourneyExclusionCodes(derived.rows, active);
  const searchHaystacks = derived.rows.map((r) =>
    `${r.recordId} ${r.shortId} ${r.title} ${r.authors} ${r.doi ?? ''}`.toLowerCase()
  );
  const entry: JourneyBatchCacheEntry = {
    rows: derived.rows,
    searchHaystacks,
    sourceDbs: derived.sourceDbs,
    exclusionCodes,
    postImportMergedCount: batch.postImportMergedCount,
    lockedRecordIds: dataset.blindLockState.lockedRecordIds,
    flowByArm: new Map(),
  };
  setCachedJourneyBatch(cacheKey, entry);
  return entry;
}

export function buildAllJourneyRows(
  deps: RecordJourneyUseCaseDeps,
  projectId: string,
  protocolVersionId?: string,
  preloadedSnapshot?: ReportingExportSnapshot
): { readonly rows: JourneyRecordRowDto[]; readonly sourceDbs: string[] } {
  const entry = getOrBuildJourneyBatch(deps, projectId, protocolVersionId, preloadedSnapshot);
  return { rows: [...entry.rows], sourceDbs: [...entry.sourceDbs] };
}

export function getJourneyFlow(
  deps: RecordJourneyUseCaseDeps,
  projectId: string,
  options?: { readonly protocolVersionId?: string; readonly arm?: JourneyArm }
): Result<JourneyFlowGraph> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const arm = options?.arm ?? 'ALL';
  const entry = getOrBuildJourneyBatch(deps, projectId, options?.protocolVersionId);
  const cachedFlow = entry.flowByArm.get(arm);
  if (cachedFlow) return ok(cachedFlow);

  const protocols = deps.protocols.listByProject(projectId);
  const active = selectActiveProtocolVersion(protocols, options?.protocolVersionId);
  if (!entry.metrics) {
    const snapshot = getOrCreateSharedSnapshot(deps, projectId, active?.id, { skipQuoteChecks: true });
    const flowInput = deps.reporting.getPrismaFlowData(
      projectId,
      active?.id,
      entry.lockedRecordIds,
      snapshot
    );
    entry.metrics = computePrisma2020Flow({ ...flowInput, projectName: project.name });
  }
  const metrics = entry.metrics;

  const armPrimaryIncluded = entry.rows.filter(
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

  const graph = buildJourneyFlowGraph({
    arm,
    metrics,
    postImportMergedCount: entry.postImportMergedCount,
    withheldStage4Count,
    pendingStage4Count,
    s3AppraisedCount: armS3Count,
    codedStage4Count: armCodedCount,
  });
  entry.flowByArm.set(arm, graph);
  return ok(graph);
}

export function listJourneyRecords(
  deps: RecordJourneyUseCaseDeps,
  projectId: string,
  filters: JourneyRecordsFilter
): Result<JourneyRecordsPageDto> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const entry = getOrBuildJourneyBatch(deps, projectId, filters.protocolVersionId);
  const filtered = filterJourneyRows(entry.rows, filters, entry.searchHaystacks);

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(200, Math.max(10, filters.pageSize ?? 50));
  const start = (page - 1) * pageSize;

  return ok({
    items: filtered.slice(start, start + pageSize),
    total: filtered.length,
    page,
    pageSize,
    sourceDbs: [...entry.sourceDbs],
    exclusionCodes: entry.exclusionCodes ? [...entry.exclusionCodes] : [],
  });
}

export function listAllJourneyRecordsForArchive(
  deps: RecordJourneyUseCaseDeps,
  projectId: string,
  protocolVersionId?: string,
  preloadedSnapshot?: ReportingExportSnapshot
): Result<{ readonly rows: readonly JourneyRecordRowDto[]; readonly sourceDbs: readonly string[] }> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  return ok(buildAllJourneyRows(deps, projectId, protocolVersionId, preloadedSnapshot));
}

export function listJourneySourceRows(
  deps: RecordJourneyUseCaseDeps,
  projectId: string,
  opts: {
    readonly status?: string;
    readonly arm?: JourneyArm;
    readonly batchId?: string;
    readonly query?: string;
    readonly page?: number;
    readonly pageSize?: number;
  }
): Result<JourneySourceRowsPage> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.min(200, Math.max(10, opts.pageSize ?? 50));
  return ok(deps.journey.listJourneySourceRows(projectId, { ...opts, page, pageSize }));
}

export function getRecordJourneyDetail(
  deps: RecordJourneyUseCaseDeps,
  projectId: string,
  options: {
    readonly recordId?: string;
    readonly sourceRowId?: string;
    readonly protocolVersionId?: string;
    readonly preloaded?: {
      readonly dataset?: ReturnType<typeof loadCodingOfRecordDataset>;
    };
  }
): Result<RecordJourneyDetailDto> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  let targetRecordId = options.recordId?.trim() || null;
  if (!targetRecordId && options.sourceRowId) {
    targetRecordId = deps.journey.findRecordIdBySourceRowId(projectId, options.sourceRowId.trim());
  }
  if (!targetRecordId) {
    return err('NOT_FOUND', 'No canonical record linked to the requested source row.');
  }

  const protocols = deps.protocols.listByProject(projectId);
  const active = selectActiveProtocolVersion(protocols, options.protocolVersionId);
  const raw = deps.journey.getRecordJourneyRawDetail(projectId, targetRecordId, active?.id);
  if (!raw) {
    return err('NOT_FOUND', `Record not found (id: ${targetRecordId}).`);
  }

  const allRecordCodings = deps.coding.listByRecordId(projectId, targetRecordId);
  const supersessionCount = allRecordCodings.filter((c) => c.supersededBy !== null).length;
  const enabledStages = deps.appSettings?.get<{ enabledStages?: EnabledStagesConfig }>(projectWorkflowConfigKey(projectId))?.enabledStages;
  const qaMaxTotal = computeQaMaxTotalFromProtocol(active?.prompts.stage3.systemPrompt, active?.schemas.stage3);
  const isEdgeDt = active ? isEdgeDtCodebook(active.codebook as unknown as CodebookDef) : false;
  const hitlProvenance = mapHitlDecisionsToProvenance(deps.hitlDecisions?.listByPaper(projectId, targetRecordId) ?? []);

  let blindLockState = options.preloaded?.dataset?.blindLockState;
  let codingItem: LoadedCodingPaperItem | undefined = options.preloaded?.dataset?.items.find((it) => it.recordId === targetRecordId);
  if (!options.preloaded?.dataset) {
    blindLockState = resolveStage4BlindLockState(deps, projectId);
    const s4PvId = active ? resolveStageSourceVersion(deps.protocols, projectId, active.id, 'STAGE_4').sourceVersionId : null;
    codingItem = resolveSingleRecordCodingItem({
      raw, targetRecordId, lockedIds: blindLockState.lockedRecordIds,
      allRecordCodings, stage4ProtocolId: s4PvId ?? active?.id ?? null, stage2Enabled: enabledStages?.stage2,
    });
  }
  return ok(buildRecordJourneyDetailDto({
    raw, codingItem, blindLockState: blindLockState!, activeCodebookSha256: active?.contentSha256 ?? null,
    supersessionCount, enabledStages, qaMaxTotal, isEdgeDt, codebook: active?.codebook ?? null, hitlProvenance,
  }));
}
