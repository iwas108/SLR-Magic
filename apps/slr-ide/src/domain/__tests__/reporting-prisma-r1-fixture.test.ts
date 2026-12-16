import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '../reporting/prisma-flow';
import { renderPrisma2020Svg } from '../reporting/prisma-svg';
import {
  deriveScreeningFinalStatus,
  generateScreeningLongCsv,
  type ScreeningLongRow,
} from '../reporting/replication-bundle';

describe('domain/reporting/prisma-flow (R1 Hand-Computed Fixture)', () => {
  it('computes PRISMA flow with awaiting records, D3 QA inclusion, and snowballed records (R1 point 6 hand-computed fixture)', () => {
    // =========================================================================
    // HAND-COMPUTED FIXTURE FOR MILESTONE R1 (PRISMA COUNTING CORRECTNESS)
    // =========================================================================
    //
    // 1. IDENTIFICATION (Databases & Registers):
    //    - 1 search: hitsReported = 10, rowsImported = 9
    //    - Database records identified = 9
    //    - Database duplicates removed = 2
    //    - Database records screened (canonical pool) = 9 - 2 = 7
    //
    // 2. STAGE 1 SCREENING (Title / Abstract):
    //    Total database canonical records: 7
    //    - db-rec-1: unscreened (no decision)             -> Awaiting (Stage 1)
    //    - db-rec-2: excluded with EC-1                   -> EXCLUDED_STAGE_1
    //    - db-rec-3: included                             -> passes to retrieval
    //    - db-rec-4: included                             -> passes to retrieval
    //    - db-rec-5: included                             -> passes to retrieval
    //    - db-rec-6: unscreened (no decision)             -> Awaiting (Stage 1)
    //    - db-rec-7: included                             -> passes to retrieval
    //    Stage 1 Summary:
    //    - stage1Screened = 5 (db-rec-2, 3, 4, 5, 7)
    //    - stage1Excluded = 1 (db-rec-2 with EC-1)
    //    - awaitingStage1Screening = 2 (db-rec-1, db-rec-6)
    //    - Reports sought for retrieval = 4 (db-rec-3, 4, 5, 7)
    //
    // 3. FULL-TEXT RETRIEVAL:
    //    Total reports sought: 4
    //    - db-rec-3: retrieval pending (no event yet)     -> Awaiting (Retrieval)
    //    - db-rec-4: not retrieved (reason: 'Paywalled')  -> NOT_RETRIEVED
    //    - db-rec-5: retrieved (PDF attached)             -> passes to Stage 2
    //    - db-rec-7: retrieved (PDF attached)             -> passes to Stage 2
    //    Retrieval Summary:
    //    - fulltextReportsSought = 4
    //    - fulltextReportsNotRetrieved = 1 (db-rec-4)
    //    - awaitingRetrieval = 1 (db-rec-3)
    //    - Retrieved & eligible for assessment = 2 (db-rec-5, db-rec-7)
    //
    // 4. STAGE 2 ELIGIBILITY (Full Text):
    //    Total retrieved reports assessed: 2 (db-rec-5, db-rec-7)
    //    - db-rec-5: excluded with EC-6                   -> EXCLUDED_STAGE_2
    //    - db-rec-7: included                             -> passes to Stage 3 QA
    //    Stage 2 Summary:
    //    - fulltextReportsAssessed = 2 (db-rec-5, db-rec-7)
    //    - fulltextReportsExcluded = 1 (db-rec-5 with EC-6)
    //    - awaitingStage2Assessment = 0
    //    - Database studies included = 1 (db-rec-7)
    //
    // 5. STAGE 3 QUALITY APPRAISAL (D3: QA never excludes):
    //    - db-rec-7: QA band LOW (score < 4.0)            -> INCLUDED
    //    Stage 3 Summary:
    //    - stage3QualityAppraisalExcluded = 0
    //    - QA Band breakdown for database included studies: LOW = 1
    //
    // 6. OTHER METHODS (Citation Chasing / Snowballing):
    //    - otherMethodsRecordsIdentified = 2
    //    - otherMethodsDuplicatesRemoved = 0
    //    - otherMethodsReportsSought = 2 (sb-rec-1, sb-rec-2)
    //    - otherMethodsReportsNotRetrieved = 0
    //    - sb-rec-1: retrieved -> Stage 2 included -> QA band HIGH -> INCLUDED
    //    - sb-rec-2: retrieved -> Stage 2 excluded with EC-6       -> EXCLUDED_STAGE_2
    //    Other Methods Summary:
    //    - otherMethodsReportsAssessed = 2
    //    - otherMethodsReportsExcluded = 1 (sb-rec-2)
    //    - otherMethodsStudiesIncluded = 1 (sb-rec-1)
    //
    // 7. OVERALL TOTALS & COMBINED INCLUSION:
    //    - totalStudiesIncluded = 1 (Database: db-rec-7) + 1 (Other Methods: sb-rec-1) = 2
    //    - totalReportsOfIncludedStudies = 2
    //    - totalAwaiting = 2 (Stage 1) + 1 (Retrieval) + 0 (Stage 2) = 3
    //    - QA Band breakdown across included studies (n = 2):
    //      - HIGH = 1 (sb-rec-1)
    //      - LOW = 1 (db-rec-7, D3: included despite low QA score)
    //      - MODERATE = 0
    //      - unassessed = 0
    //    - Reconciliation Status: 'Incomplete (3 awaiting)'
    //    - isConsistent: false (review in progress)
    // =========================================================================

    const stage1Decisions = [
      { recordId: 'db-rec-1', decision: null },
      { recordId: 'db-rec-2', decision: 'EXCLUDE' as const, primaryReason: 'EC-1' },
      { recordId: 'db-rec-3', decision: 'INCLUDE' as const },
      { recordId: 'db-rec-4', decision: 'INCLUDE' as const },
      { recordId: 'db-rec-5', decision: 'INCLUDE' as const },
      { recordId: 'db-rec-6', decision: null },
      { recordId: 'db-rec-7', decision: 'INCLUDE' as const },
      // Snowballed records
      { recordId: 'sb-rec-1', decision: 'INCLUDE' as const, isOtherMethods: true },
      { recordId: 'sb-rec-2', decision: 'INCLUDE' as const, isOtherMethods: true },
    ];

    const retrievalEvents = [
      { recordId: 'db-rec-3', retrieved: false, pending: true },
      { recordId: 'db-rec-4', retrieved: false, reason: 'Paywalled' },
      { recordId: 'db-rec-5', retrieved: true },
      { recordId: 'db-rec-7', retrieved: true },
      // Snowballed records
      { recordId: 'sb-rec-1', retrieved: true, isOtherMethods: true },
      { recordId: 'sb-rec-2', retrieved: true, isOtherMethods: true },
    ];

    const stage2Decisions = [
      { recordId: 'db-rec-5', decision: 'EXCLUDE' as const, primaryReason: 'EC-6' },
      { recordId: 'db-rec-7', decision: 'INCLUDE' as const },
      // Snowballed records
      { recordId: 'sb-rec-1', decision: 'INCLUDE' as const, isOtherMethods: true },
      { recordId: 'sb-rec-2', decision: 'EXCLUDE' as const, primaryReason: 'EC-6', isOtherMethods: true },
    ];

    const stage3Decisions = [
      { recordId: 'db-rec-7', qaBand: 'LOW' },
      { recordId: 'sb-rec-1', qaBand: 'HIGH', isOtherMethods: true },
    ];

    const metrics = computePrisma2020Flow({
      databaseSearches: [{ hitsReported: 10, rowsImported: 9 }],
      databaseRecordsIdentified: 9,
      databaseDuplicatesRemoved: 2,
      otherMethodsRecordsIdentified: 2,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions,
      retrievalEvents,
      stage2Decisions,
      stage3Decisions,
      finalIncludedRecordIds: new Set(['db-rec-7', 'sb-rec-1']),
      codedRecordIds: new Set(['db-rec-7', 'sb-rec-1']),
      protocolCriteria: [
        { code: 'EC-1', title: 'Publication type or language', stage: 'STAGE_1_TA' },
        { code: 'EC-6', title: 'No runtime metric on the edge hardware', stage: 'STAGE_2_FT' },
      ],
    });

    // 1. Identification Box
    expect(metrics.databaseRecordsIdentified).toBe(9);
    expect(metrics.databaseDuplicatesRemoved).toBe(2);
    expect(metrics.databaseRecordsScreened).toBe(7);

    // 2. Stage 1 Screening Boxes
    expect(metrics.stage1Screened).toBe(5);
    expect(metrics.stage1Excluded).toBe(1);
    expect(metrics.stage1ExclusionReasons).toEqual([
      { code: 'EC-1', label: 'EC-1 (Publication type or language)', count: 1 },
    ]);
    expect(metrics.awaitingStage1Screening).toBe(2);

    // 3. Retrieval Boxes
    expect(metrics.fulltextReportsSought).toBe(4);
    expect(metrics.fulltextReportsNotRetrieved).toBe(1);
    expect(metrics.fulltextNotRetrievedReasons).toEqual([
      { reason: 'Paywalled', count: 1 },
    ]);
    expect(metrics.awaitingRetrieval).toBe(1);

    // 4. Stage 2 Eligibility Boxes
    expect(metrics.fulltextReportsAssessed).toBe(2);
    expect(metrics.fulltextReportsExcluded).toBe(1);
    expect(metrics.stage2ExclusionReasons).toEqual([
      { code: 'EC-6', label: 'EC-6 (No runtime metric on the edge hardware)', count: 1 },
    ]);
    expect(metrics.awaitingStage2Assessment).toBe(0);

    // 5. Stage 3 Quality Appraisal (D3: does not exclude)
    expect(metrics.stage3QualityAppraisalExcluded).toBe(0);
    expect(metrics.qaBandCounts).toEqual({
      high: 1,
      moderate: 0,
      low: 1,
      unassessed: 0,
    });

    // 6. Other Methods Column (Snowballing)
    expect(metrics.otherMethodsRecordsIdentified).toBe(2);
    expect(metrics.otherMethodsDuplicatesRemoved).toBe(0);
    expect(metrics.otherMethodsReportsSought).toBe(2);
    expect(metrics.otherMethodsReportsNotRetrieved).toBe(0);
    expect(metrics.otherMethodsReportsAssessed).toBe(2);
    expect(metrics.otherMethodsReportsExcluded).toBe(1);
    expect(metrics.otherMethodsStudiesIncluded).toBe(1);

    // 7. Combined Included Studies (1 database + 1 other methods = 2)
    expect(metrics.totalStudiesIncluded).toBe(2);
    expect(metrics.totalReportsOfIncludedStudies).toBe(2);
    expect(metrics.studiesCodedInStage4).toBe(2);

    // 8. Reconciliation Invariants & Awaiting Counts
    expect(metrics.totalAwaiting).toBe(3);
    expect(metrics.reconciliation.status).toBe('Incomplete (3 awaiting)');
    expect(metrics.reconciliation.isConsistent).toBe(false);
    expect(metrics.reconciliation.databaseScreeningDiff).toBe(0);
    expect(metrics.reconciliation.retrievalDiff).toBe(0);
    expect(metrics.reconciliation.eligibilityDiff).toBe(0);

    // 9. Diagram SVG Rendering Verification
    const svg = renderPrisma2020Svg(metrics);
    expect(svg).toContain('Awaiting screening: n = 2');
    expect(svg).toContain('Awaiting retrieval: n = 1');
    expect(svg).not.toContain('Reconciliation');
    expect(svg).toContain('Studies included in review: n = 2');
    expect(svg).toContain('Reports of included studies: n = 2');
    expect(svg).not.toContain('QA appraisal:');
    expect(svg).not.toContain('Studies coded (Stage 4):');

    // 10. Verification of Export Status Mapping Alignment (R1.1 Fix 1)
    const records = [
      { id: 'db-rec-1', title: 'DB Paper 1', authors: 'Auth 1', year: 2024, doi: '10.1001/1' },
      { id: 'db-rec-2', title: 'DB Paper 2', authors: 'Auth 2', year: 2024, doi: '10.1001/2' },
      { id: 'db-rec-3', title: 'DB Paper 3', authors: 'Auth 3', year: 2024, doi: '10.1001/3' },
      { id: 'db-rec-4', title: 'DB Paper 4', authors: 'Auth 4', year: 2024, doi: '10.1001/4' },
      { id: 'db-rec-5', title: 'DB Paper 5', authors: 'Auth 5', year: 2024, doi: '10.1001/5' },
      { id: 'db-rec-6', title: 'DB Paper 6', authors: 'Auth 6', year: 2024, doi: '10.1001/6' },
      { id: 'db-rec-7', title: 'DB Paper 7', authors: 'Auth 7', year: 2024, doi: '10.1001/7' },
      { id: 'sb-rec-1', title: 'Snowball Paper 1', authors: 'Auth S1', year: 2024, doi: '10.1002/1' },
      { id: 'sb-rec-2', title: 'Snowball Paper 2', authors: 'Auth S2', year: 2024, doi: '10.1002/2' },
    ];

    const exportRows: ScreeningLongRow[] = records.map((rec) => {
      const s1 = stage1Decisions.find((d) => d.recordId === rec.id);
      const ret = retrievalEvents.find((r) => r.recordId === rec.id);
      const s2 = stage2Decisions.find((d) => d.recordId === rec.id);
      const s3 = stage3Decisions.find((d) => d.recordId === rec.id);
      const status = deriveScreeningFinalStatus({
        stage1Decision: s1?.decision ?? null,
        retrievalStatus: ret ? (ret.retrieved ? 'RETRIEVED' : (ret.reason ? 'NOT_RETRIEVED' : 'PENDING')) : null,
        notRetrievedReason: ret?.reason ?? null,
        stage2Decision: s2?.decision ?? null,
      });
      return {
        recordId: rec.id,
        title: rec.title,
        authors: rec.authors,
        year: rec.year,
        doi: rec.doi,
        stage1Decision: s1?.decision ?? null,
        stage1Reason: s1?.primaryReason ?? null,
        stage1Quote: null,
        stage2Decision: s2?.decision ?? null,
        stage2Reason: s2?.primaryReason ?? null,
        stage3Decision: s3 ? 'INCLUDE' : null,
        stage3QaBand: s3?.qaBand ?? null,
        finalStatus: status.code,
        finalStatusLabel: status.label,
      };
    });

    const statusMap = new Map(exportRows.map((r) => [r.recordId, r.finalStatus]));
    expect(statusMap.get('db-rec-1')).toBe('AWAITING_STAGE_1');
    expect(statusMap.get('db-rec-2')).toBe('EXCLUDED_STAGE_1');
    expect(statusMap.get('db-rec-3')).toBe('AWAITING_RETRIEVAL');
    expect(statusMap.get('db-rec-4')).toBe('NOT_RETRIEVED');
    expect(statusMap.get('db-rec-5')).toBe('EXCLUDED_STAGE_2');
    expect(statusMap.get('db-rec-6')).toBe('AWAITING_STAGE_1');
    expect(statusMap.get('db-rec-7')).toBe('INCLUDED');
    expect(statusMap.get('sb-rec-1')).toBe('INCLUDED');
    expect(statusMap.get('sb-rec-2')).toBe('EXCLUDED_STAGE_2');

    const csv = generateScreeningLongCsv(exportRows);
    expect(csv).toContain('Final_Status,Final_Status_Label');
    expect(csv).toContain('AWAITING_STAGE_1,Awaiting (Stage 1 screening)');
    expect(csv).toContain('EXCLUDED_STAGE_1,Excluded (Stage 1)');
    expect(csv).toContain('INCLUDED,Included study');
  });
});
