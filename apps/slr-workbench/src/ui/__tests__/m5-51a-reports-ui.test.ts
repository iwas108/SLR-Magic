import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { renderPrisma2020Svg } from '@/domain/reporting/prisma-svg';
import { buildReportsValidationSummary } from '@/domain/reporting/validation-summary';
import { ExclusionBreakdownPanel } from '@/ui/screens/reports/ExclusionBreakdownPanel';
import { PrismaFlowPanel } from '@/ui/screens/reports/PrismaFlowPanel';
import { RmnDimensionsPanel } from '@/ui/screens/reports/RmnDimensionsPanel';
import { ValidationSummaryPanel } from '@/ui/screens/reports/ValidationSummaryPanel';

describe('M5.51a UI panels: Items 1-9', () => {
  it('renders Card 1 subtractive labels, both arms in Cards 2-4, 6-dim R/M/N table, Stage 4 source, and post-inclusion note', () => {
    const dbIds = Array.from({ length: 41 }, (_, i) => `db-${i + 1}`);
    const omIds = ['MSZBEKKY', 'GNJBP4CP', ...Array.from({ length: 15 }, (_, i) => `om-${i + 3}`)];

    const metrics = computePrisma2020Flow({
      projectName: 'SLR Review',
      searchDateSummary: 'searches 13–14 Oct 2026; Google Scholar 7 Nov 2026; Citation chasing 27–29 Nov 2026',
      databaseSearches: [{ sourceDb: 'Scopus', hitsReported: 13453, rowsImported: 10356 }],
      databaseRecordsIdentified: 10356,
      databaseAutomationRemoved: 2000,
      databaseOtherRemoved: 1097,
      databaseDuplicatesRemoved: 2759,
      otherMethodsRecordsIdentified: 2250,
      otherMethodsAutomationRemoved: 283,
      otherMethodsOtherRemoved: 80,
      otherMethodsDuplicatesRemoved: 286,
      otherMethodsUniqueRecords: 1601,
      stage1Decisions: [
        ...dbIds.map((recordId) => ({
          recordId,
          decision: 'INCLUDE' as const,
          source: 'AI' as const,
          needsHuman: false,
          outcomeStatus: 'ASSESSED' as const,
        })),
        { recordId: 'db-ex-1', decision: 'EXCLUDE', primaryReason: 'EC-1', source: 'HUMAN', needsHuman: false, outcomeStatus: 'ASSESSED', isModelOverridden: true },
        ...omIds.map((recordId) => ({
          recordId,
          decision: 'INCLUDE' as const,
          isOtherMethods: true,
          source: 'HUMAN' as const,
          needsHuman: false,
          outcomeStatus: 'ASSESSED' as const,
        })),
      ],
      retrievalEvents: [
        ...dbIds.map((recordId) => ({ recordId, retrieved: true })),
        ...omIds.map((recordId) => ({ recordId, retrieved: true, isOtherMethods: true })),
      ],
      stage2Decisions: [
        ...dbIds.map((recordId, idx) => ({
          recordId,
          decision: 'INCLUDE' as const,
          source: (idx === 0 ? 'HUMAN' : 'AI') as 'HUMAN' | 'AI',
          needsHuman: false,
          isModelOverridden: idx === 0,
          outcomeStatus: 'ASSESSED' as const,
        })),
        { recordId: 'db-s2-ex', decision: 'EXCLUDE', primaryReason: 'EC-6', allReasons: ['EC-6', 'EC-7'], source: 'AI', needsHuman: false, outcomeStatus: 'ASSESSED' },
        ...omIds.map((recordId) => ({
          recordId,
          decision: 'INCLUDE' as const,
          isOtherMethods: true,
          source: 'AI' as const,
          needsHuman: false,
          outcomeStatus: 'ASSESSED' as const,
        })),
        { recordId: 'om-s2-ex', decision: 'EXCLUDE', primaryReason: 'EC-7', allReasons: ['EC-7'], isOtherMethods: true, source: 'HUMAN', needsHuman: false, isModelOverridden: true, outcomeStatus: 'ASSESSED' },
      ],
      stage3Decisions: [
        { recordId: 'db-1', decision: 'INCLUDE', qaBand: 'HIGH', outcomeStatus: 'ASSESSED' },
      ],
      finalIncludedRecordIds: new Set([...dbIds, ...omIds]),
      studyGroupingMap: new Map([['GNJBP4CP', 'MSZBEKKY']]),
      codedRecordIds: new Set(dbIds),
      rmnDimensionCounts: {
        LATENCY: { R: 54, M: 1, N: 2 },
        MEMORY: { R: 30, M: 10, N: 17 },
        ENERGY: { R: 12, M: 5, N: 40 },
        THERMAL: { R: 4, M: 2, N: 51 },
        NETWORK: { R: 8, M: 4, N: 45 },
        COMPUTE_UTIL: { R: 20, M: 7, N: 30 },
      },
      stageSources: { stage1: '1.1.0', stage2: '1.2.0', stage3: '1.3.0', stage4: '1.4.1' },
      protocolCriteria: [
        { code: 'EC-1', title: 'Not AI inference' },
        { code: 'EC-6', title: 'No runtime metric' },
        { code: 'EC-7', title: 'Not empirical' },
      ],
    });

    const svg = renderPrisma2020Svg(metrics);
    const flowHtml = renderToStaticMarkup(React.createElement(PrismaFlowPanel, { metrics, svg }));
    expect(flowHtml).toContain('Stage 4 (v1.4.1)');
    expect(flowHtml).toContain('prisma-post-inclusion-note');
    expect(flowHtml).toContain('Post-inclusion appraisal &amp; coding (outside PRISMA 2020 flow):');
    expect(flowHtml).not.toContain('Combined included total');

    const rmnHtml = renderToStaticMarkup(React.createElement(RmnDimensionsPanel, { metrics }));
    expect(rmnHtml).toContain('report-rmn-latency-bar');
    expect(rmnHtml).toContain('report-rmn-latency-r');
    expect(rmnHtml).toContain('Latency');
    expect(rmnHtml).toContain('Memory');
    expect(rmnHtml).toContain('Energy');
    expect(rmnHtml).toContain('Thermal');
    expect(rmnHtml).toContain('Network');
    expect(rmnHtml).toContain('Compute utilisation');

    const breakdownHtml = renderToStaticMarkup(React.createElement(ExclusionBreakdownPanel, { metrics }));
    expect(breakdownHtml).toContain('Records after automation and document-type removal:');
    expect(breakdownHtml).toContain('n = 10356');
    expect(breakdownHtml).toContain('Removed for other reasons:');
    expect(breakdownHtml).toContain('stage1-arm-databases');
    expect(breakdownHtml).toContain('stage1-arm-other-methods');
    expect(breakdownHtml).toContain('stage2-arm-databases');
    expect(breakdownHtml).toContain('stage2-arm-other-methods');
    expect(breakdownHtml).toContain('Studies included (Databases):');
    expect(breakdownHtml).toContain('Studies included (Other methods):');
    expect(breakdownHtml).toContain('n = 57 (41 + 16)');
    expect(breakdownHtml).toContain('(1 overridden)');
    expect(breakdownHtml).toContain('Any-Code Counts — Databases (non-exclusive; denominator n = 1):');
    expect(breakdownHtml).toContain('Any-Code Counts — Other methods (non-exclusive; denominator n = 1):');
    expect(breakdownHtml).toContain('Primary reason assigns one code per excluded report in fixed priority order (EC-1, EC-4–EC-9)');
  });

  it('formats ValidationSummaryPanel 0..1 rates as percentages, labels CI methods, and never shows kappa for Stage 4 pilot or D38', () => {
    const summary = buildReportsValidationSummary({
      samples: [],
      benchmarkRecall: {
        totalBenchmarks: 46,
        databaseBenchmarksCount: 40,
        citationChasingRecoveredCount: 6,
        stage1Included: 46,
        stage1Excluded: 0,
        stage1Unscreened: 0,
        stage1Recall: 1,
        stage1RecallCi95: { lower: 0.9229, upper: 1 },
        stage1PassTarget: true,
        falseNegativeRecordIds: [],
        items: [],
      },
      repeatRunStage1: {
        matrix: { tp: 40, fp: 2, tn: 50, fn: 3, total: 95 },
        percentAgreement: 0.9474,
        percentAgreementCi95: { lower: 0.882, upper: 0.977 },
        cohensKappa: 0.892,
        cohensKappaCi95: { lower: 0.79, upper: 0.97 },
        pabak: 0.895,
        gwetsAc1: 0.896,
        sensitivityRecall: 0.93,
        sensitivityRecallCi95: { lower: 0.81, upper: 0.98 },
        specificity: 0.96,
        precisionPpv: 0.95,
        npv: 0.94,
        f1Score: 0.94,
      },
      stage2Repilot: {
        runId: 'run-rp',
        protocolVersion: '1.2.0',
        totalRecordsInRun: 50,
        adjudicationCutoffDateLocal: '2026-11-01',
        adjudicationCutoffUtcIso: '2026-11-01T22:59:59.999Z',
        atTheTime: {
          evaluatedCount: 50,
          agreementCount: 50,
          disagreementCount: 0,
          percentAgreement: 1,
          percentAgreementCi95: { lower: 0.9287, upper: 1 },
          cohensKappa: 1,
          cohensKappaCi95: { lower: 1, upper: 1 },
          postRunAdjudicatedShortIds: ['WVMYX963'],
          disagreementRecords: [],
        },
        againstFinal: {
          evaluatedCount: 52,
          agreementCount: 41,
          disagreementCount: 11,
          percentAgreement: 41 / 52,
          percentAgreementCi95: { lower: 0.6597, upper: 0.8778 },
          cohensKappa: 0.55,
          cohensKappaCi95: { lower: 0.32, upper: 0.76 },
          postRunAdjudicatedShortIds: ['WVMYX963'],
          disagreementRecords: [],
        },
      },
      stage1ExclusionAuditReport: {
        sampleId: 'aud-1',
        seed: 's1',
        targetSize: 100,
        completedCount: 100,
        pendingCount: 0,
        isComplete: true,
        falseNegativeCount: 0,
        trueNegativeCount: 100,
        estimatedFnRate: 0,
        estimatedFnRateCi95: { lower: 0, upper: 0.037 },
        exactUpper95: 0.0295,
        falseNegativeRecordIds: [],
      },
      codingCheckReport: {
        sampleSeed: 'pilot-1',
        totalPapers: 5,
        totalFieldInstances: 50,
        totalCorrections: 2,
        percentFieldsCorrected: 4.0,
        fieldInstanceAgreement: 0.96,
        overallAgreement: 0.96,
        items: [],
      },
      independentCoreCheck: {
        sample: {
          id: 'd38-1',
          projectId: 'p1',
          sampleType: 'INDEPENDENT_CORE_CHECK',
          seed: 'd38',
          targetSize: 15,
          poolScope: 'OTHER_METHODS_ONLY',
          createdAt: '2026-11-28',
        },
        supersededSamples: [{ id: 'old-1', seed: 'old', createdAt: '2026-11-01', supersededAt: '2026-11-02', activeCount: 0 }],
        members: [],
        activeCount: 11,
        preDrawBlindLockActive: false,
        isBlindComplete: true,
        report: {
          totalSamplePapers: 11,
          pairedPapers: 11,
          pendingBlindPapers: 0,
          metrics: [
            { metricId: 'rmn', metricLabel: 'RMN', category: 'RMN_OVERALL', n: 66, agreedCount: 64, agreementRate: 64 / 66, cohensKappa: null, disagreementsCount: 2, status: 'NEEDS_REVIEW' },
            { metricId: 'lat', metricLabel: 'Lat', category: 'RMN_DIMENSION', n: 55, agreedCount: 54, agreementRate: 54 / 55, cohensKappa: null, disagreementsCount: 1, status: 'NEEDS_REVIEW' },
          ],
          disagreements: [],
        },
      } as unknown as NonNullable<Parameters<typeof buildReportsValidationSummary>[0]['independentCoreCheck']>,
      d23CompanionLinks: [
        {
          companionRecordId: 'rec-GNJBP4CP',
          companionShortId: 'GNJBP4CP',
          companionTitle: 'Companion',
          primaryStudyRecordId: 'rec-MSZBEKKY',
          primaryShortId: 'MSZBEKKY',
          primaryTitle: 'Primary',
        },
      ],
    });

    const html = renderToStaticMarkup(React.createElement(ValidationSummaryPanel, { summary }));
    expect(html).toContain('46/46 (100.0%; Wilson 95% CI: 92.3%–100.0%) · 40/40 database + 6/6 citation chasing');
    expect(html).toContain('94.7% (Wilson 95% CI: 88.2%–97.7%) · κ = 0.892 (Bootstrap 95% CI: 0.790–0.970)');
    expect(html).toContain('k = 0 FN (0.0%; Wilson 95% CI: 0.0%–3.7%; Clopper-Pearson 95% one-sided upper bound: 2.9%)');
    expect(html).toContain('Stage 2 re-pilot (v1.2.0, at the time ≤ 2026-11-01)');
    expect(html).toContain('50/50 (100.0%; κ = 1.000)');
    expect(html).toContain('Stage 2 re-pilot (v1.2.0, against final)');
    expect(html).toContain('41/52 (78.8%; κ = 0.550)');
    expect(html).toContain('AI-assisted consistency (not κ)');
    expect(html).toContain('48/50 field-instances (96.0% · 4.0% corrected)');
    expect(html).toContain('54/55 (98.2%) across 11 papers · R/M/N pooled: 64/66');
    expect(html).toContain('1 superseded sample excluded from D38 statistics');
    expect(html).toContain('1: GNJBP4CP → MSZBEKKY');
  });
});
