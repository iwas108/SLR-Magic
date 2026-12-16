import { describe, expect, it } from 'vitest';
import type { HumanDecision, StageResult } from '@/domain/screening/types';
import { computeD38PoolReadiness, type D38RetrievalReadinessStatus } from '../validation/independent-core-readiness';

function mkSr(recordId: string, stage: 'STAGE_1' | 'STAGE_2', decision: 'INCLUDE' | 'EXCLUDE' | null, outcomeStatus: 'ASSESSED' | 'NOT_ASSESSED' = 'ASSESSED', needsHuman = false): StageResult {
  return {
    id: `sr-${stage}-${recordId}`,
    projectId: 'p1',
    runId: 'run-1',
    llmCallId: 'call-1',
    recordId,
    stage,
    payload: {},
    derived: {},
    decision,
    outcomeStatus,
    errorCode: outcomeStatus === 'NOT_ASSESSED' ? 'LLM_TIMEOUT' : null,
    primaryCode: decision === 'EXCLUDE' ? 'EC-6' : 'NONE',
    allCodes: [],
    qaTotal: null,
    qaBand: null,
    needsHuman,
    needsHumanReasons: [],
    quoteChecks: [],
    createdAt: '2026-11-28T00:00:00Z',
  };
}

function mkHum(recordId: string, stage: 'STAGE_1' | 'STAGE_2', decision: 'INCLUDE' | 'EXCLUDE'): HumanDecision {
  return {
    id: `hum-${stage}-${recordId}`,
    projectId: 'p1',
    recordId,
    stage,
    mode: 'STANDARD',
    sampleId: null,
    decision,
    primaryCode: 'NONE',
    allCodes: [],
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: 'ok',
    protocolVersionId: 'pv1',
    createdAt: '2026-11-28T01:00:00Z',
  };
}

describe('computeD38PoolReadiness (100% branch coverage)', () => {
  it('categorizes awaiting Stage 1, retrieval, Stage 2, NOT_ASSESSED, missing PDF/AI, and all D38 exclusions', () => {
    const ids = [
      'elig-full',
      'elig-nopdf-noai',
      'await-s1-unscreened',
      'await-s1-needshuman',
      's1-excl',
      'await-ret',
      'not-ret',
      'await-s2',
      's2-not-assessed',
      's2-excl',
      'excl-pilot',
      'excl-superseded',
      'excl-exposed',
      'REC4HCEGGZ7',
    ];

    const s1Res = new Map<string, readonly StageResult[]>([
      ['await-s1-needshuman', [mkSr('await-s1-needshuman', 'STAGE_1', 'EXCLUDE', 'ASSESSED', true)]],
      ['s1-excl', [mkSr('s1-excl', 'STAGE_1', 'EXCLUDE', 'ASSESSED', false)]],
    ]);
    const s1Hum = new Map<string, readonly HumanDecision[]>();
    for (const id of ['elig-full', 'elig-nopdf-noai', 'await-ret', 'not-ret', 'await-s2', 's2-not-assessed', 's2-excl', 'excl-pilot', 'excl-superseded', 'excl-exposed', 'REC4HCEGGZ7']) {
      s1Hum.set(id, [mkHum(id, 'STAGE_1', 'INCLUDE')]);
    }

    const s2Res = new Map<string, readonly StageResult[]>([
      ['s2-not-assessed', [mkSr('s2-not-assessed', 'STAGE_2', null, 'NOT_ASSESSED', false)]],
      ['s2-excl', [mkSr('s2-excl', 'STAGE_2', 'EXCLUDE', 'ASSESSED', false)]],
    ]);
    const s2Hum = new Map<string, readonly HumanDecision[]>();
    for (const id of ['elig-full', 'elig-nopdf-noai', 'excl-pilot', 'excl-superseded', 'excl-exposed', 'REC4HCEGGZ7']) {
      s2Hum.set(id, [mkHum(id, 'STAGE_2', 'INCLUDE')]);
    }

    const retrievalStatus = new Map<string, D38RetrievalReadinessStatus>([
      ['not-ret', 'NOT_RETRIEVED'],
      ['await-s2', 'RETRIEVED'],
    ]);

    const res = computeD38PoolReadiness({
      qualifyingArmRecordIds: new Set(ids),
      stage1ResultsByRecord: s1Res,
      stage1HumanByRecord: s1Hum,
      stage2ResultsByRecord: s2Res,
      stage2HumanByRecord: s2Hum,
      retrievalStatusByRecord: retrievalStatus,
      eligibleFileRecordIds: new Set(['elig-full']),
      aiStage4CodedRecordIds: new Set(['elig-full']),
      pilotRecordIds: new Set(['excl-pilot']),
      supersededSampleMemberIds: new Set(['excl-superseded']),
      exposedBeforeCutoffIds: new Set(['excl-exposed']),
    });

    expect(res.eligibleRecordIds).toEqual(['elig-full', 'elig-nopdf-noai']);
    expect(res.readiness).toEqual({
      poolScope: 'OTHER_METHODS_ONLY',
      totalOtherMethodsCanonical: 14,
      eligiblePoolCount: 2,
      awaitingStage1Count: 2,
      awaitingRetrievalCount: 1,
      awaitingStage2Count: 1,
      notAssessedStage2Count: 1,
      includesWithoutEligiblePdfCount: 1,
      includesWithoutAiStage4Count: 1,
      excludedExposedBeforeCutoffCount: 1,
      excludedSupersededMemberCount: 1,
      excludedPilotCount: 1,
      excludedOutOfScopeIdCount: 1,
      totalAwaitingCount: 5,
      hasAwaitingWork: true,
      isReadyToFreeze: false,
    });
  });

  it('marks readiness isReadyToFreeze=true when awaiting=0 and eligible>=1, and false when empty', () => {
    const ready = computeD38PoolReadiness({
      qualifyingArmRecordIds: new Set(['r1']),
      stage1ResultsByRecord: new Map(),
      stage1HumanByRecord: new Map([['r1', [mkHum('r1', 'STAGE_1', 'INCLUDE')]]]),
      stage2ResultsByRecord: new Map(),
      stage2HumanByRecord: new Map([['r1', [mkHum('r1', 'STAGE_2', 'INCLUDE')]]]),
      retrievalStatusByRecord: new Map([['r1', 'RETRIEVED']]),
      eligibleFileRecordIds: new Set(['r1']),
      aiStage4CodedRecordIds: new Set(['r1']),
      pilotRecordIds: new Set(),
      supersededSampleMemberIds: new Set(),
      exposedBeforeCutoffIds: new Set(),
      excludedIdSuffixes: ['CUSTOM'],
    });
    expect(ready.readiness.isReadyToFreeze).toBe(true);
    expect(ready.readiness.hasAwaitingWork).toBe(false);

    const empty = computeD38PoolReadiness({
      qualifyingArmRecordIds: new Set(),
      stage1ResultsByRecord: new Map(),
      stage1HumanByRecord: new Map(),
      stage2ResultsByRecord: new Map(),
      stage2HumanByRecord: new Map(),
      retrievalStatusByRecord: new Map(),
      eligibleFileRecordIds: new Set(),
      aiStage4CodedRecordIds: new Set(),
      pilotRecordIds: new Set(),
      supersededSampleMemberIds: new Set(),
      exposedBeforeCutoffIds: new Set(),
    });
    expect(empty.readiness.isReadyToFreeze).toBe(false);
    expect(empty.readiness.hasAwaitingWork).toBe(false);
  });
});
