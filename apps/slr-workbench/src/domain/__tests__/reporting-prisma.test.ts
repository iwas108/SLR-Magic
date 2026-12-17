import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '../reporting/prisma-flow';
import { renderPrisma2020Svg } from '../reporting/prisma-svg';
import { formatPrismaCount, isPrismaReconciled } from '../reporting/types';

describe('domain/reporting/prisma-flow', () => {
  it('computes reconciled PRISMA 2020 flow metrics where all box numbers add up', () => {
    // Hand-computed fixture:
    // S1 Searches: 100 hits, S2 Searches: 50 hits => 150 hits reported
    // Database records imported: 120, duplicates removed: 20 => 100 records screened
    // Stage 1: 100 screened, 60 excluded (30 EC-1, 20 EC-2, 10 EC-3) => 40 sought
    // Retrieval: 40 sought, 5 not retrieved (3 paywalled, 2 missing) => 35 assessed
    // Stage 2 & 3: 35 assessed, 15 excluded (10 EC-6, 5 low QA) => 20 included
    // Included: 20 studies included, 18 coded in Stage 4
    const metrics = computePrisma2020Flow({
      databaseSearches: [
        { hitsReported: 100, rowsImported: 80 },
        { hitsReported: 50, rowsImported: 40 },
      ],
      databaseRecordsIdentified: 120,
      databaseDuplicatesRemoved: 20,
      otherMethodsRecordsIdentified: 15,
      otherMethodsDuplicatesRemoved: 3,
      stage1Decisions: [
        ...Array.from({ length: 40 }, (_, i) => ({ recordId: `sought-${i}`, decision: 'INCLUDE' as const })),
        ...Array.from({ length: 30 }, (_, i) => ({ recordId: `s1-ec1-${i}`, decision: 'EXCLUDE' as const, primaryReason: 'EC-1' })),
        ...Array.from({ length: 20 }, (_, i) => ({ recordId: `s1-ec2-${i}`, decision: 'EXCLUDE' as const, primaryReason: 'EC-2' })),
        ...Array.from({ length: 10 }, (_, i) => ({ recordId: `s1-ec3-${i}`, decision: 'EXCLUDE' as const, primaryReason: 'EC-3' })),
        ...Array.from({ length: 12 }, (_, i) => ({ recordId: `other-${i}`, decision: 'INCLUDE' as const, isOtherMethods: true })),
      ],
      retrievalEvents: [
        ...Array.from({ length: 35 }, (_, i) => ({ recordId: `sought-${i}`, retrieved: true })),
        { recordId: 'sought-35', retrieved: false, reason: 'Paywalled' },
        { recordId: 'sought-36', retrieved: false, reason: 'Paywalled' },
        { recordId: 'sought-37', retrieved: false, reason: 'Paywalled' },
        { recordId: 'sought-38', retrieved: false, reason: 'Missing PDF' },
        { recordId: 'sought-39', retrieved: false, reason: 'Missing PDF' },
        ...Array.from({ length: 12 }, (_, i) => ({ recordId: `other-${i}`, retrieved: true, isOtherMethods: true })),
      ],
      stage2Decisions: [
        ...Array.from({ length: 25 }, (_, i) => ({ recordId: `sought-${i}`, decision: 'INCLUDE' as const })),
        ...Array.from({ length: 10 }, (_, i) => ({ recordId: `sought-${25 + i}`, decision: 'EXCLUDE' as const, primaryReason: 'EC-6' })),
        ...Array.from({ length: 12 }, (_, i) => ({ recordId: `other-${i}`, decision: 'INCLUDE' as const, isOtherMethods: true })),
      ],
      stage3Decisions: [
        ...Array.from({ length: 20 }, (_, i) => ({ recordId: `sought-${i}`, decision: 'INCLUDE' as const, qaBand: 'HIGH' })),
        ...Array.from({ length: 5 }, (_, i) => ({ recordId: `sought-${20 + i}`, decision: 'EXCLUDE' as const, qaBand: 'LOW' })),
      ],
      finalIncludedRecordIds: new Set([
        ...Array.from({ length: 25 }, (_, i) => `sought-${i}`),
        ...Array.from({ length: 12 }, (_, i) => `other-${i}`),
      ]),
      codedRecordIds: new Set(
        Array.from({ length: 18 }, (_, i) => `sought-${i}`)
      ),
      rmnLatencyCounts: { R: 18, M: 2, N: 0 },
      protocolCriteria: [
        { code: 'EC-1', title: 'Publication type or language', stage: 'STAGE_1_TA' },
        { code: 'EC-2', title: 'Out-of-scope asset or domain', stage: 'STAGE_1_TA' },
        { code: 'EC-3', title: 'No model-based twin', stage: 'STAGE_1_TA' },
        { code: 'EC-6', title: 'No runtime metric on the edge hardware', stage: 'STAGE_2_FT' },
      ],
    });

    expect(metrics.databasesSearchedCount).toBe(2);
    expect(metrics.databaseHitsReported).toBe(150);
    expect(metrics.databaseRecordsIdentified).toBe(120);
    expect(metrics.databaseDuplicatesRemoved).toBe(20);
    expect(metrics.databaseRecordsScreened).toBe(100);

    expect(metrics.stage1Screened).toBe(100);
    expect(metrics.stage1Excluded).toBe(60);
    expect(metrics.stage1ExclusionReasons).toEqual([
      { code: 'EC-1', label: 'EC-1 (Publication type or language)', count: 30 },
      { code: 'EC-2', label: 'EC-2 (Out-of-scope asset or domain)', count: 20 },
      { code: 'EC-3', label: 'EC-3 (No model-based twin)', count: 10 },
    ]);

    expect(metrics.fulltextReportsSought).toBe(40);
    expect(metrics.fulltextReportsNotRetrieved).toBe(5);
    expect(metrics.fulltextNotRetrievedReasons).toEqual([
      { reason: 'Paywalled', count: 3 },
      { reason: 'Missing PDF', count: 2 },
    ]);

    expect(metrics.fulltextReportsAssessed).toBe(35);
    expect(metrics.fulltextReportsExcluded).toBe(10);
    expect(metrics.stage2ExclusionReasons).toEqual([
      { code: 'EC-6', label: 'EC-6 (No runtime metric on the edge hardware)', count: 10 },
    ]);
    expect(metrics.stage3QualityAppraisalExcluded).toBe(0);

    expect(metrics.totalStudiesIncluded).toBe(37);
    expect(metrics.totalReportsOfIncludedStudies).toBe(37);
    expect(metrics.studiesCodedInStage4).toBe(18);

    expect(metrics.otherMethodsRecordsIdentified).toBe(15);
    expect(metrics.otherMethodsDuplicatesRemoved).toBe(3);
    expect(metrics.otherMethodsReportsSought).toBe(12);
    expect(metrics.otherMethodsReportsAssessed).toBe(12);
    expect(metrics.otherMethodsStudiesIncluded).toBe(12);

    expect(metrics.reconciliation.isConsistent).toBe(true);
    expect(metrics.reconciliation.databaseScreeningDiff).toBe(0);
    expect(metrics.reconciliation.retrievalDiff).toBe(0);
    expect(metrics.reconciliation.eligibilityDiff).toBe(0);
  });

  it('detects discrepancies when stage arithmetic does not reconcile and handles empty reasons', () => {
    const metrics = computePrisma2020Flow({
      databaseSearches: [],
      databaseRecordsIdentified: 100,
      databaseDuplicatesRemoved: 10, // expects 90 screened
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [
        { recordId: 'r1', decision: 'INCLUDE' }, // only 3 screened
        { recordId: 'r2', decision: 'EXCLUDE', primaryReason: 'CUSTOM_CODE' },
        { recordId: 'r3', decision: 'EXCLUDE', primaryReason: '' },
      ],
      retrievalEvents: [
        { recordId: 'r1', retrieved: false, reason: 'Unspecified' },
      ],
      stage2Decisions: [],
      stage3Decisions: [],
      finalIncludedRecordIds: new Set(),
      codedRecordIds: new Set(),
    });

    expect(metrics.reconciliation.isConsistent).toBe(false);
    expect(metrics.reconciliation.databaseScreeningDiff).toBe(87); // 90 - 3
    expect(metrics.stage1ExclusionReasons[0]?.label).toBe('CUSTOM_CODE');
    expect(metrics.fulltextNotRetrievedReasons).toEqual([
      { reason: 'Unspecified', count: 1 },
    ]);

    // Reconciliation footer is omitted from the exported SVG figure
    const inconsistentSvg = renderPrisma2020Svg(metrics);
    expect(inconsistentSvg).not.toContain('Reconciliation');
    expect(inconsistentSvg).not.toContain('Discrepancy detected in stage counts');
  });

  it('renders valid PRISMA 2020 SVG diagram', () => {
    const metrics = computePrisma2020Flow({
      databaseSearches: [{ hitsReported: 10, rowsImported: 10 }],
      databaseRecordsIdentified: 10,
      databaseDuplicatesRemoved: 2,
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [
        ...Array.from({ length: 6 }, (_, i) => ({
          recordId: `rec-${i}`,
          decision: 'INCLUDE' as const,
        })),
        { recordId: 'rec-6', decision: 'EXCLUDE' as const, primaryReason: 'EC-1' },
        { recordId: 'rec-7', decision: 'EXCLUDE' as const, primaryReason: 'EC-2' },
      ],
      retrievalEvents: [
        ...Array.from({ length: 5 }, (_, i) => ({
          recordId: `rec-${i}`,
          retrieved: true,
        })),
        { recordId: 'rec-5', retrieved: false, reason: 'Paywalled & Locked <PDF>' },
      ],
      stage2Decisions: [
        ...Array.from({ length: 3 }, (_, i) => ({
          recordId: `rec-${i}`,
          decision: 'INCLUDE' as const,
        })),
        { recordId: 'rec-3', decision: 'EXCLUDE' as const, primaryReason: 'EC-4' },
        { recordId: 'rec-4', decision: 'EXCLUDE' as const, primaryReason: 'EC-4' },
      ],
      stage3Decisions: [
        ...Array.from({ length: 3 }, (_, i) => ({
          recordId: `rec-${i}`,
          decision: 'INCLUDE' as const,
          qaBand: 'HIGH',
        })),
      ],
      finalIncludedRecordIds: new Set(['rec-0', 'rec-1', 'rec-2']),
      codedRecordIds: new Set(['rec-0', 'rec-1', 'rec-2']),
    });

    const svg = renderPrisma2020Svg(metrics);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).not.toContain('PRISMA 2020 Flow Diagram');
    expect(svg).toContain('Records identified from databases');
    expect(svg).toContain('Hits reported: n = 10');
    expect(svg).toContain('• Duplicate records removed: n = 2');
    expect(svg).toContain('• Marked ineligible by automation tools: n = 0');
    expect(svg).toContain('• Removed for other reasons: n = 0');
    expect(svg).toContain('Title &amp; Abstract screening: n = 8');
    expect(svg).toContain('Total excluded (n = 2)');
    expect(svg).toContain('Total not retrieved (n = 1)');
    expect(svg).toContain('Paywalled &amp; Locked &lt;PDF&gt;');
    expect(svg).toContain('Studies included in review: n = 3');
    expect(svg).toContain('Reports of included studies: n = 3');
    expect(svg).toContain('Citation chasing (backward/forward): n = 0');
    expect(svg).not.toContain('Reconciliation');
  });

  it('renders PRISMA SVG from fixture protocol with deliberately unusual labels (Fix 1)', () => {
    const unusualCriteria = [
      { code: 'EC-1', title: 'Unusual Custom Reason: Quantum Agriculture Only', stage: 'STAGE_1_TA' },
      { code: 'EC-2', title: 'Deliberately Bizarre Hardware Constraint', stage: 'STAGE_1_TA' },
      { code: 'EC-4', title: 'Custom FullText Gate: Holographic Telemetry', stage: 'STAGE_2_FT' },
    ];

    const metrics = computePrisma2020Flow({
      databaseSearches: [{ hitsReported: 20, rowsImported: 20 }],
      databaseRecordsIdentified: 20,
      databaseDuplicatesRemoved: 5,
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [
        { recordId: 'r1', decision: 'EXCLUDE', primaryReason: 'EC-1' },
        { recordId: 'r2', decision: 'EXCLUDE', primaryReason: 'EC-2' },
        { recordId: 'r3', decision: 'INCLUDE' },
      ],
      retrievalEvents: [{ recordId: 'r3', retrieved: true }],
      stage2Decisions: [{ recordId: 'r3', decision: 'EXCLUDE', primaryReason: 'EC-4' }],
      stage3Decisions: [],
      finalIncludedRecordIds: new Set(),
      codedRecordIds: new Set(),
      protocolCriteria: unusualCriteria,
    });

    expect(metrics.stage1ExclusionReasons).toEqual([
      { code: 'EC-1', label: 'EC-1 (Unusual Custom Reason: Quantum Agriculture Only)', count: 1 },
      { code: 'EC-2', label: 'EC-2 (Deliberately Bizarre Hardware Constraint)', count: 1 },
    ]);
    expect(metrics.stage2ExclusionReasons).toEqual([
      { code: 'EC-4', label: 'EC-4 (Custom FullText Gate: Holographic Telemetry)', count: 1 },
    ]);

    const svg = renderPrisma2020Svg(metrics);
    expect(svg).toContain('EC-1 (Unusual Custom Reason: Quantum Agriculture Only)');
    expect(svg).toContain('EC-2 (Deliberately Bizarre Hardware Constraint)');
    expect(svg).toContain('EC-4 (Custom FullText Gate: Holographic Telemetry)');
  });

  it('provides helper functions for prisma reconciliation status and count formatting', () => {
    const fn = (c: boolean, a?: number) =>
      isPrismaReconciled({ reconciliation: { isConsistent: c }, totalAwaiting: a } as unknown as Parameters<typeof isPrismaReconciled>[0]);
    expect(fn(true, 0)).toBe(true);
    expect(fn(false, 0)).toBe(false);
    expect(fn(true, 3)).toBe(false);
    expect(fn(true)).toBe(true);
    expect(formatPrismaCount(42)).toBe('n = 42');
  });

  it('renders SVG with awaiting stage 2 assessment and other methods exclusions', () => {
    const metrics = computePrisma2020Flow({
      databaseSearches: [], databaseRecordsIdentified: 10, databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 5, otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [{ recordId: 'r1', decision: 'INCLUDE' }],
      retrievalEvents: [
        { recordId: 'r1', retrieved: true },
        { recordId: 'om-nr', retrieved: false, reason: 'Paywalled', isOtherMethods: true },
      ],
      stage2Decisions: [{ recordId: 'r1', decision: null }],
      stage3Decisions: [{ recordId: 'r1', qaBand: 'MODERATE' }],
      finalIncludedRecordIds: new Set(), codedRecordIds: new Set(),
      awaitingCounts: { stage2Assessment: 1 },
    });
    const svg = renderPrisma2020Svg({ ...metrics, otherMethodsReportsExcluded: 2 });
    expect(svg).toContain('Awaiting assessment: n = 1');
    expect(svg).toContain('Reports excluded: n = 2');
    expect(metrics.qaBandCounts.moderate).toBe(1);
    expect(metrics.otherMethodsReportsNotRetrieved).toBe(1);
  });

  it('renders PRISMA SVG with database breakdown and 3 removals lines (Fix 4)', () => {
    const metrics = computePrisma2020Flow({
      databaseSearches: [
        { hitsReported: 13453, rowsImported: 10356, sourceDb: 'Scopus' },
        { hitsReported: 0, rowsImported: 0, sourceDb: 'Scopus' },
      ],
      databaseRecordsIdentified: 10356, databaseDuplicatesRemoved: 2758,
      databaseBreakdown: [
        { name: 'Scopus', count: 6257 }, { name: 'IEEE Xplore', count: 6529 }, { name: 'CAB Abstracts', count: 667 },
      ],
      databaseAutomationRemoved: 3092, databaseOtherRemoved: 5,
      otherMethodsRecordsIdentified: 0, otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [], retrievalEvents: [], stage2Decisions: [], stage3Decisions: [],
      finalIncludedRecordIds: new Set(), codedRecordIds: new Set(),
    });

    const svg = renderPrisma2020Svg(metrics);
    expect(svg).toContain('• Scopus: n = 6257');
    expect(svg).toContain('• IEEE Xplore: n = 6529');
    expect(svg).toContain('• CAB Abstracts: n = 667');
    expect(svg).toContain('• Duplicate records removed: n = 2758');
    expect(svg).toContain('• Marked ineligible by automation tools: n = 3092');
    expect(svg).toContain('• Removed for other reasons: n = 5');

    const svgFallback = renderPrisma2020Svg({ ...metrics, databaseHitsReported: 0, databaseRecordsIdentified: 999 });
    expect(svgFallback).toContain('Total: n = 999');
  });
});
