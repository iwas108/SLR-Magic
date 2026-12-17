import { describe, expect, it } from 'vitest';
import { buildReplicationManifest, buildReplicationManifestCounts } from '@/domain/reporting/replication-bundle';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { generateValidationResultsCsv } from '@/domain/reporting/validation-results-export';
import { computeBenchmarkRecall } from '@/domain/validation/benchmark-recall';

describe('M5.51d domain — benchmark recall & manifest counts', () => {
  it('Item 1, 2 & 6: computes 46-study benchmark recall without 11/40, Stage 2 pilot + re-pilot, and separate Clopper-Pearson column', () => {
    const dbRecords = Array.from({ length: 40 }, (_, i) => ({
      id: `db-b-${i + 1}`,
      title: `DB Benchmark ${i + 1}`,
    }));
    const ccRecords = [
      { id: 'cc-b-1', title: 'Missing 1', isCitationChasing: true },
      { id: 'cc-b-2', title: 'Missing 2', isCitationChasing: true },
    ];
    const s1Map = new Map<string, 'INCLUDE' | 'EXCLUDE'>([
      ...dbRecords.map((r) => [r.id, 'INCLUDE'] as const),
      ['cc-b-1', 'INCLUDE'],
      ['cc-b-2', 'INCLUDE'],
    ]);
    // 29 database benchmarks excluded at Stage 2 — must NOT reduce Stage 1 benchmark recall!
    const s2Map = new Map<string, 'INCLUDE' | 'EXCLUDE'>([
      ...dbRecords.slice(0, 29).map((r) => [r.id, 'EXCLUDE'] as const),
      ...dbRecords.slice(29).map((r) => [r.id, 'INCLUDE'] as const),
      ['cc-b-1', 'INCLUDE'],
      ['cc-b-2', 'EXCLUDE'],
    ]);

    const bm = computeBenchmarkRecall({
      benchmarkRecords: [...dbRecords, ...ccRecords],
      stage1DecisionsByRecordId: s1Map,
      stage2DecisionsByRecordId: s2Map,
      nonDatabaseRecoveryByStudy: [
        { key: 's1', shortLabel: 'S1', doi: '10.1/1', title: 'T1', found: true, foundVia: 'CITATION_CHASING', recordId: 'cc-b-1', stage1Decision: 'INCLUDE', stage2Decision: 'INCLUDE' },
        { key: 's2', shortLabel: 'S2', doi: '10.1/2', title: 'T2', found: true, foundVia: 'CITATION_CHASING', recordId: 'cc-b-2', stage1Decision: 'INCLUDE', stage2Decision: 'EXCLUDE' },
        { key: 's3', shortLabel: 'S3', doi: '10.1/3', title: 'T3', found: false, foundVia: null, recordId: null, stage1Decision: 'NOT_FOUND', stage2Decision: 'NOT_FOUND' },
        { key: 's4', shortLabel: 'S4', doi: '10.1/4', title: 'T4', found: false, foundVia: null, recordId: null, stage1Decision: 'NOT_FOUND', stage2Decision: 'NOT_FOUND' },
        { key: 's5', shortLabel: 'S5', doi: '10.1/5', title: 'T5', found: false, foundVia: null, recordId: null, stage1Decision: 'NOT_FOUND', stage2Decision: 'NOT_FOUND' },
        { key: 's6', shortLabel: 'S6', doi: '10.1/6', title: 'T6', found: false, foundVia: null, recordId: null, stage1Decision: 'NOT_FOUND', stage2Decision: 'NOT_FOUND' },
      ],
    });

    const csv = generateValidationResultsCsv({
      samples: [],
      benchmarkRecall: bm,
      stage1ExclusionAuditReport: {
        sampleId: 'sa-1',
        seed: 'audit-1',
        targetSize: 100,
        completedCount: 100,
        pendingCount: 0,
        isComplete: true,
        falseNegativeCount: 4,
        trueNegativeCount: 96,
        estimatedFnRate: 0.04,
        estimatedFnRateCi95: { lower: 0.0157, upper: 0.0984 },
        exactUpper95: 0.089,
        falseNegativeRecordIds: [],
      },
      stage2PilotV1Comparison: {
        sampleId: 'p-82',
        sampleSeed: 'pilot-seed',
        targetSize: 82,
        protocolVersion: '1.1.0',
        comparison: {
          stage: 'STAGE_2',
          agreement: {
            matrix: { tp: 24, fp: 9, fn: 6, tn: 43, total: 82 },
            percentAgreement: 0.8171,
            percentAgreementCi95: { lower: 0.72, upper: 0.886 },
            cohensKappa: 0.64,
            cohensKappaCi95: { lower: 0.47, upper: 0.79 },
            pabak: 0.634,
            gwetsAc1: 0.65,
            sensitivityRecall: 0.8,
            sensitivityRecallCi95: { lower: 0.62, upper: 0.91 },
            specificity: 0.8269,
            precisionPpv: 0.7273,
            npv: 0.8776,
            f1Score: 0.7619,
          },
          disagreementCounts: { PROMPT_ERROR: 5, INTENDED_D1_D5: 8, V1_ERROR: 2, UNCLASSIFIED: 0 },
          items: [
            {
              recordId: 'rec-d1',
              title: 'Disagreed Paper',
              stage: 'STAGE_2',
              v1Decision: 'INCLUDE',
              v1ExclusionCode: null,
              v2Decision: 'EXCLUDE',
              v2PrimaryCode: 'EC-7',
              isAgreement: false,
              disagreementLabel: 'INTENDED_D1_D5',
              notes: 'D11 lab simulator exclusion',
            },
          ],
        },
      },
      stage2Repilot: {
        runId: 'run-repilot',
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
          disagreementRecords: [
            {
              shortId: 'REC00001',
              recordId: 'rec-REC00001',
              modelDecision: 'INCLUDE',
              humanDecision: 'EXCLUDE',
              humanCreatedAt: '2026-11-26T12:00:00Z',
            },
          ],
        },
      },
    });

    expect(csv).not.toContain('11/40');
    expect(csv).toContain('Databases Stage 1 Recall,Database-indexed benchmarks (40 of 46),40,0,1.0000');
    expect(csv).toContain('Citation Chasing Recovery,Non-database benchmarks (6 of 46),6,4,0.3333');
    expect(csv).toContain('Benchmark Recall (Non-Database Study),S1 (s1),cc-b-1,1,0,1.0000');
    expect(csv).toContain('Benchmark Recall (Non-Database Study),S3 (s3),NOT_FOUND,1,1,0.0000');
    expect(csv).toContain('Total Benchmark Recall (Full Set),Full benchmark set (46),46,4,0.9130');
    expect(csv).toContain('Stage 1 Exclusion Audit,False Negative Rate (Exclusion Audit),Excluded records (n=100),100,4,0.0400,0.0157,0.0984,Wilson 95% (two-sided),0.0890');
    expect(csv).toContain('Stage 2 Pilot Agreement,v1 Reference Decision Concordance,"Stage 2 Pilot (v1.1.0, 82 records)",82,1,0.8171');
    expect(csv).toContain('Stage 2 Pilot Agreement,v1 Reference Cohen\'s Kappa,"Stage 2 Pilot (v1.1.0, 82 records)",82,1,0.6400');
    expect(csv).toContain('Stage 2 Re-Pilot Agreement,Model vs Human Concordance (At the time (human decisions up to 2026-11-01)),"Stage 2 Re-Pilot (v1.2.0, 50 adjudicated records) — At the time (human decisions up to 2026-11-01)",50,0,1.0000');
    expect(csv).toContain('Stage 2 Re-Pilot Agreement,Model vs Human Concordance (Against final human decisions),"Stage 2 Re-Pilot (v1.2.0, 52 adjudicated records) — Against final human decisions",52,11,0.7885');
    expect(csv).toContain('REC00001 (AI INCLUDE vs Human EXCLUDE)');
    expect(csv).toContain('post-run adjudications: 1 (WVMYX963)');
  });

  it('Item 5: builds clearly named manifest counts without snowballLinks and preserves per-file count/unit', () => {
    const metrics = computePrisma2020Flow({
      databaseSearches: [{ sourceDb: 'Scopus', hitsReported: 10, rowsImported: 10 }],
      databaseRecordsIdentified: 10,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 5,
      otherMethodsDuplicatesRemoved: 1,
      otherMethodsUniqueRecords: 4,
      stage1Decisions: [{ recordId: 'r1', decision: 'INCLUDE', outcomeStatus: 'ASSESSED' }],
      retrievalEvents: [{ recordId: 'r1', retrieved: true }],
      stage2Decisions: [{ recordId: 'r1', decision: 'INCLUDE', outcomeStatus: 'ASSESSED' }],
      stage3Decisions: [],
      finalIncludedRecordIds: new Set(['r1']),
      codedRecordIds: new Set(['r1']),
    });
    const counts = buildReplicationManifestCounts(metrics, 14);
    expect(counts).toEqual({
      canonicalRecords: 14,
      stage1ScreenedRecords: 1,
      fulltextReportsAssessed: 1,
      studiesIncluded: 1,
      reportsOfIncludedStudies: 1,
      codingRecordsOfRecord: 1,
      otherMethodsRecordsIdentified: 5,
    });
    const manifest = buildReplicationManifest({
      projectId: 'p1',
      projectName: 'P1',
      exportTimestamp: '2026-12-01T00:00:00Z',
      protocolVersion: '1.4.1',
      protocolSha256: 'sha',
      counts,
      fileContents: [{ path: 'included_studies.csv', content: 'h\nr1\n', count: 1, unit: 'reports' }],
    });
    expect(manifest.files[0]?.count).toBe(1);
    expect(manifest.files[0]?.unit).toBe('reports');
    expect((manifest.counts as unknown as Record<string, unknown>).snowballLinks).toBeUndefined();
  });
});
