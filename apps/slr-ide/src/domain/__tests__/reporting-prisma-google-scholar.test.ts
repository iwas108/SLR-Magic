import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '../reporting/prisma-flow';
import {
  assertOtherMethodsPrismaCloses,
  deriveSearchDateSummary,
  formatSearchDates,
} from '../reporting/prisma-helpers';
import { derivePrismaSubtitle, renderPrisma2020Svg } from '../reporting/prisma-svg';
import type { ComputePrismaFlowInput } from '../reporting/types';

describe('M5.22 Google Scholar in PRISMA 2020 diagram', () => {
  const protocolCriteria = [
    { code: 'EC-1', title: 'Not Empirical Edge Deployment', stage: 'STAGE_1_TA' },
    { code: 'EC-2', title: 'Non-Agricultural Domain', stage: 'STAGE_1_TA' },
    { code: 'EC-4', title: 'Insufficient Hardware Characterization', stage: 'STAGE_2_FT' },
  ];

  it('1. labels other methods by source name with pre-removal counts, hits note, and breakdown', () => {
    const input: ComputePrismaFlowInput = {
      projectName: 'Edge DT SLR v2 (search 13–14 Oct 2026)',
      searchDateSummary: 'searches 13–14 Oct 2026; Google Scholar 7 Nov 2026',
      databaseSearches: [{ sourceDb: 'Scopus', hitsReported: 5000, rowsImported: 2377 }],
      databaseRecordsIdentified: 2377,
      databaseDuplicatesRemoved: 100,
      databaseAutomationRemoved: 3092,
      databaseAutomationBreakdown: [
        { name: 'IEEE Xplore', count: 2623 },
        { name: 'CAB Abstracts', count: 469 },
      ],
      databaseOtherRemoved: 5,
      otherMethodsRecordsIdentified: 600,
      otherMethodsDuplicatesRemoved: 275,
      otherMethodsUniqueRecords: 279,
      otherMethodsBreakdown: [
        { name: 'Google Scholar', count: 600, armBreakdown: 'GS1 300, GS2 300', hitsReported: 62200 },
      ],
      otherMethodsAutomationRemoved: 46,
      otherMethodsAutomationReason: 'ineligible document types',
      stage1Decisions: [],
      retrievalEvents: [],
      stage2Decisions: [],
      stage3Decisions: [],
      finalIncludedRecordIds: new Set<string>(),
      codedRecordIds: new Set<string>(),
    };

    const metrics = computePrisma2020Flow(input);
    const svg = renderPrisma2020Svg(metrics);

    expect(metrics.otherMethodsBreakdown).toHaveLength(1);
    expect(metrics.otherMethodsBreakdown![0]!.name).toBe('Google Scholar');
    expect(metrics.otherMethodsBreakdown![0]!.count).toBe(600);
    expect(metrics.otherMethodsBreakdown![0]!.armBreakdown).toBe('GS1 300, GS2 300');
    expect(metrics.reconciliation.otherIdentificationDiff).toBe(0);
    expect(() => assertOtherMethodsPrismaCloses(metrics)).not.toThrow();

    // 1. Label by source
    expect(svg).toContain('Google Scholar: n = 600 (GS1 300, GS2 300; of 62,200 hits)');
    expect(svg).not.toContain('Citation chasing (backward/forward): n = 600');

    // 2. Pre-import removals counted in right column:
    // Databases: 3,092 = 2,623 + 469 (+5 other)
    expect(svg).toContain('• Marked ineligible by automation tools: n = 3092');
    expect(svg).toContain('  - IEEE Xplore: 2,623');
    expect(svg).toContain('  - CAB Abstracts: 469');
    expect(svg).toContain('• Removed for other reasons: n = 5');
    // Other methods box shows pre-screening removals as subtraction
    expect(svg).toContain('Removed before screening — ineligible document types: n = 46');

    // 3. Unique records count: 600 - 46 - 275 = 279
    expect(svg).toContain('Unique records: n = 279');
    expect(svg).not.toContain('Unique records queued: n = 0');

    // 4. Search date in subtitle helper, omitted from exported SVG
    expect(derivePrismaSubtitle(metrics.projectName, metrics.searchDateSummary)).toBe('Edge DT SLR v2 (searches 13–14 Oct 2026; Google Scholar 7 Nov 2026)');
    expect(svg).not.toContain('Edge DT SLR v2');
    expect(svg).not.toContain('PRISMA 2020 Flow Diagram');
  });

  const emptyFlowBase = {
    databaseSearches: [],
    databaseRecordsIdentified: 0,
    databaseDuplicatesRemoved: 0,
    stage1Decisions: [],
    retrievalEvents: [],
    stage2Decisions: [],
    stage3Decisions: [],
    finalIncludedRecordIds: new Set<string>(),
    codedRecordIds: new Set<string>(),
  };

  it('1b. shows Citation chasing and Google Scholar with Total identified and closing arithmetic (2,236 - 283 - 366 = 1,587)', () => {
    const metrics = computePrisma2020Flow({
      ...emptyFlowBase,
      otherMethodsRecordsIdentified: 2236,
      otherMethodsDuplicatesRemoved: 366,
      otherMethodsUniqueRecords: 1587,
      otherMethodsBreakdown: [
        { name: 'Google Scholar', count: 600, armBreakdown: 'GS1 300, GS2 300', hitsReported: 62200 },
        { name: 'Citation chasing', count: 1636, armBreakdown: 'backward 1,173, forward 463', hitsReported: 1636 },
      ],
      otherMethodsAutomationRemoved: 283,
      otherMethodsAutomationReason: 'ineligible document type or language',
    });
    const svg = renderPrisma2020Svg(metrics);

    expect(metrics.reconciliation.otherIdentificationDiff).toBe(0);
    expect(() => assertOtherMethodsPrismaCloses(metrics)).not.toThrow();
    expect(svg).toContain('Google Scholar: n = 600 (GS1 300, GS2 300; of 62,200 hits)');
    expect(svg).toContain('Citation chasing: n = 1,636 (backward 1,173, forward 463)');
    expect(svg).toContain('Total identified: n = 2,236');
    expect(svg).toContain('Removed before screening — ineligible document type or language: n = 283');
    expect(svg).toContain('Duplicates removed: n = 366');
    expect(svg).toContain('Unique records: n = 1,587');
  });

  it('1c. fails loudly when other-methods arithmetic does not close even with awaiting records', () => {
    const mismatchInput: ComputePrismaFlowInput = {
      ...emptyFlowBase,
      otherMethodsRecordsIdentified: 2236,
      otherMethodsDuplicatesRemoved: 355,
      otherMethodsUniqueRecords: 1587,
      otherMethodsBreakdown: [
        { name: 'Google Scholar', count: 600, armBreakdown: 'GS1 300, GS2 300', hitsReported: 62200 },
        { name: 'Citation chasing', count: 1636, armBreakdown: 'backward 1,173, forward 463', hitsReported: 1636 },
      ],
      otherMethodsAutomationRemoved: 283,
      otherMethodsAutomationReason: 'ineligible document type or language',
      awaitingCounts: { stage1Screening: 0, retrieval: 0, stage2Assessment: 0, otherAwaiting: 1318, totalAwaiting: 1318 },
    };
    const mismatchMetrics = computePrisma2020Flow(mismatchInput);
    expect(mismatchMetrics.reconciliation.isConsistent).toBe(false);
    expect(mismatchMetrics.reconciliation.otherIdentificationDiff).toBe(11);
    expect(mismatchMetrics.reconciliation.status).toBe(
      'Discrepancy: other-methods identification arithmetic does not close (diff = 11)'
    );
    expect(() => assertOtherMethodsPrismaCloses(mismatchMetrics)).toThrow(
      /PRISMA other-methods arithmetic does not close: identified \(2236\) - removed \(283\) - duplicates \(355\) = 1598, unique = 1587, diff = 11/
    );
    const svg = renderPrisma2020Svg(mismatchMetrics);
    expect(svg).not.toContain('Reconciliation');
    expect(svg).not.toContain('Discrepancy: other-methods identification arithmetic does not close');

    const breakdownMismatch = computePrisma2020Flow({
      ...mismatchInput,
      otherMethodsDuplicatesRemoved: 366,
      otherMethodsBreakdown: [
        { name: 'Google Scholar', count: 554, armBreakdown: 'GS1 285, GS2 269', hitsReported: 62200 },
        { name: 'Citation chasing', count: 1636, armBreakdown: 'backward 1,173, forward 463', hitsReported: 1636 },
      ],
    });
    expect(breakdownMismatch.reconciliation.otherIdentificationDiff).toBe(46);
    expect(() => assertOtherMethodsPrismaCloses(breakdownMismatch)).toThrow(/diff = 46/);

    const negativeExpected = computePrisma2020Flow({
      ...emptyFlowBase,
      otherMethodsRecordsIdentified: 10,
      otherMethodsAutomationRemoved: 8,
      otherMethodsDuplicatesRemoved: 5,
      otherMethodsUniqueRecords: 0,
    });
    expect(negativeExpected.reconciliation.otherIdentificationDiff).toBe(-3);
    expect(() => assertOtherMethodsPrismaCloses(negativeExpected)).toThrow(/diff = -3/);
  });

  it('4. derives date ranges cleanly across formats', () => {
    expect(formatSearchDates([])).toBe('');
    expect(formatSearchDates(['invalid'])).toBe('');
    expect(formatSearchDates(['2026-10-13'])).toBe('13 Oct 2026');
    expect(formatSearchDates(['2026-10-13', '2026-10-14'])).toBe('13–14 Oct 2026');
    expect(formatSearchDates(['2026-10-13', '2026-11-07'])).toBe('13 Oct – 7 Nov 2026');
    expect(formatSearchDates(['2025-10-13', '2026-11-07'])).toBe('13 Oct 2025 – 7 Nov 2026');

    const searches = [
      { sourceDb: 'Scopus', prismaColumn: 'DATABASES', searchDate: '2026-10-13' },
      { sourceDb: 'IEEE Xplore', prismaColumn: 'DATABASES', searchDate: '2026-10-14' },
      { sourceDb: 'Google Scholar', prismaColumn: 'OTHER_METHODS', searchDate: '2026-11-07' },
    ];
    expect(deriveSearchDateSummary(searches)).toBe('searches 13–14 Oct 2026; Google Scholar 7 Nov 2026');

    const singleDbSearch = [
      { sourceDb: 'Scopus', prismaColumn: 'DATABASES', searchDate: '2026-10-13' },
    ];
    expect(deriveSearchDateSummary(singleDbSearch)).toBe('search 13 Oct 2026');
  });

  it('5. flows seeded Google Scholar records through Stage 1, Retrieval, and Stage 2', () => {
    // 279 unique Scholar records: 50 screened in Stage 1 (30 include, 20 exclude)
    const stage1Decisions = [
      ...Array.from({ length: 30 }, (_, i) => ({
        recordId: `gs-rec-inc-${i}`,
        decision: 'INCLUDE' as const,
        isOtherMethods: true,
      })),
      ...Array.from({ length: 12 }, (_, i) => ({
        recordId: `gs-rec-ex1-${i}`,
        decision: 'EXCLUDE' as const,
        primaryReason: 'EC-1',
        isOtherMethods: true,
      })),
      ...Array.from({ length: 8 }, (_, i) => ({
        recordId: `gs-rec-ex2-${i}`,
        decision: 'EXCLUDE' as const,
        primaryReason: 'EC-2',
        isOtherMethods: true,
      })),
      ...Array.from({ length: 229 }, (_, i) => ({
        recordId: `gs-rec-unscreened-${i}`,
        decision: null,
        isOtherMethods: true,
      })),
    ];

    // Retrieval: 30 sought -> 28 retrieved, 2 paywalled
    const retrievalEvents = [
      ...Array.from({ length: 28 }, (_, i) => ({
        recordId: `gs-rec-inc-${i}`,
        retrieved: true,
        isOtherMethods: true,
      })),
      { recordId: 'gs-rec-inc-28', retrieved: false, reason: 'Paywalled', isOtherMethods: true },
      { recordId: 'gs-rec-inc-29', retrieved: false, reason: 'Paywalled', isOtherMethods: true },
    ];

    // Stage 2: 28 assessed -> 25 included, 3 excluded with EC-4
    const stage2Decisions = [
      ...Array.from({ length: 25 }, (_, i) => ({
        recordId: `gs-rec-inc-${i}`,
        decision: 'INCLUDE' as const,
        isOtherMethods: true,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        recordId: `gs-rec-inc-${25 + i}`,
        decision: 'EXCLUDE' as const,
        primaryReason: 'EC-4',
        isOtherMethods: true,
      })),
    ];

    const finalIncludedRecordIds = new Set(Array.from({ length: 25 }, (_, i) => `gs-rec-inc-${i}`));

    const input: ComputePrismaFlowInput = {
      projectName: 'Edge DT SLR v2',
      searchDateSummary: 'searches 13–14 Oct 2026; Google Scholar 7 Nov 2026',
      databaseSearches: [{ sourceDb: 'Scopus', hitsReported: 100, rowsImported: 10 }],
      databaseRecordsIdentified: 10,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 600,
      otherMethodsDuplicatesRemoved: 275,
      otherMethodsUniqueRecords: 279,
      otherMethodsBreakdown: [
        { name: 'Google Scholar', count: 600, armBreakdown: 'GS1 300, GS2 300', hitsReported: 62200 },
      ],
      otherMethodsAutomationRemoved: 46,
      otherMethodsAutomationReason: 'ineligible document types',
      stage1Decisions,
      retrievalEvents,
      stage2Decisions,
      stage3Decisions: [],
      finalIncludedRecordIds,
      codedRecordIds: finalIncludedRecordIds,
      protocolCriteria,
      awaitingCounts: {
        stage1Screening: 10,
        retrieval: 0,
        stage2Assessment: 0,
        otherAwaiting: 229, // 279 - 50 = 229 awaiting Stage 1
        totalAwaiting: 239,
      },
    };

    const metrics = computePrisma2020Flow(input);
    const svg = renderPrisma2020Svg(metrics);

    expect(metrics.otherMethodsRecordsIdentified).toBe(600);
    expect(metrics.otherMethodsDuplicatesRemoved).toBe(275);
    expect(metrics.otherMethodsUniqueRecords).toBe(279);
    expect(metrics.reconciliation.otherIdentificationDiff).toBe(0);
    expect(metrics.otherStage1Excluded).toBe(20);
    expect(metrics.otherStage1ExclusionReasons).toHaveLength(2);
    expect(metrics.otherMethodsReportsSought).toBe(30);
    expect(metrics.otherMethodsReportsNotRetrieved).toBe(2);
    expect(metrics.otherMethodsReportsAssessed).toBe(28);
    expect(metrics.otherMethodsReportsExcluded).toBe(3);
    expect(metrics.otherMethodsStudiesIncluded).toBe(25);

    // Flow diagram reflects counts in other-methods column
    expect(svg).toContain('Stage 1 excluded: n = 20');
    expect(svg).toContain('Reports sought: n = 30');
    expect(svg).toContain('Reports not retrieved: n = 2');
    expect(svg).toContain('Reports assessed: n = 28');
    expect(svg).toContain('Reports excluded: n = 3');
    expect(svg).toContain('Studies included: n = 25');

    // Reconciliation diffs must be exactly 0
    expect(metrics.reconciliation.otherScreeningDiff).toBe(0);
    expect(metrics.reconciliation.otherRetrievalDiff).toBe(0);
    expect(metrics.reconciliation.otherEligibilityDiff).toBe(0);
  });
});
