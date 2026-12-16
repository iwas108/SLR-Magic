import { describe, expect, it } from 'vitest';
import {
  computeEffectiveScreeningStatus,
  isAwaitingHumanDecision,
  isStage1ExcludedFinal,
  isStage1IncludedFinal,
} from '../screening/effective-status';
import type { HumanDecision, StageResult } from '../screening/types';

describe('Stage 1 Final Status Rules', () => {
  const aiSr: StageResult = {
    id: 'sr1',
    projectId: 'p1',
    runId: 'run1',
    llmCallId: 'c1',
    recordId: 'r1',
    stage: 'STAGE_1',
    decision: 'EXCLUDE',
    primaryCode: 'EC-1',
    allCodes: ['EC-1'],
    needsHuman: true,
    needsHumanReasons: ['LOW_CONFIDENCE_EXCLUDE'],
    quoteChecks: [],
    qaTotal: null,
    qaBand: null,
    payload: {
      criteria: {
        EC1: { reasoning: 'test', status: 'VIOLATED', quote: 'q' },
        EC2: { reasoning: 'test', status: 'NOT_VIOLATED', quote: 'q' },
        EC3: { reasoning: 'test', status: 'NOT_VIOLATED', quote: 'q' },
      },
      twin_label: 'DT_SELF',
      abstract_missing: false,
      confidence: 'LOW',
    },
    derived: {
      decision: 'EXCLUDE',
      primaryCode: 'EC-1',
      allCodes: ['EC-1'],
      needsHuman: true,
      needsHumanReasons: ['LOW_CONFIDENCE_EXCLUDE'],
      quoteChecks: [],
    },
    createdAt: '2026-10-16T00:00:00.000Z',
  };

  const humDec: HumanDecision = {
    id: 'hd1',
    projectId: 'p1',
    recordId: 'r1',
    stage: 'STAGE_1',
    mode: 'STANDARD',
    sampleId: null,
    decision: 'INCLUDE',
    primaryCode: null,
    allCodes: [],
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: 'Verified physical asset',
    createdAt: '2026-10-17T00:00:00.000Z',
  };

  it('determines awaiting, included final, and excluded final correctly', () => {
    const aiStatus = computeEffectiveScreeningStatus({ recordId: 'r1', stageResults: [aiSr], humanDecisions: [] });
    const humStatus = computeEffectiveScreeningStatus({ recordId: 'r1', stageResults: [aiSr], humanDecisions: [humDec] });
    const unscreened = computeEffectiveScreeningStatus({ recordId: 'r1', stageResults: [], humanDecisions: [] });

    expect(isAwaitingHumanDecision(aiStatus)).toBe(true);
    expect(isAwaitingHumanDecision(humStatus)).toBe(false);
    expect(isAwaitingHumanDecision(unscreened)).toBe(false);

    // AI EXCLUDE with needsHuman: not final excluded, awaiting
    expect(isStage1ExcludedFinal(aiStatus)).toBe(false);
    expect(isStage1IncludedFinal(aiStatus)).toBe(false);

    // AI EXCLUDE without needsHuman: final excluded
    const aiCleanExclude = { ...aiStatus, needsHuman: false };
    expect(isStage1ExcludedFinal(aiCleanExclude)).toBe(true);
    expect(isStage1IncludedFinal(aiCleanExclude)).toBe(false);
    expect(isAwaitingHumanDecision(aiCleanExclude)).toBe(false);

    // Human decisions are final
    expect(isStage1IncludedFinal(humStatus)).toBe(true);
    expect(isStage1ExcludedFinal(humStatus)).toBe(false);

    const humExclude = { ...humStatus, effectiveDecision: 'EXCLUDE' as const };
    expect(isStage1ExcludedFinal(humExclude)).toBe(true);
    expect(isStage1IncludedFinal(humExclude)).toBe(false);

    // Unscreened is neither final included nor final excluded
    expect(isStage1IncludedFinal(unscreened)).toBe(false);
    expect(isStage1ExcludedFinal(unscreened)).toBe(false);
  });
});
