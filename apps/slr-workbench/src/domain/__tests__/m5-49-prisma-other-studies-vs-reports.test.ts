import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '../reporting/prisma-flow';
import {
  buildMethodsLogPrismaSummary,
} from '../reporting/prisma-not-retrieved';
import {
  buildIncludedBoxLines,
  PRISMA_STUDY_COUNTING_RULE,
} from '../reporting/prisma-study-grouping';
import { renderPrisma2020Svg } from '../reporting/prisma-svg';
import { generateMethodsLogJson } from '../reporting/replication-bundle';
import type { ComputePrismaFlowInput } from '../reporting/types';

function makeSymmetricFlowInput(params: {
  readonly dbIds: ReadonlyArray<string>;
  readonly omIds: ReadonlyArray<string>;
  readonly studyGroupingMap?: ReadonlyMap<string, string>;
  readonly dbExcludedCount?: number;
  readonly omExcludedCount?: number;
}): ComputePrismaFlowInput {
  const dbExcl = params.dbExcludedCount === undefined ? 0 : params.dbExcludedCount;
  const omExcl = params.omExcludedCount === undefined ? 0 : params.omExcludedCount;
  const dbExclIds = Array.from({ length: dbExcl }, (_, i) => `db-excl-${i}`);
  const omExclIds = Array.from({ length: omExcl }, (_, i) => `om-excl-${i}`);
  const allDbIds = [...params.dbIds, ...dbExclIds];
  const allOmIds = [...params.omIds, ...omExclIds];

  return {
    projectName: 'M5.49 Domain Project',
    databaseSearches: [{ sourceDb: 'Scopus', hitsReported: allDbIds.length, rowsImported: allDbIds.length }],
    databaseRecordsIdentified: allDbIds.length,
    databaseDuplicatesRemoved: 0,
    otherMethodsRecordsIdentified: allOmIds.length,
    otherMethodsDuplicatesRemoved: 0,
    stage1Decisions: [
      ...allDbIds.map((recordId) => ({ recordId, decision: 'INCLUDE' as const })),
      ...allOmIds.map((recordId) => ({ recordId, decision: 'INCLUDE' as const, isOtherMethods: true })),
    ],
    retrievalEvents: [
      ...allDbIds.map((recordId) => ({ recordId, retrieved: true })),
      ...allOmIds.map((recordId) => ({ recordId, retrieved: true, isOtherMethods: true })),
    ],
    stage2Decisions: [
      ...params.dbIds.map((recordId) => ({ recordId, decision: 'INCLUDE' as const })),
      ...dbExclIds.map((recordId) => ({ recordId, decision: 'EXCLUDE' as const, primaryReason: 'EC-6' })),
      ...params.omIds.map((recordId) => ({ recordId, decision: 'INCLUDE' as const, isOtherMethods: true })),
      ...omExclIds.map((recordId) => ({
        recordId,
        decision: 'EXCLUDE' as const,
        primaryReason: 'EC-6',
        isOtherMethods: true,
      })),
    ],
    stage3Decisions: [],
    finalIncludedRecordIds: new Set([...params.dbIds, ...params.omIds]),
    studyGroupingMap: params.studyGroupingMap,
    codedRecordIds: new Set([...params.dbIds, ...params.omIds].filter((id) => !params.studyGroupingMap?.has(id))),
  };
}

describe('M5.49 PRISMA other-methods studies vs reports after D23 grouping', () => {
  it('handles companion in the same arm (41 DB + 17 OM reports with 1 OM->OM companion)', () => {
    const dbIds = Array.from({ length: 41 }, (_, i) => `db-${i + 1}`);
    const omIds = [
      'MSZBEKKY',
      'GNJBP4CP',
      ...Array.from({ length: 15 }, (_, i) => `om-${i + 3}`),
    ];
    const studyGroupingMap = new Map<string, string>([['GNJBP4CP', 'MSZBEKKY']]);

    const metrics = computePrisma2020Flow(
      makeSymmetricFlowInput({
        dbIds,
        omIds,
        studyGroupingMap,
        dbExcludedCount: 5,
        omExcludedCount: 2,
      })
    );

    // Other counts unchanged (Stage 2 assessed counts reports, not studies)
    expect(metrics.fulltextReportsAssessed).toBe(46);
    expect(metrics.fulltextReportsExcluded).toBe(5);
    expect(metrics.otherMethodsReportsAssessed).toBe(19);
    expect(metrics.otherMethodsReportsExcluded).toBe(2);

    // Arm-level study vs report separation
    expect(metrics.databaseStudiesIncluded).toBe(41);
    expect(metrics.databaseReportsOfIncludedStudies).toBe(41);
    expect(metrics.databaseAdditionalReports).toBe(0);

    expect(metrics.otherMethodsStudiesIncluded).toBe(16);
    expect(metrics.otherMethodsReportsOfIncludedStudies).toBe(17);
    expect(metrics.otherMethodsAdditionalReports).toBe(1);

    expect(metrics.totalStudiesIncluded).toBe(57);
    expect(metrics.totalReportsOfIncludedStudies).toBe(58);
    expect(metrics.additionalReportsOfIncludedStudies).toBe(1);

    // Reconciliation closes cleanly
    expect(metrics.reconciliation.isConsistent).toBe(true);
    expect(metrics.reconciliation.status).toBe('Consistent');
    expect(metrics.reconciliation.eligibilityDiff).toBe(0);
    expect(metrics.reconciliation.otherEligibilityDiff).toBe(0);
    expect(metrics.reconciliation.includedTotalDiff).toBe(0);
    expect(metrics.reconciliation.includedStudiesSumDiff).toBe(0);
    expect(metrics.reconciliation.databaseIncludedReportsDiff).toBe(0);
    expect(metrics.reconciliation.otherIncludedReportsDiff).toBe(0);

    // SVG renders separate studies & reports in all inclusion boxes without reconciliation footer
    const svg = renderPrisma2020Svg(metrics);
    expect(svg).toContain('Studies included (databases)');
    expect(svg).toContain('Studies included: n = 41');
    expect(svg).toContain('Studies included (other methods)');
    expect(svg).toContain('Total studies included in review');
    expect(svg).toContain('Studies included in review: n = 57');
    expect(svg).toContain('Reports of included studies: n = 58');
    expect(svg).toContain('• Additional report of included studies: n = 1');
    expect(svg).toContain('Studies included: n = 16');
    expect(svg).toContain('Reports of included studies: n = 17');
    expect(svg).toContain('• Additional report: n = 1');
    expect(svg).not.toContain('Combined included total');
    expect(svg).not.toContain('Reconciliation');

    // Plural additional reports wording in other-methods column
    const pluralLines = buildIncludedBoxLines({
      ...metrics,
      otherMethodsAdditionalReports: 2,
      additionalReportsOfIncludedStudies: 2,
    });
    expect(pluralLines.otherIncLines).toContain('• Additional reports: n = 2');
    expect(pluralLines.incLines).toContain('• Additional reports of included studies: n = 2');

    // methods_log.json exposes per-arm counts, rule, and reconciliation
    const summary = buildMethodsLogPrismaSummary(metrics);
    expect(summary.databases.studiesIncluded).toBe(41);
    expect(summary.databases.reportsOfIncludedStudies).toBe(41);
    expect(summary.databases.additionalReports).toBe(0);
    expect(summary.otherMethods.studiesIncluded).toBe(16);
    expect(summary.otherMethods.reportsOfIncludedStudies).toBe(17);
    expect(summary.otherMethods.additionalReports).toBe(1);
    expect(summary.totalStudiesIncluded).toBe(57);
    expect(summary.totalReportsOfIncludedStudies).toBe(58);
    expect(summary.additionalReportsOfIncludedStudies).toBe(1);
    expect(summary.studyCountingRule).toBe(PRISMA_STUDY_COUNTING_RULE);

    const methodsJson = JSON.parse(generateMethodsLogJson([], undefined, undefined, null, summary));
    expect(methodsJson.prismaFlow.otherMethods.studiesIncluded).toBe(16);
    expect(methodsJson.prismaFlow.otherMethods.reportsOfIncludedStudies).toBe(17);
    expect(methodsJson.prismaFlow.reconciliation.includedStudiesSumDiff).toBe(0);
  });

  it('handles companion in the other arm (DB primary + OM companion, and OM primary + DB companion)', () => {
    // Direction 1: DB primary (db-1) + OM companion (om-comp)
    const dir1 = computePrisma2020Flow(
      makeSymmetricFlowInput({
        dbIds: ['db-1', 'db-2'],
        omIds: ['om-1', 'om-comp'],
        studyGroupingMap: new Map([['om-comp', 'db-1']]),
      })
    );
    expect(dir1.databaseStudiesIncluded).toBe(2);
    expect(dir1.databaseReportsOfIncludedStudies).toBe(2);
    expect(dir1.databaseAdditionalReports).toBe(0);
    expect(dir1.otherMethodsStudiesIncluded).toBe(1);
    expect(dir1.otherMethodsReportsOfIncludedStudies).toBe(2);
    expect(dir1.otherMethodsAdditionalReports).toBe(1);
    expect(dir1.totalStudiesIncluded).toBe(3);
    expect(dir1.totalReportsOfIncludedStudies).toBe(4);
    expect(dir1.reconciliation.isConsistent).toBe(true);
    expect(dir1.reconciliation.includedStudiesSumDiff).toBe(0);
    expect(dir1.reconciliation.databaseIncludedReportsDiff).toBe(0);
    expect(dir1.reconciliation.otherIncludedReportsDiff).toBe(0);

    // Direction 1 edge: OM arm has ONLY the companion to a DB primary -> 0 OM studies, 1 OM report, 1 OM additional
    const dir1OnlyCompanion = computePrisma2020Flow(
      makeSymmetricFlowInput({
        dbIds: ['db-1'],
        omIds: ['om-comp'],
        studyGroupingMap: new Map([['om-comp', 'db-1']]),
      })
    );
    expect(dir1OnlyCompanion.databaseStudiesIncluded).toBe(1);
    expect(dir1OnlyCompanion.otherMethodsStudiesIncluded).toBe(0);
    expect(dir1OnlyCompanion.otherMethodsReportsOfIncludedStudies).toBe(1);
    expect(dir1OnlyCompanion.otherMethodsAdditionalReports).toBe(1);
    expect(dir1OnlyCompanion.totalStudiesIncluded).toBe(1);
    expect(dir1OnlyCompanion.reconciliation.isConsistent).toBe(true);

    // Direction 2: OM primary (om-1) + DB companion (db-comp)
    const dir2 = computePrisma2020Flow(
      makeSymmetricFlowInput({
        dbIds: ['db-1', 'db-comp'],
        omIds: ['om-1', 'om-2'],
        studyGroupingMap: new Map([['db-comp', 'om-1']]),
      })
    );
    expect(dir2.databaseStudiesIncluded).toBe(1);
    expect(dir2.databaseReportsOfIncludedStudies).toBe(2);
    expect(dir2.databaseAdditionalReports).toBe(1);
    expect(dir2.otherMethodsStudiesIncluded).toBe(2);
    expect(dir2.otherMethodsReportsOfIncludedStudies).toBe(2);
    expect(dir2.otherMethodsAdditionalReports).toBe(0);
    expect(dir2.totalStudiesIncluded).toBe(3);
    expect(dir2.totalReportsOfIncludedStudies).toBe(4);
    expect(dir2.reconciliation.isConsistent).toBe(true);
    expect(dir2.reconciliation.includedStudiesSumDiff).toBe(0);
    expect(dir2.reconciliation.databaseIncludedReportsDiff).toBe(0);
    expect(dir2.reconciliation.otherIncludedReportsDiff).toBe(0);
  });

  it('handles no companions cleanly without Additional report lines', () => {
    const dbIds = Array.from({ length: 41 }, (_, i) => `db-${i + 1}`);
    const omIds = Array.from({ length: 17 }, (_, i) => `om-${i + 1}`);
    const metrics = computePrisma2020Flow(
      makeSymmetricFlowInput({
        dbIds,
        omIds,
        studyGroupingMap: new Map([['db-1', 'db-1']]), // self-mapping guard treated as non-companion
      })
    );

    expect(metrics.databaseStudiesIncluded).toBe(41);
    expect(metrics.databaseReportsOfIncludedStudies).toBe(41);
    expect(metrics.databaseAdditionalReports).toBe(0);
    expect(metrics.otherMethodsStudiesIncluded).toBe(17);
    expect(metrics.otherMethodsReportsOfIncludedStudies).toBe(17);
    expect(metrics.otherMethodsAdditionalReports).toBe(0);
    expect(metrics.totalStudiesIncluded).toBe(58);
    expect(metrics.totalReportsOfIncludedStudies).toBe(58);
    expect(metrics.additionalReportsOfIncludedStudies).toBe(0);
    expect(metrics.reconciliation.isConsistent).toBe(true);

    const svg = renderPrisma2020Svg(metrics);
    expect(svg).toContain('Studies included: n = 17');
    expect(svg).toContain('Reports of included studies: n = 17');
    expect(svg).not.toContain('Combined included total');
    expect(svg).not.toContain('Additional report');
  });
});
