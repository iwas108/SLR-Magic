import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '../reporting/prisma-flow';

describe('M5.32 domain PRISMA 2020 Option (a)+(b)', () => {
  it('routes technical NOT_ASSESSED and unresolved needsHuman Stage 2 exclusions into awaiting counts', () => {
    const flow = computePrisma2020Flow({
      databaseSearches: [{ sourceDb: 'IEEE', hitsReported: 6, rowsImported: 6 }],
      databaseRecordsIdentified: 6,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 5,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [
        { recordId: 'db-1', decision: 'INCLUDE', source: 'AI', outcomeStatus: 'ASSESSED' },
        { recordId: 'db-2', decision: 'INCLUDE', source: 'AI', outcomeStatus: 'ASSESSED' },
        { recordId: 'db-3', decision: 'INCLUDE', source: 'AI', outcomeStatus: 'ASSESSED' },
        { recordId: 'db-4', decision: 'INCLUDE', source: 'AI', outcomeStatus: 'ASSESSED' },
        { recordId: 'db-5', decision: 'EXCLUDE', primaryReason: 'EC-1', source: 'AI', outcomeStatus: 'ASSESSED' },
        { recordId: 'db-6', decision: null, source: 'AI', outcomeStatus: 'NOT_ASSESSED', errorCode: 'OUTPUT_TOKEN_CUTOFF', needsHuman: true },
        { recordId: 'om-1', decision: 'INCLUDE', source: 'HUMAN', isOtherMethods: true, outcomeStatus: 'ASSESSED' },
        { recordId: 'om-2', decision: 'INCLUDE', source: 'HUMAN', isOtherMethods: true, outcomeStatus: 'ASSESSED' },
        { recordId: 'om-3', decision: 'INCLUDE', source: 'HUMAN', isOtherMethods: true, outcomeStatus: 'ASSESSED' },
        { recordId: 'om-4', decision: 'EXCLUDE', primaryReason: 'EC-1', source: 'AI', isOtherMethods: true, outcomeStatus: 'ASSESSED' },
        { recordId: 'om-5', decision: null, source: 'AI', isOtherMethods: true, outcomeStatus: 'NOT_ASSESSED', errorCode: 'LLM_TIMEOUT', needsHuman: true },
      ],
      retrievalEvents: [
        { recordId: 'db-1', retrieved: true },
        { recordId: 'db-2', retrieved: true },
        { recordId: 'db-3', retrieved: true },
        { recordId: 'db-4', retrieved: true },
        { recordId: 'om-1', retrieved: true, isOtherMethods: true },
        { recordId: 'om-2', retrieved: true, isOtherMethods: true },
        { recordId: 'om-3', retrieved: true, isOtherMethods: true },
      ],
      stage2Decisions: [
        { recordId: 'db-1', decision: 'INCLUDE', outcomeStatus: 'ASSESSED', needsHuman: false },
        { recordId: 'db-2', decision: 'EXCLUDE', primaryReason: 'EC-4', allReasons: ['EC-4'], outcomeStatus: 'ASSESSED', needsHuman: false },
        { recordId: 'db-3', decision: 'EXCLUDE', primaryReason: 'EC-5', allReasons: ['EC-5'], outcomeStatus: 'ASSESSED', needsHuman: true },
        { recordId: 'db-4', decision: null, outcomeStatus: 'NOT_ASSESSED', errorCode: 'PDF_LIMIT_EXCEEDED', needsHuman: true },
        { recordId: 'om-1', decision: 'INCLUDE', isOtherMethods: true, outcomeStatus: 'ASSESSED', needsHuman: false },
        { recordId: 'om-2', decision: 'EXCLUDE', primaryReason: 'EC-6', allReasons: ['EC-6'], isOtherMethods: true, outcomeStatus: 'ASSESSED', needsHuman: true },
        { recordId: 'om-3', decision: null, isOtherMethods: true, outcomeStatus: 'NOT_ASSESSED', errorCode: 'PDF_LIMIT_EXCEEDED', needsHuman: true },
      ],
      stage3Decisions: [
        { recordId: 'db-1', decision: null, qaBand: null, outcomeStatus: 'NOT_ASSESSED' },
        { recordId: 'om-1', decision: 'INCLUDE', qaBand: 'HIGH', isOtherMethods: true, outcomeStatus: 'ASSESSED' },
      ],
      finalIncludedRecordIds: new Set(['db-1', 'om-1']),
      codedRecordIds: new Set(['om-1']),
      protocolCriteria: [
        { code: 'EC-1', title: 'Scope' },
        { code: 'EC-4', title: 'Primary empirical' },
        { code: 'EC-5', title: 'DT validation' },
        { code: 'EC-6', title: 'Evidence depth' },
      ],
    });

    expect(flow.stage1Screened).toBe(6);
    expect(flow.stage1Excluded).toBe(1);
    expect(flow.awaitingStage1Screening).toBe(1);
    expect(flow.fulltextReportsSought).toBe(4);
    expect(flow.fulltextReportsAssessed).toBe(2);
    expect(flow.fulltextReportsExcluded).toBe(1);
    expect(flow.stage2ExclusionReasons).toEqual([{ code: 'EC-4', label: 'EC-4 (Primary empirical)', count: 1 }]);
    expect(flow.awaitingStage2Assessment).toBe(2);

    expect(flow.otherStage1Excluded).toBe(1);
    expect(flow.otherMethodsReportsSought).toBe(3);
    expect(flow.otherMethodsReportsAssessed).toBe(1);
    expect(flow.otherMethodsReportsExcluded).toBe(0);
    expect(flow.otherMethodsStudiesIncluded).toBe(1);
    expect(flow.totalAwaiting).toBe(6);

    expect(flow.totalStudiesIncluded).toBe(2);
    expect(flow.qaBandCounts.high).toBe(1);
    expect(flow.qaBandCounts.unassessed).toBe(1);
    expect(flow.reconciliation.databaseScreeningDiff).toBe(0);
    expect(flow.reconciliation.retrievalDiff).toBe(0);
    expect(flow.reconciliation.eligibilityDiff).toBe(0);
    expect(flow.reconciliation.isConsistent).toBe(false);
    expect(flow.reconciliation.status).toContain('Incomplete (');
  });
});
