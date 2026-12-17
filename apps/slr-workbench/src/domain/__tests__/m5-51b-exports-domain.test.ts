import { describe, expect, it } from 'vitest';
import {
  countCsvDataRows,
  generateFulltextExclusionsCsv,
  generateIncludedStudiesCsv,
  generateRetrievalLogCsv,
} from '@/domain/reporting/additional-exports';
import { generateScreeningLongCsv } from '@/domain/reporting/replication-bundle';
import { generateDeduplicationLogCsv } from '@/domain/reporting/synthesis-exports';
import { generateValidationResultsCsv } from '@/domain/reporting/validation-results-export';

describe('M5.51b domain exports — CSV generators & validation', () => {
  it('countCsvDataRows handles empty, header-only, BOM, CRLF/LF, trailing blanks, and quoted multi-line cells', () => {
    expect(countCsvDataRows('')).toBe(0);
    expect(countCsvDataRows('\uFEFF')).toBe(0);
    expect(countCsvDataRows('\uFEFFcol1,col2\r\n')).toBe(0);
    expect(countCsvDataRows('col1,col2\nval1,val2\n\n')).toBe(1);
    expect(countCsvDataRows('col1,col2\r\nval1,"line1\r\nline2 ""quoted""\nline3"\r\nval3,val4')).toBe(2);
    expect(countCsvDataRows('col1,col2\r\n"a\rb",c\r"d",e\r\n')).toBe(2);
  });

  it('generateIncludedStudiesCsv, generateFulltextExclusionsCsv, and generateRetrievalLogCsv handle populated and null fields', () => {
    const incCsv = generateIncludedStudiesCsv([
      {
        recordId: 'rec-1',
        shortId: 'rec-1',
        citationKey: 'Smith2025',
        identificationArm: 'DATABASES',
        reportRole: 'PRIMARY',
        primaryStudyRecordId: 'rec-1',
        companionRecordIds: ['rec-2'],
        title: 'Primary Study, "Edge"',
        authors: 'Smith, A.',
        year: 2025,
        venue: 'IEEE',
        doi: '10.1109/1',
        qaTotal: 7.5,
        qaBand: 'HIGH',
        stage4Coded: 'YES',
      },
      {
        recordId: 'rec-2',
        shortId: 'rec-2',
        citationKey: 'Smith2025b',
        identificationArm: 'OTHER_METHODS',
        reportRole: 'COMPANION',
        primaryStudyRecordId: 'rec-1',
        companionRecordIds: [],
        title: 'Companion Report',
        authors: null,
        year: null,
        venue: null,
        doi: null,
        qaTotal: null,
        qaBand: null,
        stage4Coded: 'COMPANION_OF_PRIMARY',
      },
    ]);
    expect(countCsvDataRows(incCsv)).toBe(2);
    expect(incCsv).toContain('DATABASES,PRIMARY,rec-1,rec-2');
    expect(incCsv).toContain('OTHER_METHODS,COMPANION,rec-1,,Companion Report,,,,,,,COMPANION_OF_PRIMARY');

    const ftCsv = generateFulltextExclusionsCsv([
      {
        recordId: 'rec-3',
        shortId: 'rec-3',
        identificationArm: 'DATABASES',
        title: 'Excluded Study',
        authors: null,
        year: null,
        doi: null,
        primaryReasonCode: 'EC-6',
        primaryReasonLabel: 'EC-6 (No evaluation)',
        allViolatedCodes: ['EC-6', 'EC-7'],
        effectiveSource: 'HUMAN',
        humanRationale: 'Line 1\nLine 2',
      },
      {
        recordId: 'rec-4',
        shortId: 'rec-4',
        identificationArm: 'OTHER_METHODS',
        title: 'Excluded Study 2',
        authors: 'Doe, B.',
        year: 2024,
        doi: '10.1000/4',
        primaryReasonCode: 'EC-8',
        primaryReasonLabel: 'EC-8',
        allViolatedCodes: ['EC-8'],
        effectiveSource: 'AI',
        humanRationale: '',
      },
    ]);
    expect(countCsvDataRows(ftCsv)).toBe(2);
    expect(ftCsv).toContain('EC-6; EC-7');

    const retCsv = generateRetrievalLogCsv([
      {
        recordId: 'rec-5',
        shortId: 'rec-5',
        identificationArm: 'DATABASES',
        title: 'Retrieved Paper',
        year: 2025,
        doi: '10.1000/5',
        retrievalStatus: 'RETRIEVED',
        notRetrievedReason: '',
        source: 'LOCAL_FOLDER',
        fileName: 'p5.pdf',
        fileSha256: 'deadbeef',
        lastEventAt: '2026-11-01T00:00:00Z',
      },
      {
        recordId: 'rec-6',
        shortId: 'rec-6',
        identificationArm: 'OTHER_METHODS',
        title: 'Missing Paper',
        year: null,
        doi: null,
        retrievalStatus: 'NOT_RETRIEVED',
        notRetrievedReason: 'PAYWALL',
        source: '',
        fileName: '',
        fileSha256: '',
        lastEventAt: '',
      },
    ]);
    expect(countCsvDataRows(retCsv)).toBe(2);
    expect(retCsv).toContain('NOT_RETRIEVED,PAYWALL');
  });

  it('includes Identification_Arm in deduplication_log and screening_long and normalizes validation rates without kappa on pilot', () => {
    const dedupCsv = generateDeduplicationLogCsv([
      {
        recordId: 'r1',
        identificationArm: 'OTHER_METHODS',
        title: 'Dup Paper',
        year: 2025,
        doi: '10.1/d',
        matchedBy: 'MANUAL_MERGE',
        status: 'POST_IMPORT_MERGED',
        canonicalIntoId: 'r0',
        createdAt: '2026-11-30T00:00:00Z',
      },
    ]);
    expect(dedupCsv).toContain('Record_ID,Identification_Arm,Title');
    expect(dedupCsv).toContain('r1,OTHER_METHODS,Dup Paper');

    const sLong = generateScreeningLongCsv([
      {
        recordId: 'r2',
        identificationArm: 'OTHER_METHODS',
        title: 'T',
        authors: 'A',
        year: 2025,
        doi: null,
        doiSource: null,
        stage1Decision: 'INCLUDE',
        stage1Reason: 'NONE',
        stage1Quote: null,
        stage2Decision: 'INCLUDE',
        stage2Reason: 'NONE',
        stage3Decision: 'INCLUDE',
        stage3QaBand: 'HIGH',
        finalStatus: 'INCLUDED',
        finalStatusLabel: 'Included',
      },
    ]);
    expect(sLong).toContain('Record_ID,Identification_Arm,Title');
    expect(sLong).toContain('r2,OTHER_METHODS,T');

    const valCsv = generateValidationResultsCsv({
      samples: [],
      benchmarkRecall: {
        totalBenchmarks: 40,
        databaseBenchmarksCount: 35,
        citationChasingRecoveredCount: 5,
        stage1Included: 35,
        stage1Recall: 1.0,
        stage1RecallCi95: { lower: 0.9, upper: 1.0 },
        stage1PassTarget: true,
        stage2Included: 40,
        stage2Recall: 1.0,
        stage2RecallCi95: { lower: 0.912, upper: 1.0 },
        totalRecalledCount: 40,
        totalRecallRate: 1.0,
        falseNegativeRecordIds: [],
        missingBenchmarks: [],
      } as unknown as Parameters<typeof generateValidationResultsCsv>[0]['benchmarkRecall'],
      codingCheckReport: {
        totalPapers: 10,
        totalFieldInstances: 10,
        totalCorrections: 1,
        percentFieldsCorrected: 10,
        fieldInstanceAgreement: 90,
        overallAgreement: 0.92,
        items: [
          {
            fieldId: 'F1',
            fieldLabel: 'Latency',
            section: 'runtime',
            fieldType: 'single_choice',
            doubleCodedCount: 10,
            agreedCount: 9,
            correctionsCount: 1,
            agreementRate: 90,
            cohensKappa: 0.8,
            status: 'VERIFIED',
          },
        ],
      },
    });
    expect(valCsv).toContain('1.0000,0.9000,1.0000');
    expect(valCsv).toContain('AI-assisted consistency (not kappa)');
    expect(valCsv).not.toContain('Cohen Kappa');
  });
});
