import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  FulltextRepositoryPort,
  IdentificationRepositoryPort,
  ProtocolRepositoryPort,
  ScreeningRepositoryPort,
  ValidationRepositoryPort,
} from '@/application/ports';
import type { CodingRepositoryPort } from '@/application/ports/coding-ports';
import { isBlindCoreCodingRole } from '@/domain/coding/types';
import { computeEffectiveRetrievalState } from '@/domain/fulltext/fulltext-rules';
import type { CanonicalRecord } from '@/domain/identification/types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import type {
  MethodsLogIndependentCoreAudit,
  MethodsLogIndependentCoreSampleAudit,
} from '@/domain/reporting/types';
import { computeIndependentCoreAgreement } from '@/domain/validation/independent-core-check';
import {
  classifyD38OtherMethodsArmRecordIds,
  findExposedBeforeCutoffRecordIds,
} from '@/domain/validation/independent-core-pool';
import {
  computeD38PoolReadiness,
  type D38RetrievalReadinessStatus,
} from '@/domain/validation/independent-core-readiness';
import type { IndependentCorePoolReadiness, SampleRecord } from '@/domain/validation/types';
import { loadIndependentCoreProvenance } from './independent-core-provenance';
import { collectCorePairs, collectFrozenPairsForSupersededSample } from './independent-core-supersession';
import { loadStage3_4PilotSample } from './pilot-sample-use-cases';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import { buildLatestEligibleFileMap } from './run-stage-helper';
import { indexByRecord } from './validation-workbench-helper';

export interface D38PoolResolutionDeps {
  readonly validation?: ValidationRepositoryPort;
  readonly coding?: CodingRepositoryPort;
  readonly protocols?: ProtocolRepositoryPort;
  readonly identification?: IdentificationRepositoryPort;
  readonly screening?: ScreeningRepositoryPort;
  readonly fulltexts?: FulltextRepositoryPort;
  readonly auditEvents?: AuditEventRepositoryPort;
  readonly appSettings?: AppSettingsRepositoryPort;
}

export interface D38PoolResolutionResult {
  readonly qualifyingArmRecordIds: ReadonlySet<string>;
  readonly eligibleRecords: readonly CanonicalRecord[];
  readonly eligibleRecordIds: readonly string[];
  readonly outOfScopeCandidates: readonly CanonicalRecord[];
  readonly pilotExcludedRecords: readonly CanonicalRecord[];
  readonly supersededSampleMemberIds: ReadonlySet<string>;
  readonly exposedBeforeCutoffIds: ReadonlySet<string>;
  readonly readiness: IndependentCorePoolReadiness;
}

export function getD38ExposureCutoffMs(): number {
  return new Date(2026, 10, 27, 0, 0, 0, 0).getTime();
}

export function resolveD38OtherMethodsPoolAndReadiness(
  deps: Required<
    Pick<
      D38PoolResolutionDeps,
      'identification' | 'screening' | 'fulltexts' | 'protocols' | 'validation' | 'coding'
    >
  >,
  projectId: string,
  options?: { readonly exposureCutoffMs?: number }
): D38PoolResolutionResult {
  const listMeta = (deps.identification.listRecordMetadata ?? deps.identification.listRecords).bind(deps.identification);
  const records = listMeta(projectId);
  const recordById = new Map(records.map((r) => [r.id, r]));
  const qualifyingArmRecordIds = classifyD38OtherMethodsArmRecordIds({
    searches: deps.identification.listSearches(projectId),
    batches: deps.identification.listBatches(projectId),
    records,
    recordSources: deps.identification.listRecordSources(projectId),
  });

  const activePvId = selectActiveProtocolVersion(deps.protocols.listByProject(projectId))?.id ?? '';
  const s1SourceId = resolveStageSourceVersion(deps.protocols, projectId, activePvId, 'STAGE_1').sourceVersionId;
  const s2SourceId = resolveStageSourceVersion(deps.protocols, projectId, activePvId, 'STAGE_2').sourceVersionId;
  const listSummary = (deps.screening.listStageResultsSummary ?? deps.screening.listStageResults).bind(deps.screening);
  const s1ResByRec = indexByRecord(listSummary(projectId, 'STAGE_1', s1SourceId));
  const s1HumByRec = indexByRecord(deps.screening.listHumanDecisions(projectId, 'STAGE_1'));
  const s2ResByRec = indexByRecord(listSummary(projectId, 'STAGE_2', s2SourceId));
  const s2HumByRec = indexByRecord(deps.screening.listHumanDecisions(projectId, 'STAGE_2'));

  const eligibleFileMap = buildLatestEligibleFileMap(deps, projectId);
  const eligibleFileRecordIds = new Set(eligibleFileMap.keys());
  const eventsByRec = new Map<string, ReturnType<FulltextRepositoryPort['listRetrievalEvents']>>();
  for (const ev of deps.fulltexts.listRetrievalEvents(projectId)) {
    const list = eventsByRec.get(ev.recordId) ?? [];
    list.push(ev);
    eventsByRec.set(ev.recordId, list);
  }
  const filesByRec = new Map<string, ReturnType<FulltextRepositoryPort['listFiles']>>();
  for (const f of deps.fulltexts.listFiles(projectId)) {
    const list = filesByRec.get(f.recordId) ?? [];
    list.push(f);
    filesByRec.set(f.recordId, list);
  }
  const latestDecisionByFile = new Map<string, ReturnType<FulltextRepositoryPort['listFileCheckDecisions']>[number]>();
  for (const d of deps.fulltexts.listFileCheckDecisions(projectId)) {
    latestDecisionByFile.set(d.fileId, d);
  }

  const retrievalStatusByRecord = new Map<string, D38RetrievalReadinessStatus>();
  for (const recId of qualifyingArmRecordIds) {
    const recFiles = filesByRec.get(recId) ?? [];
    const latestFile = recFiles[recFiles.length - 1] ?? null;
    const ret = computeEffectiveRetrievalState({
      recordId: recId,
      events: eventsByRec.get(recId) ?? [],
      files: eligibleFileMap.has(recId) ? [eligibleFileMap.get(recId)!] : recFiles,
      pages: [],
      latestFileDecision: latestFile ? (latestDecisionByFile.get(latestFile.id) ?? null) : null,
    });
    if (ret.status === 'NOT_RETRIEVED') {
      retrievalStatusByRecord.set(recId, 'NOT_RETRIEVED');
    } else if (eligibleFileRecordIds.has(recId)) {
      retrievalStatusByRecord.set(recId, 'RETRIEVED');
    } else {
      retrievalStatusByRecord.set(recId, 'AWAITING_RETRIEVAL');
    }
  }

  const allCoding = deps.coding.listAll(projectId);
  const aiStage4CodedRecordIds = new Set(
    allCoding
      .filter(
        (c) =>
          c.supersededBy === null &&
          !isBlindCoreCodingRole(c.codingRole) &&
          c.coderType === 'AI' &&
          (c.status === 'VALID' || c.status === 'VALID_WITH_FLAGS')
      )
      .map((c) => c.recordId)
  );
  const pilotRecordIds = new Set(
    loadStage3_4PilotSample({ validation: deps.validation, screening: deps.screening }, projectId)?.recordIds ?? []
  );
  const supersededSampleMemberIds = new Set<string>();
  for (const s of deps.validation.listSamples(projectId)) {
    if (s.sampleType === 'STAGE4_INDEPENDENT_CORE' && s.supersededAt) {
      for (const m of deps.validation.listSampleMembers(projectId, s.id)) {
        supersededSampleMemberIds.add(m.recordId);
      }
    }
  }
  const exposureCutoffMs = options?.exposureCutoffMs ?? getD38ExposureCutoffMs();
  const exposedBeforeCutoffIds = findExposedBeforeCutoffRecordIds(allCoding, exposureCutoffMs);

  const { eligibleRecordIds, readiness } = computeD38PoolReadiness({
    qualifyingArmRecordIds,
    stage1ResultsByRecord: s1ResByRec,
    stage1HumanByRecord: s1HumByRec,
    stage2ResultsByRecord: s2ResByRec,
    stage2HumanByRecord: s2HumByRec,
    retrievalStatusByRecord,
    eligibleFileRecordIds,
    aiStage4CodedRecordIds,
    pilotRecordIds,
    supersededSampleMemberIds,
    exposedBeforeCutoffIds,
  });

  const eligibleSet = new Set(eligibleRecordIds);
  const eligibleRecords = eligibleRecordIds
    .map((id) => recordById.get(id))
    .filter((r): r is CanonicalRecord => Boolean(r));
  const outOfScopeCandidates = records.filter(
    (r) => r.canonicalIntoId === null && !r.primaryStudyRecordId && !eligibleSet.has(r.id)
  );
  const pilotExcludedRecords = Array.from(pilotRecordIds)
    .map((id) => recordById.get(id))
    .filter((r): r is CanonicalRecord => Boolean(r));

  return {
    qualifyingArmRecordIds,
    eligibleRecords,
    eligibleRecordIds,
    outOfScopeCandidates,
    pilotExcludedRecords,
    supersededSampleMemberIds,
    exposedBeforeCutoffIds,
    readiness,
  };
}

function toSampleAuditEntry(params: {
  readonly deps: Required<Pick<D38PoolResolutionDeps, 'validation' | 'coding' | 'auditEvents' | 'protocols' | 'identification'>>;
  readonly projectId: string;
  readonly sample: SampleRecord;
  readonly activeProtoId: string | null;
  readonly blindLocked: boolean;
}): MethodsLogIndependentCoreSampleAudit {
  const { deps, projectId, sample, activeProtoId, blindLocked } = params;
  const allRecords = deps.identification.listRecords(projectId);
  const recordById = new Map(allRecords.map((r) => [r.id, r]));
  const titleMap = new Map(allRecords.map((r) => [r.id, r.title]));
  const prov = loadIndependentCoreProvenance(deps, projectId, sample, titleMap);
  const isSuperseded = Boolean(sample.supersededAt);
  const { pairs } = isSuperseded
    ? collectFrozenPairsForSupersededSample(deps, projectId, sample, prov, recordById)
    : collectCorePairs(deps, projectId, prov.activeMembers, recordById, activeProtoId);
  const codebook = selectActiveProtocolVersion(deps.protocols.listByProject(projectId))?.codebook ?? { fields: [] };
  const pairedPapers = isSuperseded
    ? computeIndependentCoreAgreement(codebook as unknown as import('@/domain/coding/validate').CodebookDef, pairs, prov.activeMembers.length).pairedPapers
    : (blindLocked ? 0 : pairs.length);

  return {
    sampleId: sample.id,
    status: isSuperseded ? 'SUPERSEDED' : 'ACTIVE',
    seed: sample.seed,
    targetSize: sample.targetSize,
    populationSize: sample.populationSize,
    poolScope: sample.poolScope ?? 'ALL_STAGE2_INCLUDES',
    poolFrozenAt: sample.poolFrozenAt ?? prov.poolFrozenAt ?? null,
    populationSha256: prov.populationSha256 ?? null,
    activeCount: prov.activeMembers.length,
    withdrawnCount: prov.withdrawals.length,
    pairedPapers,
    blindLocked: isSuperseded ? false : blindLocked,
    createdAt: sample.createdAt,
    supersededAt: sample.supersededAt ?? null,
    supersededByDecision: sample.supersededByDecision ?? null,
    supersededReason: sample.supersededReason ?? null,
  };
}

export function buildIndependentCoreMethodsLogAudit(
  deps: D38PoolResolutionDeps,
  projectId: string,
  lockState: { readonly preDrawLockActive: boolean; readonly lockedRecordIds: ReadonlySet<string>; readonly activeSampleLocked: boolean }
): MethodsLogIndependentCoreAudit | null {
  if (!deps.validation || !deps.coding || !deps.auditEvents || !deps.protocols || !deps.identification) {
    return null;
  }
  const samples = deps.validation
    .listSamples(projectId)
    .filter((s) => s.sampleType === 'STAGE4_INDEPENDENT_CORE');
  if (samples.length === 0 && !lockState.preDrawLockActive) {
    return null;
  }

  const fullDeps = deps as Required<Pick<D38PoolResolutionDeps, 'validation' | 'coding' | 'auditEvents' | 'protocols' | 'identification'>>;
  const activeProtoId = selectActiveProtocolVersion(fullDeps.protocols.listByProject(projectId))?.id ?? null;
  const activeSampleRec = samples.find((s) => !s.supersededAt) ?? null;
  const supersededSampleRecs = samples.filter((s) => Boolean(s.supersededAt));

  return {
    preDrawBlindLockActive: lockState.preDrawLockActive,
    preDrawBlindLockedCount: lockState.preDrawLockActive ? lockState.lockedRecordIds.size : 0,
    activeSample: activeSampleRec
      ? toSampleAuditEntry({
          deps: fullDeps,
          projectId,
          sample: activeSampleRec,
          activeProtoId,
          blindLocked: lockState.activeSampleLocked,
        })
      : null,
    supersededSamples: supersededSampleRecs.map((s) =>
      toSampleAuditEntry({
        deps: fullDeps,
        projectId,
        sample: s,
        activeProtoId,
        blindLocked: false,
      })
    ),
  };
}
