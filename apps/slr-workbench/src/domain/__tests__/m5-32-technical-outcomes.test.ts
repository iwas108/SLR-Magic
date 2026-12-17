import { describe, expect, it } from 'vitest';
import {
  deriveScreeningFinalStatus,
  generateMethodsLogJson,
  generateScreeningLongCsv,
} from '../reporting/replication-bundle';
import {
  computeEffectiveScreeningStatus,
  isAwaitingHumanDecision,
  isStage1ExcludedFinal,
  isStage1IncludedFinal,
  isStage2ExcludedFinal,
  isStage2IncludedFinal,
  isTechnicalNotAssessedResult,
} from '../screening/effective-status';
import { computeRunTelemetry } from '../screening/run-telemetry';
import {
  isTechnicalErrorCode,
  TECHNICAL_ERROR_CODES,
  TECHNICAL_OUTCOME_STATUSES,
} from '../screening/technical-outcome-types';
import type { StageResult } from '../screening/types';

function makeStageResult(overrides: Partial<StageResult> = {}): StageResult {
  return {
    id: 'sr-1',
    projectId: 'proj-1',
    runId: 'run-1',
    llmCallId: 'call-1',
    recordId: 'rec-1',
    stage: 'STAGE_2',
    payload: { absent: true, outcome: 'NOT_ASSESSED', reason: 'PDF_LIMIT_EXCEEDED', errorCode: 'PDF_LIMIT_EXCEEDED' },
    derived: { decision: null, primaryCode: null, allCodes: [], needsHuman: true, needsHumanReasons: ['PDF_LIMIT_EXCEEDED'], quoteChecks: [] },
    decision: null,
    primaryCode: null,
    allCodes: [],
    qaTotal: null,
    qaBand: null,
    needsHuman: true,
    needsHumanReasons: ['PDF_LIMIT_EXCEEDED'],
    quoteChecks: [],
    outcomeStatus: 'NOT_ASSESSED',
    errorCode: 'PDF_LIMIT_EXCEEDED',
    createdAt: '2026-11-15T10:00:00.000Z',
    ...overrides,
  };
}

describe('M5.32 domain technical outcomes, effective status, and bundle helpers', () => {
  it('detects technical NOT_ASSESSED results and enforces human-awaiting and final-status guards', () => {
    expect(isTechnicalNotAssessedResult(null)).toBe(false);
    expect(isTechnicalNotAssessedResult({ outcomeStatus: 'ASSESSED' })).toBe(false);
    expect(isTechnicalNotAssessedResult({ outcomeStatus: 'NOT_ASSESSED' })).toBe(true);

    expect(isAwaitingHumanDecision({ source: 'HUMAN', needsHuman: false, outcomeStatus: 'NOT_ASSESSED' })).toBe(false);
    expect(isAwaitingHumanDecision({ source: 'AI', needsHuman: true, outcomeStatus: 'ASSESSED' })).toBe(true);
    expect(isAwaitingHumanDecision({ source: 'AI', needsHuman: false, outcomeStatus: 'NOT_ASSESSED' })).toBe(true);
    expect(isAwaitingHumanDecision({ source: 'AI', needsHuman: false, outcomeStatus: 'ASSESSED' })).toBe(false);
    expect(isAwaitingHumanDecision({ source: 'UNSCREENED', needsHuman: false, outcomeStatus: 'NOT_ASSESSED' })).toBe(false);

    const notAssessedInc = {
      source: 'AI' as const, needsHuman: false, effectiveDecision: 'INCLUDE' as const, outcomeStatus: 'NOT_ASSESSED' as const,
    };
    expect(isStage1IncludedFinal(notAssessedInc)).toBe(false);
    expect(isStage1ExcludedFinal({ ...notAssessedInc, effectiveDecision: 'EXCLUDE' })).toBe(false);
    expect(isStage2IncludedFinal({ source: 'HUMAN', needsHuman: false, effectiveDecision: 'INCLUDE', outcomeStatus: 'NOT_ASSESSED' })).toBe(false);
    expect(isStage2ExcludedFinal({ ...notAssessedInc, effectiveDecision: 'EXCLUDE' })).toBe(false);

    const effectiveTech = computeEffectiveScreeningStatus({ recordId: 'rec-1', stageResults: [makeStageResult()], humanDecisions: [] });
    expect(effectiveTech.outcomeStatus).toBe('NOT_ASSESSED');
    expect(effectiveTech.errorCode).toBe('PDF_LIMIT_EXCEEDED');
    expect(effectiveTech.effectiveDecision).toBeNull();
    expect(effectiveTech.needsHuman).toBe(true);

    const effectiveNoCode = computeEffectiveScreeningStatus({
      recordId: 'rec-1', stageResults: [makeStageResult({ errorCode: undefined })], humanDecisions: [],
    });
    expect(effectiveNoCode.outcomeStatus).toBe('NOT_ASSESSED');
    expect(effectiveNoCode.errorCode).toBeNull();

    const effectiveOverridden = computeEffectiveScreeningStatus({
      recordId: 'rec-1',
      stageResults: [makeStageResult()],
      humanDecisions: [{
        id: 'hd-1', projectId: 'proj-1', recordId: 'rec-1', stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
        decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], qaScoresJson: null, qaTotal: null, qaBand: null,
        rationale: 'Manually assessed oversized PDF', createdAt: '2026-11-15T11:00:00.000Z',
      }],
    });
    expect(effectiveOverridden.source).toBe('HUMAN');
    expect(effectiveOverridden.outcomeStatus).toBe('ASSESSED');
    expect(effectiveOverridden.errorCode).toBeNull();
    expect(effectiveOverridden.effectiveDecision).toBe('EXCLUDE');
    expect(isStage2ExcludedFinal(effectiveOverridden)).toBe(true);

    const effectiveUnscreened = computeEffectiveScreeningStatus({ recordId: 'rec-unscreened', stageResults: [], humanDecisions: [] });
    expect(effectiveUnscreened.source).toBe('UNSCREENED');
    expect(effectiveUnscreened.outcomeStatus).toBe('NOT_ASSESSED');
    expect(effectiveUnscreened.errorCode).toBeNull();
  });

  it('derives screening_long final status, CSV columns, methods log remediation summary, and run telemetry', () => {
    expect(deriveScreeningFinalStatus({ stage1Decision: 'NOT_ASSESSED', retrievalStatus: null, notRetrievedReason: null, stage2Decision: null }).code).toBe('AWAITING_STAGE_1');
    expect(deriveScreeningFinalStatus({ stage1Decision: 'INCLUDE', retrievalStatus: 'RETRIEVED', notRetrievedReason: null, stage2Decision: 'NOT_ASSESSED' }).code).toBe('AWAITING_STAGE_2');
    expect(deriveScreeningFinalStatus({ stage1Decision: 'INCLUDE', retrievalStatus: 'RETRIEVED', notRetrievedReason: null, stage2Decision: 'EXCLUDE', stage2NeedsHuman: true }).code).toBe('AWAITING_STAGE_2');
    expect(deriveScreeningFinalStatus({ stage1Decision: 'INCLUDE', retrievalStatus: 'RETRIEVED', notRetrievedReason: null, stage2Decision: 'EXCLUDE', stage2NeedsHuman: false }).code).toBe('EXCLUDED_STAGE_2');

    const csv = generateScreeningLongCsv([
      {
        recordId: 'r1', title: 'Oversized Paper', authors: 'Author', year: 2026, doi: '10.1000/test',
        stage1Decision: 'INCLUDE', stage1Reason: null, stage1Quote: null, stage2Decision: 'NOT_ASSESSED',
        stage2Reason: null, stage3Decision: null, stage3QaBand: null, finalStatus: 'AWAITING_STAGE_2',
        finalStatusLabel: 'Awaiting (Stage 2 assessment)', outcomeStatus: 'NOT_ASSESSED', technicalErrorCode: 'PDF_LIMIT_EXCEEDED',
      },
      {
        recordId: 'r2', title: 'Included Paper', authors: null, year: null, doi: null,
        stage1Decision: 'INCLUDE', stage1Reason: null, stage1Quote: null, stage2Decision: 'INCLUDE',
        stage2Reason: null, stage3Decision: 'INCLUDE', stage3QaBand: 'HIGH', finalStatus: 'INCLUDED',
        finalStatusLabel: 'Included study',
      },
    ]);
    expect(csv).toContain('Final_Status,Final_Status_Label,Outcome_Status,Technical_Error_Code');
    expect(csv).toContain('r1,DATABASES,Oversized Paper,Author,2026,10.1000/test,IMPORTED,INCLUDE,,,NOT_ASSESSED,,,,AWAITING_STAGE_2,Awaiting (Stage 2 assessment),NOT_ASSESSED,PDF_LIMIT_EXCEEDED');

    expect(JSON.parse(generateMethodsLogJson([], [])).technicalErrorRemediation).toBeUndefined();
    expect(JSON.parse(generateMethodsLogJson([], [{ eventId: 'ev-1', dryRunHash: 'abc' }])).technicalErrorRemediation).toHaveLength(1);

    const telemetry = computeRunTelemetry({
      run: {
        totalJobs: 2, completedJobs: 2, failedJobs: 0, budgetCapUsd: 10, spentUsd: 0,
        createdAt: '2026-11-15T10:00:00.000Z', startedAt: '2026-11-15T10:00:00.000Z', finishedAt: '2026-11-15T10:01:00.000Z',
      },
      calls: [],
      outcomes: {
        totalResults: 2, includeCount: 1, excludeCount: 0, needsHumanCount: 1, codeCounts: {},
        multiCriterionCount: 0, verifiedQuotesCount: 0, unverifiedQuotesCount: 0, validCount: 0,
        invalidCount: 0, cutoffCount: 0, notAssessedCount: 1,
      },
      runningJobsCount: 0, queuedJobsCount: 0, nowMs: Date.parse('2026-11-15T10:01:00.000Z'),
    });
    expect(telemetry.notAssessedCount).toBe(1);
    expect(telemetry.excludeCount).toBe(0);
  });

  it('validates technical outcome statuses and error codes constants and guard', () => {
    expect(TECHNICAL_OUTCOME_STATUSES).toEqual(['ASSESSED', 'NOT_ASSESSED']);
    expect(TECHNICAL_ERROR_CODES).toContain('PDF_LIMIT_EXCEEDED');
    expect(isTechnicalErrorCode('PDF_LIMIT_EXCEEDED')).toBe(true);
    expect(isTechnicalErrorCode('LLM_HTTP_ERROR')).toBe(true);
    expect(isTechnicalErrorCode('UNKNOWN_CODE')).toBe(false);
    expect(isTechnicalErrorCode(123)).toBe(false);
    expect(isTechnicalErrorCode(null)).toBe(false);
  });
});
