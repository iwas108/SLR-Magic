import { describe, expect, it } from 'vitest';
import { computeEffectiveScreeningStatus } from '../screening/effective-status';
import type { HumanDecision, StageResult } from '../screening/types';

describe('M5.7.1 Effective Status Record Isolation', () => {
  it('correctly filters results and decisions by recordId when multi-record lists are provided', () => {
    const r1Result = {
      id: 'sr-r1', projectId: 'p1', runId: 'run1', llmCallId: 'c1', recordId: 'r1',
      stage: 'STAGE_1', decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [],
      qaTotal: null, qaBand: null, needsHuman: false,
    } as unknown as StageResult;

    const r2Result = {
      id: 'sr-r2', projectId: 'p1', runId: 'run1', llmCallId: 'c2', recordId: 'r2',
      stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'],
      qaTotal: null, qaBand: null, needsHuman: false,
    } as unknown as StageResult;

    const r3Result = {
      id: 'sr-r3', projectId: 'p1', runId: 'run1', llmCallId: 'c3', recordId: 'r3',
      stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: 'EC-2', allCodes: ['EC-2'],
      qaTotal: null, qaBand: null, needsHuman: false,
    } as unknown as StageResult;

    // Unit test where first element belongs to record and later elements belong to other records:
    // must return record's own latest result (r1: INCLUDE), not the last element in the list (r3: EXCLUDE EC-2)
    const statusWithMixedList = computeEffectiveScreeningStatus({
      recordId: 'r1',
      stageResults: [r1Result, r2Result, r3Result],
      humanDecisions: [],
    });
    expect(statusWithMixedList.source).toBe('AI');
    expect(statusWithMixedList.effectiveDecision).toBe('INCLUDE');
    expect(statusWithMixedList.effectivePrimaryCode).toBe('NONE');
    expect(statusWithMixedList.latestStageResult?.recordId).toBe('r1');

    // Verify multiple results for target record interspersed with other records:
    // must return target record's own latest result
    const r1LatestResult = {
      id: 'sr-r1-latest', projectId: 'p1', runId: 'run2', llmCallId: 'c4', recordId: 'r1',
      stage: 'STAGE_1', decision: 'EXCLUDE', primaryCode: 'EC-3', allCodes: ['EC-3'],
      qaTotal: null, qaBand: null, needsHuman: false,
    } as unknown as StageResult;
    const statusWithInterleaved = computeEffectiveScreeningStatus({
      recordId: 'r1',
      stageResults: [r1Result, r2Result, r1LatestResult, r3Result],
      humanDecisions: [],
    });
    expect(statusWithInterleaved.source).toBe('AI');
    expect(statusWithInterleaved.effectiveDecision).toBe('EXCLUDE');
    expect(statusWithInterleaved.effectivePrimaryCode).toBe('EC-3');
    expect(statusWithInterleaved.latestStageResult?.id).toBe('sr-r1-latest');

    // Unit test with a one-element list belonging to another record: must return UNSCREENED
    const statusOtherRecordOnly = computeEffectiveScreeningStatus({
      recordId: 'r1',
      stageResults: [r2Result],
      humanDecisions: [],
    });
    expect(statusOtherRecordOnly.source).toBe('UNSCREENED');
    expect(statusOtherRecordOnly.effectiveDecision).toBeNull();
    expect(statusOtherRecordOnly.latestStageResult).toBeNull();

    // Verify for human decisions:
    // 1) Mixed list where first element belongs to record and later belongs to other record
    const r1Human: HumanDecision = {
      id: 'hd-r1', projectId: 'p1', recordId: 'r1', stage: 'STAGE_1', mode: 'STANDARD',
      sampleId: null, decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [],
      qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'Target record decision',
      createdAt: '2026-10-17T00:00:00.000Z',
    };
    const r2Human: HumanDecision = {
      id: 'hd-r2', projectId: 'p1', recordId: 'r2', stage: 'STAGE_1', mode: 'STANDARD',
      sampleId: null, decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'],
      qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'Other record human decision',
      createdAt: '2026-10-17T00:00:00.000Z',
    };
    const humanMixedList = computeEffectiveScreeningStatus({
      recordId: 'r1',
      stageResults: [],
      humanDecisions: [r1Human, r2Human],
    });
    expect(humanMixedList.source).toBe('HUMAN');
    expect(humanMixedList.effectiveDecision).toBe('INCLUDE');
    expect(humanMixedList.latestHumanDecision?.recordId).toBe('r1');

    // 2) One-element list belonging to another record returns UNSCREENED
    const humanOtherRecordOnly = computeEffectiveScreeningStatus({
      recordId: 'r1',
      stageResults: [],
      humanDecisions: [r2Human],
    });
    expect(humanOtherRecordOnly.source).toBe('UNSCREENED');
    expect(humanOtherRecordOnly.effectiveDecision).toBeNull();
    expect(humanOtherRecordOnly.latestHumanDecision).toBeNull();
  });
});
