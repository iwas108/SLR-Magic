import type { CanonicalRecord } from '@/domain/identification/types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import {
  computeEffectiveScreeningStatus,
  isStage2IncludedFinal,
} from '@/domain/screening/effective-status';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import {
  planIndependentCoreReplacements,
  verifiesOriginalDrawOrder,
  type ReplacementPopulationSource,
} from '@/domain/validation/independent-core-replacement';
import type { SampleMemberRecord, SampleRecord } from '@/domain/validation/types';
import {
  loadActiveIndependentCoreRecordIds,
  loadIndependentCoreProvenance,
  type IndependentCoreProvenance,
} from './independent-core-provenance';
import { resolveD38OtherMethodsPoolAndReadiness } from './independent-core-pool-use-case';
import { loadStage3_4PilotSample } from './pilot-sample-use-cases';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import { listStage4IncludedCanonicalRecords } from './run-stage-helper';
import type { ValidationUseCaseDeps } from './validation-dto';
import { indexByRecord } from './validation-workbench-helper';

export {
  loadActiveIndependentCoreRecordIds,
  loadIndependentCoreProvenance,
  type IndependentCoreProvenance,
};

function nextId(deps: Pick<ValidationUseCaseDeps, 'clock'>): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

function resolveBasePopulationWithSource(params: {
  readonly deps: ValidationUseCaseDeps;
  readonly projectId: string;
  readonly sample: SampleRecord;
  readonly provenance: IndependentCoreProvenance;
  readonly members: readonly SampleMemberRecord[];
  readonly allRecords: readonly CanonicalRecord[];
  readonly excludedIds: ReadonlySet<string>;
  readonly currentIncludeIds: readonly string[];
}): { readonly populationRecordIds: string[]; readonly populationSource: ReplacementPopulationSource } {
  if (params.provenance.storedDrawPopulationIds && params.provenance.storedDrawPopulationIds.length > 0) {
    return {
      populationRecordIds: Array.from(new Set(params.provenance.storedDrawPopulationIds)).sort(),
      populationSource: 'STORED',
    };
  }
  if (params.provenance.priorReplacementPopulation && params.provenance.priorReplacementPopulation.ids.length > 0) {
    return {
      populationRecordIds: Array.from(new Set(params.provenance.priorReplacementPopulation.ids)).sort(),
      populationSource: params.provenance.priorReplacementPopulation.source,
    };
  }

  const activePvId = selectActiveProtocolVersion(params.deps.protocols.listByProject(params.projectId))?.id ?? '';
  const s1SourceId = resolveStageSourceVersion(params.deps.protocols, params.projectId, activePvId, 'STAGE_1').sourceVersionId;
  const s2SourceId = resolveStageSourceVersion(params.deps.protocols, params.projectId, activePvId, 'STAGE_2').sourceVersionId;
  const cutoff = params.sample.createdAt;
  const beforeCutoff = <T extends { readonly createdAt: string; readonly recordId: string }>(rows: readonly T[]) =>
    indexByRecord(rows.filter((r) => r.createdAt <= cutoff));

  const s1Res = beforeCutoff(params.deps.screening.listStageResults(params.projectId, 'STAGE_1', s1SourceId));
  const s1Hum = beforeCutoff(params.deps.screening.listHumanDecisions(params.projectId, 'STAGE_1'));
  const s2Res = beforeCutoff(params.deps.screening.listStageResults(params.projectId, 'STAGE_2', s2SourceId));
  const s2Hum = beforeCutoff(params.deps.screening.listHumanDecisions(params.projectId, 'STAGE_2'));
  const EMPTY: never[] = [];

  const historical = params.allRecords
    .filter((rec) => rec.canonicalIntoId === null && !rec.primaryStudyRecordId && !params.excludedIds.has(rec.id))
    .filter((rec) => {
      const s1 = computeEffectiveScreeningStatus({ recordId: rec.id, stageResults: s1Res.get(rec.id) ?? EMPTY, humanDecisions: s1Hum.get(rec.id) ?? EMPTY });
      if (s1.effectiveDecision !== 'INCLUDE') return false;
      const s2 = computeEffectiveScreeningStatus({ recordId: rec.id, stageResults: s2Res.get(rec.id) ?? EMPTY, humanDecisions: s2Hum.get(rec.id) ?? EMPTY });
      return isStage2IncludedFinal(s2);
    })
    .map((r) => r.id)
    .sort();

  const originalMembers = params.members.filter((m) => m.sampleOrder <= params.sample.targetSize);
  if (
    verifiesOriginalDrawOrder({
      candidatePopulationIds: historical,
      seed: params.sample.seed,
      originalDrawnMembers: originalMembers,
    })
  ) {
    return { populationRecordIds: historical, populationSource: 'RECONSTRUCTED_VERIFIED' };
  }

  const originalMemberIds = originalMembers.map((m) => m.recordId);
  const codedRecordIds = params.deps.coding.listAll(params.projectId).map((c) => c.recordId);
  const canonicalSet = new Set(params.allRecords.filter((r) => r.canonicalIntoId === null && !r.primaryStudyRecordId).map((r) => r.id));
  const fallbackPool = Array.from(
    new Set([...params.currentIncludeIds, ...originalMemberIds, ...codedRecordIds.filter((id) => canonicalSet.has(id))])
  )
    .filter((id) => !params.excludedIds.has(id))
    .sort();

  const verifiedFallback = verifiesOriginalDrawOrder({
    candidatePopulationIds: fallbackPool,
    seed: params.sample.seed,
    originalDrawnMembers: originalMembers,
  });
  return {
    populationRecordIds: fallbackPool,
    populationSource: verifiedFallback ? 'RECONSTRUCTED_VERIFIED' : 'FALLBACK',
  };
}

function buildIneligibilityReasonMap(
  deps: ValidationUseCaseDeps,
  projectId: string,
  members: readonly SampleMemberRecord[],
  recordById: ReadonlyMap<string, CanonicalRecord>,
  includeSet: ReadonlySet<string>,
  poolScope?: string | null
): Map<string, string> {
  const reasons = new Map<string, string>();
  const activePvId = selectActiveProtocolVersion(deps.protocols.listByProject(projectId))?.id ?? '';
  const s2SourceId = resolveStageSourceVersion(deps.protocols, projectId, activePvId, 'STAGE_2').sourceVersionId;
  const s2Res = indexByRecord(deps.screening.listStageResults(projectId, 'STAGE_2', s2SourceId));
  const s2Hum = indexByRecord(deps.screening.listHumanDecisions(projectId, 'STAGE_2'));

  for (const m of members) {
    if (includeSet.has(m.recordId)) continue;
    const rec = recordById.get(m.recordId);
    if (!rec || rec.canonicalIntoId !== null || rec.primaryStudyRecordId) {
      reasons.set(m.recordId, 'Merged or linked as companion report');
      continue;
    }
    const s2 = computeEffectiveScreeningStatus({
      recordId: m.recordId,
      stageResults: s2Res.get(m.recordId) ?? [],
      humanDecisions: s2Hum.get(m.recordId) ?? [],
    });
    const codeSuffix = s2.effectivePrimaryCode && s2.effectivePrimaryCode !== 'NONE' ? ` (${s2.effectivePrimaryCode})` : '';
    if (s2.effectiveDecision === 'EXCLUDE') {
      reasons.set(m.recordId, `Excluded at Stage 2${codeSuffix}`);
    } else if (s2.source !== 'HUMAN') {
      reasons.set(m.recordId, 'Stage 2 inclusion no longer final human INCLUDE');
    } else if (poolScope === 'OTHER_METHODS_ONLY') {
      reasons.set(m.recordId, 'No longer eligible in D38 other-methods pool');
    } else {
      reasons.set(m.recordId, 'Excluded at Stage 1 or no longer eligible');
    }
  }
  return reasons;
}

export function replaceIneligibleIndependentCoreDraws(
  deps: ValidationUseCaseDeps,
  projectId: string
): Result<{
  readonly sample: SampleRecord;
  readonly withdrawnCount: number;
  readonly replacedCount: number;
  readonly activeCount: number;
  readonly shortfall: number;
  readonly populationSource: ReplacementPopulationSource;
}> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project '${projectId}' was not found.`);
  }
  const sample = deps.validation
    .listSamples(projectId)
    .find((s) => s.sampleType === 'STAGE4_INDEPENDENT_CORE' && !s.supersededAt);
  if (!sample) return err('NOT_FOUND', 'No Stage 4 independent core-field sample found.');

  const allRecords = deps.identification.listRecords(projectId);
  const recordById = new Map(allRecords.map((r) => [r.id, r]));
  const titleMap = new Map(allRecords.map((r) => [r.id, r.title]));
  const members = deps.validation.listSampleMembers(projectId, sample.id);
  const currentPilotIds = loadStage3_4PilotSample(deps, projectId)?.recordIds ?? [];
  const provenance = loadIndependentCoreProvenance(deps, projectId, sample, titleMap, currentPilotIds);

  const d38 =
    sample.poolScope === 'OTHER_METHODS_ONLY'
      ? resolveD38OtherMethodsPoolAndReadiness(deps, projectId)
      : null;
  const currentIncludes = d38
    ? d38.eligibleRecords
    : listStage4IncludedCanonicalRecords(deps, projectId, { requireActiveFile: false });
  const currentIncludeIds = currentIncludes.map((r) => r.id);
  const includeSet = new Set(currentIncludeIds);
  const pilotExcludedIds = Array.from(new Set([...provenance.pilotExcludedRecordIds, ...currentPilotIds]));
  const excludedIds = new Set([...pilotExcludedIds, ...provenance.manualExcludedRecordIds]);

  const { populationRecordIds: basePopulationRecordIds, populationSource } = resolveBasePopulationWithSource({
    deps, projectId, sample, provenance, members, allRecords, excludedIds, currentIncludeIds,
  });
  const reasonMap = buildIneligibilityReasonMap(deps, projectId, members, recordById, includeSet, sample.poolScope);

  const planRes = planIndependentCoreReplacements({
    seed: sample.seed,
    targetSize: sample.targetSize,
    existingMembers: members,
    existingWithdrawals: provenance.withdrawals,
    existingReplacements: provenance.replacements,
    basePopulationRecordIds,
    currentStage2IncludeIds: currentIncludeIds,
    pilotExcludedRecordIds: pilotExcludedIds,
    manualExcludedRecordIds: provenance.manualExcludedRecordIds,
    ineligibilityReasonByRecordId: reasonMap,
  });
  if (!planRes.ok) return planRes;

  const nowIso = deps.clock.nowIso();
  for (const w of planRes.value.withdrawals) {
    deps.auditEvents.insertProjectScoped(projectId, {
      id: nextId(deps),
      eventType: 'SAMPLE_MEMBER_WITHDRAWN',
      entityType: 'sample',
      entityId: sample.id,
      payloadJson: JSON.stringify({ sampleId: sample.id, recordId: w.recordId, sampleOrder: w.sampleOrder, status: 'WITHDRAWN_INELIGIBLE', reason: w.reason, withdrawnAt: nowIso }),
      createdAt: nowIso,
    });
  }

  const newMembers: SampleMemberRecord[] = planRes.value.replacements.map((rep) => ({
    id: nextId(deps),
    projectId,
    sampleId: sample.id,
    recordId: rep.recordId,
    sampleOrder: rep.sampleOrder,
    createdAt: nowIso,
  }));
  deps.validation.appendSampleMembers(projectId, sample.id, newMembers);

  const shouldPersistPop = !provenance.storedDrawPopulationIds && !provenance.priorReplacementPopulation;
  planRes.value.replacements.forEach((rep, idx) => {
    deps.auditEvents.insertProjectScoped(projectId, {
      id: nextId(deps),
      eventType: 'SAMPLE_MEMBER_REPLACED',
      entityType: 'sample',
      entityId: sample.id,
      payloadJson: JSON.stringify({
        sampleId: sample.id,
        recordId: rep.recordId,
        sampleOrder: rep.sampleOrder,
        replacesSampleOrder: rep.replacesSampleOrder,
        replacesRecordId: rep.replacesRecordId,
        population_source: populationSource,
        reason: rep.reason,
        seed: sample.seed,
        permutationIndex: rep.permutationIndex,
        drawnAt: nowIso,
        ...(shouldPersistPop && idx === 0 ? { basePopulationRecordIds } : {}),
      }),
      createdAt: nowIso,
    });
  });

  return ok({
    sample,
    withdrawnCount: planRes.value.withdrawals.length,
    replacedCount: planRes.value.replacements.length,
    activeCount: planRes.value.activeCountAfter,
    shortfall: planRes.value.shortfall,
    populationSource,
  });
}
