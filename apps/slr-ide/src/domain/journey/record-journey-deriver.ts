import { computeEffectiveRetrievalState, type RetrievalEvent, type StoredFile } from '@/domain/fulltext/fulltext-rules';
import type { FileCheckDecisionRecord } from '@/domain/fulltext/pdf-checks';
import {
  computeEffectiveScreeningStatus, isStage1ExcludedFinal, isStage1IncludedFinal, isStage2ExcludedFinal, isStage2IncludedFinal,
} from '@/domain/screening/effective-status';
import type { EnabledStagesConfig } from '@/domain/project/workflow-config';
import type { EffectiveScreeningStatus, HumanDecision, StageResult } from '@/domain/screening/types';
import type { JourneyBucketId, JourneyRecordRowDto, JourneyStepBadge } from './types';

export interface DeriveRecordJourneyInput {
  readonly recordId: string;
  readonly title: string;
  readonly authors: string;
  readonly year: number | null;
  readonly doi: string | null;
  readonly arm: 'DATABASES' | 'OTHER_METHODS';
  readonly sourceDb: string;
  readonly canonicalIntoId: string | null;
  readonly primaryStudyRecordId: string | null;
  readonly isBenchmark: boolean;
  readonly s1Results: readonly StageResult[];
  readonly s1Human: readonly HumanDecision[];
  readonly s2Results: readonly StageResult[];
  readonly s2Human: readonly HumanDecision[];
  readonly s3Results: readonly StageResult[];
  readonly s3Human: readonly HumanDecision[];
  readonly qaMaxTotal?: number;
  readonly enabledStages?: EnabledStagesConfig;
  readonly retrievalEvents: readonly RetrievalEvent[];
  readonly files: readonly StoredFile[];
  readonly fileCheckDecisions: readonly FileCheckDecisionRecord[];
  readonly coding: { readonly status: 'CODED' | 'PENDING' | 'WITHHELD_D38' | 'COMPANION_D23' | 'NA'; readonly rCount: number | null };
}

function resolveActor(st: EffectiveScreeningStatus): JourneyRecordRowDto['decisionActor'] {
  if (st.source === 'UNSCREENED') return 'UNSCREENED';
  if (st.source === 'AI') return 'AI_ONLY';
  const aiDec = st.latestStageResult?.outcomeStatus !== 'NOT_ASSESSED' ? st.latestStageResult?.decision : null;
  if (aiDec && st.latestHumanDecision?.decision && aiDec !== st.latestHumanDecision.decision) return 'HUMAN_OVERRIDDEN';
  return 'HUMAN_CONFIRMED';
}

const buildStep = (stage: JourneyStepBadge['stage'], status: JourneyStepBadge['status'], summary: string): JourneyStepBadge => ({
  stage, status, summary,
});

function buildStage1ExitRow(input: DeriveRecordJourneyInput, buckets: JourneyBucketId[], s1: EffectiveScreeningStatus, s1Actor: JourneyRecordRowDto['decisionActor'], isOther: boolean): JourneyRecordRowDto {
  const s1Excluded = isStage1ExcludedFinal(s1);
  const isNotAssessed = s1.source === 'AI' && s1.outcomeStatus === 'NOT_ASSESSED';
  const s1Step = s1Excluded ? buildStep('S1', 'EXCLUDED', String(s1.effectivePrimaryCode))
    : isNotAssessed ? buildStep('S1', 'NOT_ASSESSED', s1.errorCode ?? 'Not assessed')
      : buildStep('S1', 'PENDING', s1.needsHuman ? 'Awaiting human' : 'Awaiting Stage 1');
  if (s1Excluded && !isOther) buckets.push('db_excluded_s1');
  const terminalBucket: JourneyBucketId = s1Excluded && !isOther ? 'db_excluded_s1' : isOther ? 'other_identified' : 'db_screened';
  return {
    recordId: input.recordId, shortId: input.recordId.slice(-8), title: input.title, authors: input.authors, year: input.year,
    doi: input.doi, arm: input.arm, sourceDb: input.sourceDb, canonicalIntoId: null, primaryStudyRecordId: input.primaryStudyRecordId,
    isBenchmark: input.isBenchmark, terminalBucket,
    terminalLabel: s1Excluded ? `Stage 1 excluded (${String(s1.effectivePrimaryCode)})` : s1Step.summary,
    primaryReason: s1.effectivePrimaryCode, decisionActor: s1Actor, qaBand: null, codingStatus: 'NA', rCount: null,
    buckets: Array.from(new Set(buckets)),
    steps: [buildStep('IN', 'PASSED', input.sourceDb), buildStep('DEDUP', 'PASSED', 'Canonical'), s1Step, buildStep('RET', 'SKIPPED', 'Stopped at Stage 1'), buildStep('S2', 'SKIPPED', 'Stopped at Stage 1'), buildStep('S3', 'SKIPPED', 'Stopped at Stage 1'), buildStep('S4', 'SKIPPED', 'Stopped at Stage 1')],
  };
}

function buildRetrievalExitRow(input: DeriveRecordJourneyInput, buckets: JourneyBucketId[], s1Actor: JourneyRecordRowDto['decisionActor'], isOther: boolean, isNotRetrieved: boolean): JourneyRecordRowDto {
  const notRetEv = [...input.retrievalEvents].reverse().find((e) => e.status === 'NOT_RETRIEVED');
  const reason = notRetEv?.notRetrievedReason ?? 'Pending retrieval';
  if (isNotRetrieved && !isOther) buckets.push('db_not_retrieved');
  const terminalBucket: JourneyBucketId = isNotRetrieved && !isOther ? 'db_not_retrieved' : isOther ? 'other_sought' : 'db_sought';
  return {
    recordId: input.recordId, shortId: input.recordId.slice(-8), title: input.title, authors: input.authors, year: input.year,
    doi: input.doi, arm: input.arm, sourceDb: input.sourceDb, canonicalIntoId: null, primaryStudyRecordId: input.primaryStudyRecordId,
    isBenchmark: input.isBenchmark, terminalBucket,
    terminalLabel: isNotRetrieved ? `Not retrieved (${reason})` : 'Awaiting retrieval',
    primaryReason: reason, decisionActor: s1Actor, qaBand: null, codingStatus: 'NA', rCount: null,
    buckets: Array.from(new Set(buckets)),
    steps: [buildStep('IN', 'PASSED', input.sourceDb), buildStep('DEDUP', 'PASSED', 'Canonical'), buildStep('S1', 'PASSED', 'Included'), buildStep('RET', isNotRetrieved ? 'NOT_RETRIEVED' : 'PENDING', reason), buildStep('S2', 'SKIPPED', 'No full text'), buildStep('S3', 'SKIPPED', 'No full text'), buildStep('S4', 'SKIPPED', 'No full text')],
  };
}

function buildStage2ExitRow(input: DeriveRecordJourneyInput, buckets: JourneyBucketId[], s2: EffectiveScreeningStatus, s2Actor: JourneyRecordRowDto['decisionActor'], s1Actor: JourneyRecordRowDto['decisionActor'], isOther: boolean, latestFile: StoredFile | null): JourneyRecordRowDto {
  const s2Excluded = isStage2ExcludedFinal(s2);
  const isNotAssessed = s2.source === 'AI' && s2.outcomeStatus === 'NOT_ASSESSED';
  const s2Step = s2Excluded ? buildStep('S2', 'EXCLUDED', String(s2.effectivePrimaryCode))
    : isNotAssessed ? buildStep('S2', 'NOT_ASSESSED', s2.errorCode ?? 'Not assessed')
      : buildStep('S2', 'PENDING', s2.needsHuman ? 'Awaiting human' : 'Awaiting Stage 2');
  if (s2Excluded && !isOther) buckets.push('db_excluded_s2');
  const terminalBucket: JourneyBucketId = s2Excluded && !isOther ? 'db_excluded_s2' : isOther ? 'other_assessed' : 'db_assessed';
  return {
    recordId: input.recordId, shortId: input.recordId.slice(-8), title: input.title, authors: input.authors, year: input.year,
    doi: input.doi, arm: input.arm, sourceDb: input.sourceDb, canonicalIntoId: null, primaryStudyRecordId: input.primaryStudyRecordId,
    isBenchmark: input.isBenchmark, terminalBucket,
    terminalLabel: s2Excluded ? `Stage 2 excluded (${String(s2.effectivePrimaryCode)})` : s2Step.summary,
    primaryReason: s2.effectivePrimaryCode, decisionActor: s2Actor !== 'UNSCREENED' ? s2Actor : s1Actor, qaBand: null, codingStatus: 'NA', rCount: null,
    buckets: Array.from(new Set(buckets)),
    steps: [buildStep('IN', 'PASSED', input.sourceDb), buildStep('DEDUP', 'PASSED', 'Canonical'), buildStep('S1', 'PASSED', 'Included'), buildStep('RET', 'PASSED', latestFile ? `${latestFile.pageCount ?? '?'} pp.` : 'Retrieved'), s2Step, buildStep('S3', 'SKIPPED', 'Stopped at Stage 2'), buildStep('S4', 'SKIPPED', 'Stopped at Stage 2')],
  };
}

function buildIncludedJourneyRow(input: DeriveRecordJourneyInput, buckets: JourneyBucketId[], s2Actor: JourneyRecordRowDto['decisionActor'], s2Disabled: boolean, isOther: boolean, latestFile: StoredFile | null): JourneyRecordRowDto {
  buckets.push(isOther ? 'other_included' : 'db_included', 'total_included');
  const isCompanion = input.primaryStudyRecordId !== null;
  const s3 = computeEffectiveScreeningStatus({ recordId: input.recordId, stageResults: input.s3Results, humanDecisions: input.s3Human });
  const qaBand = s3.effectiveQaBand ?? null;
  const qaTotal = s3.effectiveQaTotal ?? null;
  const qaLabel = qaTotal !== null
    ? (input.qaMaxTotal && input.qaMaxTotal > 0 ? `QA: ${qaTotal}/${input.qaMaxTotal} (${qaBand})` : `QA: ${qaTotal} (${qaBand})`)
    : `QA: ${qaBand}`;
  const s3Disabled = input.enabledStages?.stage3 === false;
  const s4Disabled = input.enabledStages?.stage4 === false;
  const s3Step = isCompanion ? buildStep('S3', 'COMPANION', `Via ${input.primaryStudyRecordId!.slice(-8)}`)
    : s3Disabled ? buildStep('S3', 'SKIPPED', 'Stage 3 disabled')
      : qaBand ? buildStep('S3', 'PASSED', qaLabel) : buildStep('S3', 'PENDING', 'Awaiting QA');
  if (qaBand && !isCompanion && !s3Disabled) buckets.push('s3_appraised');

  const cStatus = input.coding.status;
  const s4Label = input.coding.rCount !== null ? `Coded (${input.coding.rCount} R)` : 'Coded';
  const s4Step = isCompanion || cStatus === 'COMPANION_D23' ? buildStep('S4', 'COMPANION', 'Companion study')
    : s4Disabled ? buildStep('S4', 'SKIPPED', 'Stage 4 disabled')
      : cStatus === 'WITHHELD_D38' ? buildStep('S4', 'WITHHELD', 'Blind locked')
        : cStatus === 'CODED' ? buildStep('S4', 'PASSED', s4Label) : buildStep('S4', 'PENDING', 'Pending coding');
  const terminalBucket: JourneyBucketId = isCompanion || cStatus === 'COMPANION_D23' ? 'total_included'
    : cStatus === 'CODED' ? 's4_coded' : cStatus === 'WITHHELD_D38' ? 's4_withheld' : 's4_pending';
  buckets.push(terminalBucket);

  return {
    recordId: input.recordId, shortId: input.recordId.slice(-8), title: input.title, authors: input.authors, year: input.year,
    doi: input.doi, arm: input.arm, sourceDb: input.sourceDb, canonicalIntoId: null, primaryStudyRecordId: input.primaryStudyRecordId,
    isBenchmark: input.isBenchmark, terminalBucket,
    terminalLabel: isCompanion ? 'Included companion' : s4Step.summary,
    primaryReason: qaBand ? qaLabel : null, decisionActor: s2Actor, qaBand, qaTotal,
    codingStatus: isCompanion ? 'COMPANION_D23' : cStatus, rCount: input.coding.rCount,
    buckets: Array.from(new Set(buckets)),
    steps: [
      buildStep('IN', 'PASSED', input.sourceDb),
      buildStep('DEDUP', 'PASSED', 'Canonical'),
      buildStep('S1', 'PASSED', 'Included'),
      buildStep('RET', s2Disabled && !latestFile ? 'SKIPPED' : 'PASSED', latestFile ? `${latestFile.pageCount ?? '?'} pp.` : s2Disabled ? 'Not required' : 'Retrieved'),
      s2Disabled ? buildStep('S2', 'SKIPPED', 'Stage 2 disabled') : buildStep('S2', isCompanion ? 'COMPANION' : 'PASSED', isCompanion ? 'Companion' : 'Included'),
      s3Step,
      s4Step,
    ],
  };
}

export function deriveRecordJourneyRow(input: DeriveRecordJourneyInput): JourneyRecordRowDto {
  const shortId = input.recordId.slice(-8);
  const isOther = input.arm === 'OTHER_METHODS';
  const buckets: JourneyBucketId[] = [isOther ? 'other_identified' : 'db_identified'];

  if (input.canonicalIntoId !== null) {
    buckets.push('post_import_merged');
    return {
      recordId: input.recordId, shortId, title: input.title, authors: input.authors, year: input.year,
      doi: input.doi, arm: input.arm, sourceDb: input.sourceDb, canonicalIntoId: input.canonicalIntoId,
      primaryStudyRecordId: input.primaryStudyRecordId, isBenchmark: input.isBenchmark,
      terminalBucket: 'post_import_merged', terminalLabel: `Merged into ${input.canonicalIntoId.slice(-8)}`,
      primaryReason: 'Duplicate record merged', decisionActor: 'UNSCREENED', qaBand: null, codingStatus: 'NA', rCount: null, buckets,
      steps: [buildStep('IN', 'PASSED', input.sourceDb), buildStep('DEDUP', 'MERGED', `Merged → ${input.canonicalIntoId.slice(-8)}`), buildStep('S1', 'SKIPPED', 'Merged'), buildStep('RET', 'SKIPPED', 'Merged'), buildStep('S2', 'SKIPPED', 'Merged'), buildStep('S3', 'SKIPPED', 'Merged'), buildStep('S4', 'SKIPPED', 'Merged')],
    };
  }

  buckets.push(isOther ? 'other_identified' : 'db_screened');
  const s1 = computeEffectiveScreeningStatus({ recordId: input.recordId, stageResults: input.s1Results, humanDecisions: input.s1Human });
  const s1Actor = resolveActor(s1);
  if (!isStage1IncludedFinal(s1)) return buildStage1ExitRow(input, buckets, s1, s1Actor, isOther);

  const s2Disabled = input.enabledStages?.stage2 === false;
  const latestFile = input.files[input.files.length - 1] ?? null;
  let s2Actor = s1Actor;
  if (!s2Disabled) {
    buckets.push(isOther ? 'other_sought' : 'db_sought');
    const ret = computeEffectiveRetrievalState({
      recordId: input.recordId, events: input.retrievalEvents, files: input.files, pages: [],
      latestFileDecision: input.fileCheckDecisions[input.fileCheckDecisions.length - 1] ?? null,
    });
    const hasS2 = input.s2Results.length > 0 || input.s2Human.length > 0;
    if (!hasS2 && ret.status !== 'RETRIEVED') {
      return buildRetrievalExitRow(input, buckets, s1Actor, isOther, ret.status === 'NOT_RETRIEVED');
    }
    buckets.push(isOther ? 'other_assessed' : 'db_assessed');
    const s2 = computeEffectiveScreeningStatus({ recordId: input.recordId, stageResults: input.s2Results, humanDecisions: input.s2Human });
    s2Actor = resolveActor(s2);
    if (!isStage2IncludedFinal(s2)) return buildStage2ExitRow(input, buckets, s2, s2Actor, s1Actor, isOther, latestFile);
  }

  return buildIncludedJourneyRow(input, buckets, s2Actor, s2Disabled, isOther, latestFile);
}
