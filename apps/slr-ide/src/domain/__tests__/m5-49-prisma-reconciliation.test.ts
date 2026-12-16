import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '../reporting/prisma-flow';
import {
  buildMethodsLogPrismaSummary,
  hasPrismaReconciliationDiscrepancy,
} from '../reporting/prisma-not-retrieved';
import {
  buildIncludedBoxLines,
  computeIncludedStudiesReconciliation,
  computePerArmIncludedSummary,
} from '../reporting/prisma-study-grouping';
import { renderPrisma2020Svg } from '../reporting/prisma-svg';
import type { ComputePrismaFlowInput } from '../reporting/types';

function makeInput(
  dbIds: ReadonlyArray<string>,
  omIds: ReadonlyArray<string>,
  studyGroupingMap?: ReadonlyMap<string, string>,
  finalIncludedRecordIds?: ReadonlySet<string>
): ComputePrismaFlowInput {
  return {
    projectName: 'M5.49 Reconciliation',
    databaseSearches: [{ sourceDb: 'Scopus', hitsReported: dbIds.length, rowsImported: dbIds.length }],
    databaseRecordsIdentified: dbIds.length,
    databaseDuplicatesRemoved: 0,
    otherMethodsRecordsIdentified: omIds.length,
    otherMethodsDuplicatesRemoved: 0,
    stage1Decisions: [
      ...dbIds.map((recordId) => ({ recordId, decision: 'INCLUDE' as const })),
      ...omIds.map((recordId) => ({ recordId, decision: 'INCLUDE' as const, isOtherMethods: true })),
    ],
    retrievalEvents: [
      ...dbIds.map((recordId) => ({ recordId, retrieved: true })),
      ...omIds.map((recordId) => ({ recordId, retrieved: true, isOtherMethods: true })),
    ],
    stage2Decisions: [
      ...dbIds.map((recordId) => ({ recordId, decision: 'INCLUDE' as const })),
      ...omIds.map((recordId) => ({ recordId, decision: 'INCLUDE' as const, isOtherMethods: true })),
    ],
    stage3Decisions: [],
    finalIncludedRecordIds: finalIncludedRecordIds ?? new Set([...dbIds, ...omIds]),
    studyGroupingMap,
    codedRecordIds: new Set(dbIds),
  };
}

describe('M5.49 PRISMA included studies vs reports reconciliation checks', () => {
  it('flags pre-fix 41+17 != 57 and orphaned companion sum mismatches as Discrepancy', () => {
    const preFixDiffs = computeIncludedStudiesReconciliation({
      databaseStudiesIncluded: 41,
      databaseReportsOfIncludedStudies: 41,
      databaseAdditionalReports: 0,
      otherMethodsStudiesIncluded: 17,
      otherMethodsReportsOfIncludedStudies: 17,
      otherMethodsAdditionalReports: 1,
      totalStudiesIncluded: 57,
    });
    expect(preFixDiffs).toEqual({
      includedStudiesSumDiff: -1,
      databaseIncludedReportsDiff: 0,
      otherIncludedReportsDiff: -1,
    });

    const orphanMetrics = computePrisma2020Flow(
      makeInput(['db-1'], ['om-orphan-comp'], new Map([['om-orphan-comp', 'missing-primary']]))
    );
    expect(orphanMetrics.databaseStudiesIncluded).toBe(1);
    expect(orphanMetrics.otherMethodsStudiesIncluded).toBe(0);
    expect(orphanMetrics.totalStudiesIncluded).toBe(2);
    expect(orphanMetrics.reconciliation.includedStudiesSumDiff).toBe(1);
    expect(orphanMetrics.reconciliation.isConsistent).toBe(false);
    expect(orphanMetrics.reconciliation.status).toBe(
      'Discrepancy: included studies and reports counts do not reconcile'
    );
    const orphanSvg = renderPrisma2020Svg(orphanMetrics);
    expect(orphanSvg).not.toContain('PRISMA 2020 Reconciliation');
    expect(orphanSvg).not.toContain('Discrepancy: included studies and reports counts do not reconcile');
  });

  it('flags per-arm reports-minus-additional != studies mismatches for both DB and other-methods arms', () => {
    const dupDbMetrics = computePrisma2020Flow(
      makeInput(['db-1', 'db-1'], ['om-1'], undefined, new Set(['db-1', 'om-1']))
    );
    expect(dupDbMetrics.reconciliation.databaseIncludedReportsDiff).toBe(1);
    expect(dupDbMetrics.reconciliation.isConsistent).toBe(false);
    expect(dupDbMetrics.reconciliation.status).toBe(
      'Discrepancy: included studies and reports counts do not reconcile'
    );

    const dupOmMetrics = computePrisma2020Flow(
      makeInput(['db-1'], ['om-1', 'om-1'], undefined, new Set(['db-1', 'om-1']))
    );
    expect(dupOmMetrics.reconciliation.otherIncludedReportsDiff).toBe(1);
    expect(dupOmMetrics.reconciliation.isConsistent).toBe(false);
    expect(dupOmMetrics.reconciliation.status).toBe(
      'Discrepancy: included studies and reports counts do not reconcile'
    );

    // Fallback when finalIncludedRecordIds is empty
    const emptyFinalSummary = computePerArmIncludedSummary({
      dbIncludedRecordIds: ['db-1'],
      otherIncludedRecordIds: ['om-1', 'om-2'],
      finalIncludedRecordIds: new Set(),
      studyGroupingMap: new Map([['om-2', 'om-1']]),
    });
    expect(emptyFinalSummary.totalStudiesIncluded).toBe(2);
    expect(emptyFinalSummary.totalReportsOfIncludedStudies).toBe(3);
    expect(emptyFinalSummary.includedStudiesSumDiff).toBe(0);

    // Legacy partial metrics fallback
    const partialMetrics = {
      ...dupOmMetrics,
      databaseStudiesIncluded: undefined,
      databaseReportsOfIncludedStudies: undefined,
      databaseAdditionalReports: undefined,
      otherMethodsReportsOfIncludedStudies: undefined,
      otherMethodsAdditionalReports: undefined,
      additionalReportsOfIncludedStudies: undefined,
    };
    const fallbackSummary = buildMethodsLogPrismaSummary(partialMetrics);
    expect(fallbackSummary.databases.studiesIncluded).toBe(1);
    expect(fallbackSummary.otherMethods.reportsOfIncludedStudies).toBe(1);
    expect(fallbackSummary.additionalReportsOfIncludedStudies).toBe(0);
    expect(buildIncludedBoxLines(partialMetrics).otherIncLines).toContain(
      'Reports of included studies: n = 1'
    );

    // Direct hasPrismaReconciliationDiscrepancy coverage for new optional keys
    const zeroDiffs = {
      databaseScreeningDiff: 0,
      retrievalDiff: 0,
      eligibilityDiff: 0,
      notRetrievedReasonsDiff: 0,
      otherIdentificationDiff: 0,
      otherScreeningDiff: 0,
      otherRetrievalDiff: 0,
      otherNotRetrievedReasonsDiff: 0,
      otherEligibilityDiff: 0,
      includedTotalDiff: 0,
      includedStudiesSumDiff: 0,
      databaseIncludedReportsDiff: 0,
      otherIncludedReportsDiff: 0,
    };
    expect(hasPrismaReconciliationDiscrepancy(zeroDiffs)).toBe(false);
    expect(hasPrismaReconciliationDiscrepancy({ ...zeroDiffs, includedStudiesSumDiff: 1 })).toBe(true);
    expect(hasPrismaReconciliationDiscrepancy({ ...zeroDiffs, databaseIncludedReportsDiff: 1 })).toBe(true);
    expect(hasPrismaReconciliationDiscrepancy({ ...zeroDiffs, otherIncludedReportsDiff: 1 })).toBe(true);
  });
});
