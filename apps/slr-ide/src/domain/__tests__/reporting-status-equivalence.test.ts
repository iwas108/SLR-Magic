import { describe, expect, it } from 'vitest';
import {
  computeEffectiveScreeningStatus,
  isAwaitingHumanDecision,
} from '@/domain/screening/effective-status';
import type { HumanDecision, StageResult } from '@/domain/screening/types';
import {
  deriveScreeningFinalStatus,
  type ScreeningFinalStatusCode,
} from '@/domain/reporting/replication-bundle';

describe('Reporting screening status equivalence', () => {
  it('proves reporting screening status classification is mathematically equivalent to computeEffectiveScreeningStatus across all state permutations', () => {
    const stage1ModelOptions: Array<{ decision: 'INCLUDE' | 'EXCLUDE' | null; needsHuman: boolean }> = [
      { decision: null, needsHuman: false },
      { decision: 'INCLUDE', needsHuman: false },
      { decision: 'INCLUDE', needsHuman: true },
      { decision: 'EXCLUDE', needsHuman: false },
      { decision: 'EXCLUDE', needsHuman: true },
    ];

    const stage1HumanOptions: Array<'INCLUDE' | 'EXCLUDE' | null> = [null, 'INCLUDE', 'EXCLUDE'];
    const retrievalOptions: Array<{ status: 'PENDING' | 'RETRIEVED' | 'NOT_RETRIEVED'; reason: string | null }> = [
      { status: 'PENDING', reason: null },
      { status: 'NOT_RETRIEVED', reason: 'PAYWALLED' },
      { status: 'RETRIEVED', reason: null },
    ];

    const stage2ModelOptions: Array<{ decision: 'INCLUDE' | 'EXCLUDE' | null; needsHuman: boolean }> = [
      { decision: null, needsHuman: false },
      { decision: 'INCLUDE', needsHuman: true }, // Stage 2 AI inclusions always need human review
      { decision: 'EXCLUDE', needsHuman: false },
    ];

    const stage2HumanOptions: Array<'INCLUDE' | 'EXCLUDE' | null> = [null, 'INCLUDE', 'EXCLUDE'];

    let permutationCount = 0;

    for (const s1m of stage1ModelOptions) {
      for (const s1h of stage1HumanOptions) {
        for (const ret of retrievalOptions) {
          for (const s2m of stage2ModelOptions) {
            for (const s2h of stage2HumanOptions) {
              permutationCount++;

              // 1. Domain reference from computeEffectiveScreeningStatus
              const s1Result = s1m.decision
                ? {
                    id: 's1',
                    recordId: 'r1',
                    stage: 'STAGE_1' as const,
                    decision: s1m.decision,
                    needsHuman: s1m.needsHuman,
                  }
                : null;
              const s2Result = s2m.decision
                ? {
                    id: 's2',
                    recordId: 'r1',
                    stage: 'STAGE_2' as const,
                    decision: s2m.decision,
                    needsHuman: s2m.needsHuman,
                  }
                : null;

              const s1Status = computeEffectiveScreeningStatus({
                recordId: 'r1',
                stageResults: s1Result ? [s1Result as unknown as StageResult] : [],
                humanDecisions: s1h
                  ? [
                      {
                        id: 'h1',
                        recordId: 'r1',
                        stage: 'STAGE_1',
                        decision: s1h,
                        mode: 'STANDARD',
                      } as unknown as HumanDecision,
                    ]
                  : [],
              });

              let expectedCode: ScreeningFinalStatusCode;

              if (s1Status.effectiveDecision === null || isAwaitingHumanDecision(s1Status)) {
                expectedCode = 'AWAITING_STAGE_1';
              } else if (s1Status.effectiveDecision === 'EXCLUDE') {
                expectedCode = 'EXCLUDED_STAGE_1';
              } else if (ret.status !== 'RETRIEVED') {
                if (ret.status === 'NOT_RETRIEVED' && ret.reason) {
                  expectedCode = 'NOT_RETRIEVED';
                } else {
                  expectedCode = 'AWAITING_RETRIEVAL';
                }
              } else {
                const s2Status = computeEffectiveScreeningStatus({
                  recordId: 'r1',
                  stageResults: s2Result ? [s2Result as unknown as StageResult] : [],
                  humanDecisions: s2h
                    ? [
                        {
                          id: 'h2',
                          recordId: 'r1',
                          stage: 'STAGE_2',
                          decision: s2h,
                          mode: 'STANDARD',
                        } as unknown as HumanDecision,
                      ]
                    : [],
                });

                if (s2Status.effectiveDecision === null || isAwaitingHumanDecision(s2Status)) {
                  expectedCode = 'AWAITING_STAGE_2';
                } else if (s2Status.effectiveDecision === 'EXCLUDE') {
                  expectedCode = 'EXCLUDED_STAGE_2';
                } else {
                  expectedCode = 'INCLUDED';
                }
              }

              // 2. Derive effective decisions as done in reporting repository/flow
              let effectiveS1: string | null = null;
              if (s1h) {
                effectiveS1 = s1h;
              } else if (s1m.decision && !s1m.needsHuman) {
                effectiveS1 = s1m.decision;
              }

              let effectiveS2: string | null = null;
              if (s2h) {
                effectiveS2 = s2h;
              } else if (s2m.decision && !s2m.needsHuman) {
                effectiveS2 = s2m.decision;
              }

              const reportingStatus = deriveScreeningFinalStatus({
                stage1Decision: effectiveS1,
                retrievalStatus: ret.status,
                notRetrievedReason: ret.reason,
                stage2Decision: effectiveS2,
              });

              expect(reportingStatus.code).toBe(expectedCode);
            }
          }
        }
      }
    }

    expect(permutationCount).toBeGreaterThan(100);
  });
});
