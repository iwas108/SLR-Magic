import { computeEffectiveRetrievalState } from '@/domain/fulltext/fulltext-rules';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { EnabledStagesConfig } from '@/domain/project/workflow-config';
import {
  computeEffectiveScreeningStatus,
  isAwaitingHumanDecision,
  isStage1IncludedFinal,
} from '@/domain/screening/effective-status';
import type { EffectiveScreeningStatus } from '@/domain/screening/types';
import type { ScreeningContext } from './reporting-queries';
import { buildScreeningIndex, type ScreeningIndex } from './reporting-screening-index';

export interface ProcessedCanonicalResult {
  readonly stage1Decisions: Array<{
    recordId: string; decision?: 'INCLUDE' | 'EXCLUDE' | null; primaryReason?: string | null;
    isOtherMethods?: boolean; needsHuman?: boolean; source?: 'HUMAN' | 'AI' | 'UNSCREENED'; isModelOverridden?: boolean;
    outcomeStatus?: 'ASSESSED' | 'NOT_ASSESSED'; errorCode?: string | null;
  }>;
  readonly retrievalEvents: Array<{
    recordId: string; retrieved: boolean; reason?: string | null; isOtherMethods?: boolean; pending?: boolean;
  }>;
  readonly stage2Decisions: Array<{
    recordId: string; decision?: 'INCLUDE' | 'EXCLUDE' | null; primaryReason?: string | null;
    allReasons?: ReadonlyArray<string> | null; isOtherMethods?: boolean; needsHuman?: boolean;
    source?: 'HUMAN' | 'AI' | 'UNSCREENED'; isModelOverridden?: boolean;
    outcomeStatus?: 'ASSESSED' | 'NOT_ASSESSED'; errorCode?: string | null;
  }>;
  readonly stage3Decisions: Array<{
    recordId: string; decision?: 'INCLUDE' | 'EXCLUDE' | null; qaBand?: string | null;
    isOtherMethods?: boolean; outcomeStatus?: 'ASSESSED' | 'NOT_ASSESSED';
  }>;
  readonly finalIncludedRecordIds: Set<string>;
  readonly awaitingS1: number;
  readonly awaitingRet: number;
  readonly awaitingS2: number;
}

function extractRecordedNotRetrievedReason(
  events: ReadonlyArray<{ readonly status: string; readonly notRetrievedReason: string | null }> | undefined
): string | null {
  if (!events || events.length === 0) return null;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    if (ev && ev.status === 'NOT_RETRIEVED') {
      return ev.notRetrievedReason?.trim() || null;
    }
  }
  return null;
}

function computeOverrideFlag(status: EffectiveScreeningStatus): boolean {
  return Boolean(
    status.source === 'HUMAN' &&
      status.latestStageResult?.outcomeStatus !== 'NOT_ASSESSED' &&
      status.latestStageResult?.decision &&
      status.latestHumanDecision?.decision &&
      status.latestHumanDecision.decision !== status.latestStageResult.decision
  );
}

function processPostStage1Record(params: {
  readonly rec: CanonicalRecord;
  readonly idx: ScreeningIndex;
  readonly isOtherMethods: boolean;
  readonly retrievalEvents: ProcessedCanonicalResult['retrievalEvents'];
  readonly stage2Decisions: ProcessedCanonicalResult['stage2Decisions'];
  readonly stage3Decisions: ProcessedCanonicalResult['stage3Decisions'];
  readonly finalIncludedRecordIds: Set<string>;
  readonly enabledStages?: EnabledStagesConfig;
}): { readonly awaitingRetDelta: number; readonly awaitingS2Delta: number } {
  const { rec, idx, isOtherMethods, enabledStages } = params;
  const armFlag = isOtherMethods ? { isOtherMethods: true } : {};

  if (enabledStages?.stage2 === false) {
    params.retrievalEvents.push({ recordId: rec.id, retrieved: true, ...armFlag });
    params.stage2Decisions.push({
      recordId: rec.id, decision: 'INCLUDE', source: 'HUMAN', outcomeStatus: 'ASSESSED', ...armFlag,
    });
    if (enabledStages?.stage3 !== false) {
      const s3 = computeEffectiveScreeningStatus({
        recordId: rec.id, stageResults: idx.s3ResByRec.get(rec.id) ?? [], humanDecisions: idx.s3HumByRec.get(rec.id) ?? [],
      });
      params.stage3Decisions.push({
        recordId: rec.id, decision: s3.effectiveDecision, qaBand: s3.effectiveQaBand ?? null, outcomeStatus: s3.outcomeStatus, ...armFlag,
      });
    }
    params.finalIncludedRecordIds.add(rec.id);
    return { awaitingRetDelta: 0, awaitingS2Delta: 0 };
  }

  const recFiles = idx.filesByRec.get(rec.id);
  const recEvents = idx.eventsByRec.get(rec.id);
  if (!recFiles && !recEvents) {
    params.retrievalEvents.push({ recordId: rec.id, retrieved: false, pending: true, ...armFlag });
    return { awaitingRetDelta: 1, awaitingS2Delta: 0 };
  }

  const latestFile = recFiles && recFiles.length > 0 ? recFiles[recFiles.length - 1] : null;
  const decs = latestFile ? idx.decisionsByFile.get(latestFile.id) ?? [] : [];
  const ret = computeEffectiveRetrievalState({
    recordId: rec.id,
    events: recEvents ?? [],
    files: recFiles ?? [],
    pages: [],
    latestFileDecision: decs.length > 0 ? decs[decs.length - 1] : null,
  });
  const hasS2Results =
    (idx.s2ResByRec.get(rec.id)?.length ?? 0) > 0 ||
    (idx.s2HumByRec.get(rec.id)?.length ?? 0) > 0;

  if (hasS2Results || ret.status === 'RETRIEVED') {
    params.retrievalEvents.push({ recordId: rec.id, retrieved: true, ...armFlag });
  } else if (ret.status === 'NOT_RETRIEVED') {
    params.retrievalEvents.push({
      recordId: rec.id,
      retrieved: false,
      pending: false,
      reason: extractRecordedNotRetrievedReason(recEvents),
      ...armFlag,
    });
    return { awaitingRetDelta: 0, awaitingS2Delta: 0 };
  } else {
    params.retrievalEvents.push({ recordId: rec.id, retrieved: false, pending: true, ...armFlag });
    return { awaitingRetDelta: 1, awaitingS2Delta: 0 };
  }

  const s2 = computeEffectiveScreeningStatus({
    recordId: rec.id,
    stageResults: idx.s2ResByRec.get(rec.id) ?? [],
    humanDecisions: idx.s2HumByRec.get(rec.id) ?? [],
  });
  const s2Overridden = computeOverrideFlag(s2);
  if (s2.effectiveDecision === null || s2.outcomeStatus === 'NOT_ASSESSED') {
    params.stage2Decisions.push({
      recordId: rec.id,
      decision: null,
      needsHuman: s2.needsHuman,
      source: s2.source,
      isModelOverridden: s2Overridden,
      outcomeStatus: s2.outcomeStatus,
      errorCode: s2.errorCode ?? null,
      ...armFlag,
    });
    return { awaitingRetDelta: 0, awaitingS2Delta: 1 };
  }

  const awaitingS2Delta = s2.effectiveDecision === 'EXCLUDE' && s2.needsHuman ? 1 : 0;
  params.stage2Decisions.push({
    recordId: rec.id,
    decision: s2.effectiveDecision,
    primaryReason: s2.effectivePrimaryCode,
    allReasons: s2.effectiveAllCodes,
    needsHuman: s2.needsHuman,
    source: s2.source,
    isModelOverridden: s2Overridden,
    outcomeStatus: s2.outcomeStatus,
    errorCode: s2.errorCode ?? null,
    ...armFlag,
  });
  if (s2.effectiveDecision !== 'INCLUDE') {
    return { awaitingRetDelta: 0, awaitingS2Delta };
  }

  const s3 = computeEffectiveScreeningStatus({
    recordId: rec.id,
    stageResults: idx.s3ResByRec.get(rec.id) ?? [],
    humanDecisions: idx.s3HumByRec.get(rec.id) ?? [],
  });
  params.stage3Decisions.push({
    recordId: rec.id,
    decision: s3.effectiveDecision,
    qaBand: s3.effectiveQaBand ?? null,
    outcomeStatus: s3.outcomeStatus,
    ...armFlag,
  });
  params.finalIncludedRecordIds.add(rec.id);
  return { awaitingRetDelta: 0, awaitingS2Delta };
}

function processCanonicalArmRecords(
  armRecords: readonly CanonicalRecord[],
  ctx: ScreeningContext,
  isOtherMethods: boolean,
  existingIndex?: ScreeningIndex,
  enabledStages?: EnabledStagesConfig
): ProcessedCanonicalResult {
  const stage1Decisions: ProcessedCanonicalResult['stage1Decisions'] = [];
  const retrievalEvents: ProcessedCanonicalResult['retrievalEvents'] = [];
  const stage2Decisions: ProcessedCanonicalResult['stage2Decisions'] = [];
  const stage3Decisions: ProcessedCanonicalResult['stage3Decisions'] = [];
  const finalIncludedRecordIds = new Set<string>();
  const armFlag = isOtherMethods ? { isOtherMethods: true } : {};

  let awaitingS1 = 0;
  let awaitingRet = 0;
  let awaitingS2 = 0;
  const idx = existingIndex ?? buildScreeningIndex(ctx);

  for (const rec of armRecords) {
    const s1Res = idx.s1ResByRec.get(rec.id);
    const s1Hum = idx.s1HumByRec.get(rec.id);
    if (!s1Res && !s1Hum) {
      awaitingS1++;
      stage1Decisions.push({
        recordId: rec.id,
        decision: null,
        needsHuman: false,
        source: 'UNSCREENED',
        isModelOverridden: false,
        ...armFlag,
      });
      continue;
    }

    const s1 = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: s1Res ?? [],
      humanDecisions: s1Hum ?? [],
    });
    const isOverridden = computeOverrideFlag(s1);
    if (s1.effectiveDecision === null || s1.outcomeStatus === 'NOT_ASSESSED') {
      awaitingS1++;
      stage1Decisions.push({
        recordId: rec.id,
        decision: null,
        needsHuman: s1.needsHuman,
        source: s1.source,
        isModelOverridden: isOverridden,
        outcomeStatus: s1.outcomeStatus,
        errorCode: s1.errorCode ?? null,
        ...armFlag,
      });
      continue;
    }

    if (!isOtherMethods && isAwaitingHumanDecision(s1)) awaitingS1++;
    stage1Decisions.push({
      recordId: rec.id,
      decision: s1.effectiveDecision,
      primaryReason: s1.effectivePrimaryCode,
      needsHuman: s1.needsHuman,
      source: s1.source,
      isModelOverridden: isOverridden,
      outcomeStatus: s1.outcomeStatus,
      errorCode: s1.errorCode ?? null,
      ...armFlag,
    });
    if (!isStage1IncludedFinal(s1)) continue;

    const deltas = processPostStage1Record({
      rec,
      idx,
      isOtherMethods,
      retrievalEvents,
      stage2Decisions,
      stage3Decisions,
      finalIncludedRecordIds,
      enabledStages,
    });
    awaitingRet += deltas.awaitingRetDelta;
    awaitingS2 += deltas.awaitingS2Delta;
  }

  return {
    stage1Decisions,
    retrievalEvents,
    stage2Decisions,
    stage3Decisions,
    finalIncludedRecordIds,
    awaitingS1,
    awaitingRet,
    awaitingS2,
  };
}

export function processDbCanonicalRecords(
  dbCanonical: readonly CanonicalRecord[],
  ctx: ScreeningContext,
  existingIndex?: ScreeningIndex,
  enabledStages?: EnabledStagesConfig
): ProcessedCanonicalResult {
  return processCanonicalArmRecords(dbCanonical, ctx, false, existingIndex, enabledStages);
}

export function processOtherCanonicalRecords(
  otherCanonical: readonly CanonicalRecord[],
  ctx: ScreeningContext,
  existingIndex?: ScreeningIndex,
  enabledStages?: EnabledStagesConfig
): ProcessedCanonicalResult {
  return processCanonicalArmRecords(otherCanonical, ctx, true, existingIndex, enabledStages);
}
