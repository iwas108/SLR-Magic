import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '../reporting/prisma-flow';

describe('PRISMA 2020 Stage 1 Mutually Exclusive Buckets', () => {
  it('computes mutually exclusive Stage 1 buckets where screened = included + excluded + awaiting', () => {
    // 100 records identified, 0 dupes => 100 screened
    // 30 final includes (20 AI confident, 10 human override to INCLUDE)
    // 40 final excludes (35 AI confident EC-1, 5 human override to EXCLUDE EC-2)
    // 20 awaiting human (AI LOW confidence or twin disagreement)
    // 10 unscreened
    const metrics = computePrisma2020Flow({
      databaseSearches: [{ hitsReported: 100, rowsImported: 100 }],
      databaseRecordsIdentified: 100,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [
        // 20 AI confident includes
        ...Array.from({ length: 20 }, (_, i) => ({
          recordId: `ai-inc-${i}`,
          decision: 'INCLUDE' as const,
          source: 'AI' as const,
          needsHuman: false,
        })),
        // 10 human override to INCLUDE
        ...Array.from({ length: 10 }, (_, i) => ({
          recordId: `hum-inc-${i}`,
          decision: 'INCLUDE' as const,
          source: 'HUMAN' as const,
          isModelOverridden: true,
        })),
        // 35 AI confident excludes EC-1
        ...Array.from({ length: 35 }, (_, i) => ({
          recordId: `ai-exc-${i}`,
          decision: 'EXCLUDE' as const,
          primaryReason: 'EC-1',
          source: 'AI' as const,
          needsHuman: false,
        })),
        // 5 human override to EXCLUDE EC-2
        ...Array.from({ length: 5 }, (_, i) => ({
          recordId: `hum-exc-${i}`,
          decision: 'EXCLUDE' as const,
          primaryReason: 'EC-2',
          source: 'HUMAN' as const,
          isModelOverridden: true,
        })),
        // 20 awaiting human decision (AI with needsHuman = true)
        ...Array.from({ length: 20 }, (_, i) => ({
          recordId: `ai-await-${i}`,
          decision: 'EXCLUDE' as const,
          primaryReason: 'EC-1',
          source: 'AI' as const,
          needsHuman: true,
        })),
        // 10 unscreened
        ...Array.from({ length: 10 }, (_, i) => ({
          recordId: `unscreened-${i}`,
          decision: null,
          source: 'UNSCREENED' as const,
        })),
      ],
      retrievalEvents: [
        ...Array.from({ length: 30 }, (_, i) => ({ recordId: `rec-${i}`, retrieved: true })),
      ],
      stage2Decisions: [
        ...Array.from({ length: 30 }, (_, i) => ({ recordId: `rec-${i}`, decision: 'INCLUDE' as const })),
      ],
      stage3Decisions: [
        ...Array.from({ length: 30 }, (_, i) => ({ recordId: `rec-${i}`, qaBand: 'HIGH' })),
      ],
      finalIncludedRecordIds: new Set(Array.from({ length: 30 }, (_, i) => `rec-${i}`)),
      codedRecordIds: new Set(),
      protocolCriteria: [
        { code: 'EC-1', title: 'Publication type', stage: 'STAGE_1_TA' },
        { code: 'EC-2', title: 'Domain', stage: 'STAGE_1_TA' },
      ],
    });

    expect(metrics.stage1Included).toBe(30);
    expect(metrics.stage1Excluded).toBe(40);
    expect(metrics.stage1AwaitingHumanDecision).toBe(20);
    expect(metrics.stage1NotYetScreened).toBe(10);
    expect(metrics.stage1ModelOnly).toBe(55); // 20 AI includes + 35 AI excludes
    expect(metrics.stage1HumanReviewed).toBe(15); // 10 + 5
    expect(metrics.stage1HumanOverridden).toBe(15);
    // Invariant: screened = included (final) + excluded (final) + awaiting human
    expect(metrics.stage1Screened).toBe(30 + 40 + 20); // 90
    expect(metrics.fulltextReportsSought).toBe(30); // sought = final includes only
    // Per-code exclusion reasons sum exactly to excluded (final) = 40
    const totalReasons = metrics.stage1ExclusionReasons.reduce((sum, r) => sum + r.count, 0);
    expect(totalReasons).toBe(40);
    // Incomplete status reflects 30 awaiting (20 awaiting human + 10 unscreened)
    expect(metrics.awaitingStage1Screening).toBe(30);
    expect(metrics.reconciliation.databaseScreeningDiff).toBe(0);
    expect(metrics.reconciliation.status).toContain('Incomplete (30 awaiting)');
  });
});
