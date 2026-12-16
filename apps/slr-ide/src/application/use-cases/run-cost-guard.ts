import type { CanonicalRecord } from '@/domain/identification/types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import {
  drawStratifiedRandomSample,
  type DrawStratifiedRandomSampleOutput,
} from '@/domain/screening/stratified-sample';
import { resolveSampleSeed } from './run-repeat-validator';
import { listEligibleCanonicalRecordsForStage } from './run-stage-helper';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import { loadStage2PilotSample } from './stage2-pilot-helper';
import { loadStage3_4PilotSample } from './pilot-sample-use-cases';
import { indexByRecord } from './validation-workbench-helper';
import type { RunTargetScope, ScreeningUseCaseDeps } from './screening-dto';

export {
  computeRunConfirmationHash,
  buildCanonicalRunSettings,
  registerRunConfirmationToken,
  consumeRunConfirmationToken,
  clearConfirmationTokensForTesting,
  type CanonicalRunConfirmationSettings,
  type BuildCanonicalRunSettingsParams,
} from './run-confirmation-tokens';

export function resolveRecordSearchArms(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  records: readonly CanonicalRecord[]
): ReadonlyMap<string, string> {
  const searches = deps.identification.listSearches(projectId);
  const batches = deps.identification.listBatches(projectId);
  const sources = deps.identification.listRecordSources(projectId);

  const searchArmById = new Map<string, string>();
  for (const s of searches) {
    searchArmById.set(s.id, s.searchArm);
  }
  const batchArmById = new Map<string, string>();
  for (const b of batches) {
    const arm = searchArmById.get(b.searchId);
    if (arm) batchArmById.set(b.id, arm);
  }

  const recordPrimaryArm = new Map<string, string>();
  const recordFallbackArm = new Map<string, string>();
  for (const src of sources) {
    if (!src.recordId) continue;
    const arm = batchArmById.get(src.batchId);
    if (!arm) continue;
    if (src.status === 'PRIMARY' && !recordPrimaryArm.has(src.recordId)) {
      recordPrimaryArm.set(src.recordId, arm);
    } else if (!recordFallbackArm.has(src.recordId)) {
      recordFallbackArm.set(src.recordId, arm);
    }
  }

  const result = new Map<string, string>();
  for (const r of records) {
    result.set(
      r.id,
      recordPrimaryArm.get(r.id) ?? recordFallbackArm.get(r.id) ?? 'UNASSIGNED'
    );
  }
  return result;
}

function drawRandomSampleFromUnscreened(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  unscreened: readonly CanonicalRecord[],
  maxRecords?: number,
  sampleSeed?: string
): {
  readonly records: CanonicalRecord[];
  readonly randomSample: DrawStratifiedRandomSampleOutput | null;
} {
  const armMap = resolveRecordSearchArms(deps, projectId, unscreened);
  const drawRes = drawStratifiedRandomSample({
    candidates: unscreened.map((r) => ({
      id: r.id,
      searchArm: armMap.get(r.id) ?? 'UNASSIGNED',
    })),
    targetSize: Math.max(0, maxRecords ?? 0), // invariant-ok: optional maxRecords defaults to 0 for validation
    seed: sampleSeed ?? '',
  });
  if (!drawRes.ok) {
    return { records: [], randomSample: null };
  }
  const chosenIds = new Set(drawRes.value.selectedRecordIds);
  const sortedRecords = unscreened
    .filter((r) => chosenIds.has(r.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  return {
    records: sortedRecords,
    randomSample: drawRes.value,
  };
}

export function selectTargetRecordsWithSampleMetadata(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4',
  targetScope: RunTargetScope,
  maxRecords?: number,
  protocolVersionId?: string,
  sampleSeed?: string,
  primaryRunId?: string | null
): {
  readonly records: CanonicalRecord[];
  readonly randomSample: DrawStratifiedRandomSampleOutput | null;
  readonly error?: string;
  readonly skippedRecords?: ReadonlyArray<{ readonly recordId: string; readonly title: string; readonly reason: string }>;
  readonly sampleId?: string | null;
  readonly sourceRunId?: string | null;
} {
  const activePvId = protocolVersionId ?? selectActiveProtocolVersion(deps.protocols.listByProject(projectId))?.id ?? '';
  const pool = listEligibleCanonicalRecordsForStage(deps, projectId, stage, activePvId);
  const codingRepo = (deps as { coding?: { listAllCurrent(pid: string): ReadonlyArray<{ recordId: string; codingRole?: string | null }> } }).coding;
  const codingRecords = stage === 'STAGE_4' && codingRepo ? codingRepo.listAllCurrent(projectId) : [];
  const codedRecordIds = new Set(codingRecords.filter((c) => c.codingRole !== 'BLIND_CORE_CHECK').map((c) => c.recordId));
  const stageSourceId = resolveStageSourceVersion(deps.protocols, projectId, activePvId, stage).sourceVersionId;
  const stageResults = stage === 'STAGE_4' ? [] : deps.screening.listStageResults(projectId, stage, stageSourceId);
  const humanDecisions = stage === 'STAGE_4' ? [] : deps.screening.listHumanDecisions(projectId, stage);
  const resByRec = indexByRecord(stageResults);
  const humByRec = indexByRecord(humanDecisions);
  const EMPTY_ARR: never[] = [];
  const tags = deps.identification.listRecordTags(projectId);
  const benchmarkIds = new Set(tags.filter((t) => t.tag === 'benchmark').map((t) => t.recordId));
  const isUnscreened = (recordId: string): boolean =>
    stage === 'STAGE_4'
      ? !codedRecordIds.has(recordId)
      : computeEffectiveScreeningStatus({
          recordId,
          stageResults: resByRec.get(recordId) ?? EMPTY_ARR,
          humanDecisions: humByRec.get(recordId) ?? EMPTY_ARR,
        }).source === 'UNSCREENED';

  const isNotAssessed = (recordId: string): boolean => {
    if (stage === 'STAGE_4') {
      if (codedRecordIds.has(recordId)) return false;
      const runs = deps.screening.listRuns(projectId).filter((r) => r.stage === 'STAGE_4');
      return runs.some((r) =>
        deps.screening.listJobsByRun(projectId, r.id).some(
          (j) => j.recordId === recordId && (j.status === 'FAILED' || j.status === 'CANCELLED')
        )
      );
    }
    const eff = computeEffectiveScreeningStatus({
      recordId,
      stageResults: resByRec.get(recordId) ?? EMPTY_ARR,
      humanDecisions: humByRec.get(recordId) ?? EMPTY_ARR,
    });
    return eff.source === 'AI' && eff.outcomeStatus === 'NOT_ASSESSED';
  };

  if (targetScope === 'BENCHMARK_ONLY') {
    return { records: pool.filter((r) => benchmarkIds.has(r.id)), randomSample: null };
  }
  if (targetScope === 'NOT_ASSESSED_ONLY') {
    return { records: pool.filter((r) => isNotAssessed(r.id)), randomSample: null };
  }
  if (targetScope === 'ALL_UNSCREENED') {
    return { records: pool.filter((r) => isUnscreened(r.id)), randomSample: null };
  }
  if (targetScope === 'REPEAT_SAMPLE') {
    let screened = pool.filter((r) => !isUnscreened(r.id));
    if (primaryRunId) {
      const primaryResults = deps.screening.listStageResultsByRun(projectId, primaryRunId);
      const priIds = new Set(primaryResults.map((r) => r.recordId));
      screened = pool.filter((r) => priIds.has(r.id));
    }
    if (screened.length === 0) {
      return { records: [], randomSample: null, error: 'No screened records found to repeat.' };
    }
    const targetCount =
      typeof maxRecords === 'number' && maxRecords > 0
        ? maxRecords
        : Math.max(1, Math.ceil(screened.length * 0.05));
    const effectiveSeed = resolveSampleSeed(deps, sampleSeed);
    return drawRandomSampleFromUnscreened(deps, projectId, screened, targetCount, effectiveSeed);
  }
  if (targetScope === 'RANDOM_SAMPLE') {
    const unscreened = pool.filter((r) => isUnscreened(r.id));
    if (unscreened.length === 0) {
      return { records: [], randomSample: null, error: 'No unscreened records. Use Repeat sample for a repeat run.' };
    }
    return drawRandomSampleFromUnscreened(deps, projectId, unscreened, maxRecords, sampleSeed);
  }
  if (targetScope === 'STAGE2_PILOT_82') {
    const pilot = loadStage2PilotSample(deps, projectId);
    if (!pilot) {
      return {
        records: [], randomSample: null,
        error: 'No Stage 2 pilot sample drawn yet. Draw the Stage 2 pilot on the Validation screen before running STAGE2_PILOT_82.',
      };
    }
    const poolById = new Map(pool.map((r) => [r.id, r]));
    const allRecords = deps.identification.listRecords(projectId);
    const recMap = new Map(allRecords.map((r) => [r.id, r]));
    const targetRecords: CanonicalRecord[] = [];
    const skippedRecords: Array<{ recordId: string; title: string; reason: string }> = [];

    const s1PvId = resolveStageSourceVersion(deps.protocols, projectId, activePvId, 'STAGE_1').sourceVersionId;
    const s1Results = deps.screening.listStageResults(projectId, 'STAGE_1', s1PvId);
    const s1Human = deps.screening.listHumanDecisions(projectId, 'STAGE_1');
    const s1ResByRec = indexByRecord(s1Results);
    const s1HumByRec = indexByRecord(s1Human);

    for (const recId of pilot.recordIds) {
      const poolRec = poolById.get(recId);
      if (poolRec) {
        targetRecords.push(poolRec);
      } else {
        const rawRec = recMap.get(recId);
        const title = rawRec?.title ?? recId;
        const s1 = computeEffectiveScreeningStatus({
          recordId: recId,
          stageResults: s1ResByRec.get(recId) ?? EMPTY_ARR,
          humanDecisions: s1HumByRec.get(recId) ?? EMPTY_ARR,
        });
        const reason = s1.effectiveDecision !== 'INCLUDE'
          ? 'Not included in inherited Stage 1 pool'
          : 'PDF missing or ineligible';
        skippedRecords.push({ recordId: recId, title, reason });
      }
    }

    const prevPilotRun = deps.screening.listRuns(projectId).find(
      (r) => r.stage === 'STAGE_2' && (r.runKind === 'PILOT' || r.sampleId === pilot.sample.id)
    );

    return {
      records: targetRecords,
      skippedRecords: skippedRecords.length > 0 ? skippedRecords : undefined,
      sampleId: pilot.sample.id,
      sourceRunId: prevPilotRun?.id ?? null,
      randomSample: {
        selectedRecordIds: targetRecords.map((r) => r.id),
        populationSize: pilot.sample.populationSize,
        targetSize: pilot.sample.targetSize,
        seed: pilot.sample.seed,
        strata: [],
      },
    };
  }
  if (targetScope === 'STAGE3_4_PILOT') {
    const pilot = loadStage3_4PilotSample(deps, projectId);
    if (!pilot) {
      return {
        records: [],
        randomSample: null,
        error: 'No Stage 3 & 4 pilot sample drawn yet. Create the pilot sample on the Validation screen before running STAGE3_4_PILOT.',
      };
    }
    const poolById = new Map(pool.map((r) => [r.id, r]));
    const allRecords = deps.identification.listRecords(projectId);
    const recMap = new Map(allRecords.map((r) => [r.id, r]));
    const targetRecords: CanonicalRecord[] = [];
    const skippedRecords: Array<{ recordId: string; title: string; reason: string }> = [];

    for (const recId of pilot.recordIds) {
      const poolRec = poolById.get(recId);
      if (poolRec) targetRecords.push(poolRec);
      else skippedRecords.push({ recordId: recId, title: recMap.get(recId)?.title ?? recId, reason: 'Not eligible for current stage or missing full text' });
    }
    return {
      records: targetRecords,
      skippedRecords: skippedRecords.length > 0 ? skippedRecords : undefined,
      sampleId: pilot.sample.id,
      randomSample: {
        selectedRecordIds: targetRecords.map((r) => r.id), populationSize: pilot.sample.populationSize,
        targetSize: pilot.sample.targetSize, seed: pilot.sample.seed, strata: [],
      },
    };
  }
  if (targetScope === 'CUSTOM_LIMIT') {
    return { records: pool.slice(0, Math.max(0, maxRecords ?? 0)), randomSample: null }; // invariant-ok: optional maxRecords defaults to 0 for slice bounds
  }
  return { records: pool, randomSample: null };
}

export function selectTargetRecordsForStage(
  deps: ScreeningUseCaseDeps, projectId: string, stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4',
  targetScope: RunTargetScope, maxRecords?: number, protocolVersionId?: string, sampleSeed?: string, primaryRunId?: string | null
): CanonicalRecord[] {
  return selectTargetRecordsWithSampleMetadata(deps, projectId, stage, targetScope, maxRecords, protocolVersionId, sampleSeed, primaryRunId).records;
}

export function selectTargetRecordsForStage1(
  deps: ScreeningUseCaseDeps, projectId: string, targetScope: RunTargetScope,
  maxRecords?: number, protocolVersionId?: string, sampleSeed?: string, primaryRunId?: string | null
): CanonicalRecord[] {
  return selectTargetRecordsForStage(deps, projectId, 'STAGE_1', targetScope, maxRecords, protocolVersionId, sampleSeed, primaryRunId);
}
