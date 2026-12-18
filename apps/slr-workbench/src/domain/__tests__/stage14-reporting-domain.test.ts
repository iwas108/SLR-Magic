import { describe, expect, it } from 'vitest';
import type { PortablePaperRecordV2 } from '@slr-magic/contracts';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import {
  buildPrisma2020ChecklistRows,
  generatePrisma2020ChecklistCsv,
  generatePrisma2020ChecklistMarkdown,
} from '@/domain/reporting/prisma-2020-checklist';
import {
  generateIncludedStudiesCslJson,
  generateIncludedStudiesRis,
  generateTable1Csv,
  generateTable1Markdown,
  toTable1RowsFromPortable,
} from '@/domain/reporting/table1-and-citations';
import {
  generateCitationCff,
  generateFrictionlessDataPackageJson,
} from '@/domain/reporting/fair-metadata';
import { sanitizeWorkbenchArchive } from '@/domain/reporting/workbench-archive-sanitizer';
import { computeBenchmarkRecallSummary } from '@/domain/reporting/benchmark-recall-summary';
import { deriveSearchDateSummary } from '@/domain/reporting/prisma-helpers';
import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';

const SAMPLE_METRICS: Prisma2020FlowMetrics = {
  projectName: 'Edge DT Review',
  searchDateSummary: '2026-01-01',
  databasesSearchedCount: 2,
  databaseHitsReported: 100,
  databaseTotalIdentified: 100,
  databaseRecordsAfterPreRemoval: 90,
  databaseRecordsIdentified: 90,
  databaseDuplicatesRemoved: 10,
  databaseRecordsScreened: 90,
  otherMethodsRecordsIdentified: 5,
  otherMethodsDuplicatesRemoved: 0,
  otherMethodsUniqueRecords: 5,
  otherMethodsReportsSought: 5,
  otherMethodsReportsNotRetrieved: 0,
  otherMethodsReportsAssessed: 5,
  otherMethodsReportsExcluded: 3,
  otherMethodsExclusionReasons: [],
  otherMethodsStudiesIncluded: 2,
  otherMethodsReportsOfIncludedStudies: 2,
  otherMethodsAdditionalReports: 0,
  stage1Screened: 90,
  stage1Excluded: 70,
  stage1Included: 20,
  stage1AwaitingHumanDecision: 0,
  stage1NotYetScreened: 0,
  stage1ExclusionReasons: [],
  fulltextReportsSought: 20,
  fulltextReportsNotRetrieved: 2,
  fulltextNotRetrievedReasons: [],
  fulltextReportsAssessed: 18,
  fulltextReportsExcluded: 8,
  stage2ExclusionReasons: [],
  stage3QualityAppraisalExcluded: 0,
  totalStudiesIncluded: 12,
  totalReportsOfIncludedStudies: 12,
  additionalReportsOfIncludedStudies: 0,
  studiesCodedInStage4: 12,
  awaitingStage1Screening: 0,
  awaitingRetrieval: 0,
  awaitingStage2Assessment: 0,
  totalAwaiting: 0,
  qaBandCounts: { high: 8, moderate: 3, low: 1, unassessed: 0 },
  rmnLatencyCounts: { R: 10, M: 2, N: 0 },
  reconciliation: { isConsistent: true, status: 'PASS', totalAwaiting: 0, databaseScreeningDiff: 0, retrievalDiff: 0, eligibilityDiff: 0 },
} as unknown as Prisma2020FlowMetrics;

describe('Stage 14: Pure-Domain Reporting, Table 1, RIS/CSL-JSON, PRISMA Checklist & FAIR', () => {
  it('builds PRISMA 2020 27-item compliance checklist in Markdown and CSV', () => {
    const rows = buildPrisma2020ChecklistRows({
      projectName: 'Edge DT Review',
      protocolSemver: '2.0.0',
      hasFrozenProtocol: true,
      metrics: SAMPLE_METRICS,
      codedStudiesCount: 12,
      humanVerifiedCount: 10,
      hasValidationRun: true,
    });
    expect(rows.length).toBe(29); // 27 items including 10a/10b and 16a/16b
    const md = generatePrisma2020ChecklistMarkdown(rows);
    expect(md).toContain('# PRISMA 2020 Compliance Matrix');
    expect(md).toContain('Edge DT Review');
    const csv = generatePrisma2020ChecklistCsv(rows);
    expect(csv).toContain('Item,Section,Topic,Status,Evidence_Note');
    expect(csv).toContain('Reported');

    const emptyRows = buildPrisma2020ChecklistRows({
      projectName: 'Empty',
      protocolSemver: '0.1.0',
      hasFrozenProtocol: false,
      metrics: {
        ...SAMPLE_METRICS,
        databasesSearchedCount: 0,
        stage1Screened: 0,
        fulltextReportsAssessed: 0,
        fulltextReportsExcluded: 0,
        totalStudiesIncluded: 0,
      },
      codedStudiesCount: 0,
      humanVerifiedCount: 0,
      hasValidationRun: false,
    });
    expect(emptyRows.some((r) => r.status === 'Not Reported')).toBe(true);
  });

  it('builds Table 1 (Markdown + CSV), RIS, and CSL-JSON exports', () => {
    const portable: PortablePaperRecordV2[] = [
      {
        id: 'p1',
        canonicalDoi: '10.1000/p1',
        title: 'Edge DT on ESP32',
        authors: ['Smith, John', 'Alice Bob', 'Solo'],
        year: 2024,
        venue: 'IEEE IoT',
        provenanceBadge: 'HUMAN_VERIFIED',
        finalDecision: 'INCLUDE',
        finalStage: 4,
        extracted: { platform: ['ESP32'], open: true, closed: false, count: 42, empty: null, arrEmpty: [] },
        quality: {},
      },
      {
        id: 'p3',
        canonicalDoi: null,
        title: 'Minimal Study',
        authors: [', '],
        year: null,
        venue: null,
        provenanceBadge: 'PENDING',
        finalDecision: 'INCLUDE',
        finalStage: 4,
        extracted: {},
        quality: {},
      },
      {
        id: 'p2',
        canonicalDoi: null,
        title: 'Excluded Paper',
        authors: [],
        year: null,
        venue: null,
        provenanceBadge: 'PENDING',
        finalDecision: 'EXCLUDE',
        finalStage: 2,
        extracted: {},
        quality: {},
      },
    ];
    const table1Rows = toTable1RowsFromPortable(portable);
    expect(table1Rows).toHaveLength(2);
    const mdDefault = generateTable1Markdown([
      { ...table1Rows[0]!, qaTotal: 7, qaBand: null },
      { ...table1Rows[1]!, title: 'Study, "Quoted"', authors: ['Smith,'], qaTotal: null, qaBand: null },
    ]);
    expect(mdDefault).toContain('| 7 |');
    expect(mdDefault).toContain('| — |');
    const cslSpecial = JSON.parse(generateIncludedStudiesCslJson([
      { ...table1Rows[1]!, authors: ['Smith,', ' , John'] },
    ])) as Array<{ author: Array<{ family: string; given?: string }> }>;
    expect(cslSpecial[0]?.author[0]).toEqual({ family: 'Smith' });
    expect(cslSpecial[0]?.author[1]).toEqual({ family: ', John', given: 'John' });
    const csvQuoted = generateTable1Csv([
      { ...table1Rows[1]!, title: 'Study, "Quoted"', venue: 'Conf, 1' },
    ]);
    expect(csvQuoted).toContain('"Study, ""Quoted"""');
    const md = generateTable1Markdown(
      [
        { ...table1Rows[0]!, qaTotal: 7, qaBand: 'HIGH' },
        { ...table1Rows[1]!, qaBand: 'LOW', provenance: undefined },
      ],
      ['platform', 'open', 'closed', 'count', 'empty', 'arrEmpty'],
    );
    expect(md).toContain('Smith, John et al. (2024)');
    expect(md).toContain('7 (HIGH)');
    expect(md).toContain('ESP32');
    expect(md).toContain('Yes');
    expect(md).toContain('No');
    expect(md).toContain('42');

    const csv = generateTable1Csv(
      [
        { ...table1Rows[0]!, arm: 'DATABASE', qaTotal: 7, qaBand: 'HIGH' },
        { ...table1Rows[1]!, provenance: undefined },
      ],
      ['platform', 'open'],
    );
    expect(csv).toContain('Study_ID,Authors_Year,Title');
    expect(csv).toContain('DATABASE');

    const ris = generateIncludedStudiesRis(table1Rows);
    expect(ris).toContain('TY  - JOUR');
    expect(ris).toContain('AU  - Smith, John');
    expect(ris).toContain('DO  - 10.1000/p1');
    expect(ris).toContain('ER  - ');

    const csl = JSON.parse(generateIncludedStudiesCslJson(table1Rows)) as Array<{ author: Array<{ family: string; given?: string }> }>;
    expect(csl).toHaveLength(2);
    expect(csl[0]?.author[0]).toEqual({ family: 'Smith', given: 'John' });
    expect(csl[0]?.author[1]).toEqual({ family: 'Bob', given: 'Alice' });
    expect(csl[0]?.author[2]).toEqual({ family: 'Solo' });
  });

  it('builds CITATION.cff and Frictionless datapackage.json FAIR metadata', () => {
    const cff = generateCitationCff({
      title: 'Edge DT "SLR"',
      version: '2.0.0',
      dateReleased: '2026-12-18T00:00:00.000Z',
      abstract: 'Replication package',
      keywords: ['SLR', 'Digital Twin', ''],
    });
    expect(cff).toContain('cff-version: 1.2.0');
    expect(cff).toContain('keywords:');

    const dp = JSON.parse(
      generateFrictionlessDataPackageJson({
        name: '---',
        title: 'Edge DT Review',
        version: '2.0.0',
        createdAt: '2026-12-18T00:00:00.000Z',
        resources: [
          { path: 'included_studies.csv', sha256: 'abc', bytes: 120 },
          { path: 'prisma_2020_flow.svg', sha256: 'def', bytes: 500 },
          { path: 'prisma_2020_flow.pdf', sha256: 'ghi', bytes: 1500 },
          { path: 'prisma_counts.json', sha256: 'jkl', bytes: 80 },
          { path: 'prisma_2020_checklist.md', sha256: 'mno', bytes: 200 },
          { path: 'included_studies.ris', sha256: 'pqr', bytes: 90 },
          { path: 'README.txt', sha256: 'stu', bytes: 40 },
        ],
      }),
    ) as { resources: Array<{ format: string }> };
    expect(dp.resources.map((r) => r.format)).toEqual(['csv', 'svg', 'pdf', 'json', 'md', 'ris', 'txt']);
  });

  it('truncates text inside quote containers while preserving protocol text fields outside quote containers', () => {
    const long55 = Array.from({ length: 55 }, (_, i) => `word${i}`).join(' ');
    const sanitized = sanitizeWorkbenchArchive(
      {
        researchQuestions: [{ id: 'RQ1', text: long55 }],
        quotes: [{ text: long55 }],
      } as unknown as WorkbenchArchiveDb,
      true,
    ) as unknown as {
      researchQuestions: Array<{ text: string }>;
      quotes: Array<{ text: string }>;
    };
    expect(sanitized.researchQuestions[0]?.text).toBe(long55);
    expect(sanitized.quotes[0]?.text.endsWith(' ...')).toBe(true);
  });

  it('covers benchmark recall summary and search date summary tie-break branches', () => {
    const recall = computeBenchmarkRecallSummary({
      totalBenchmarks: 2,
      stage1Included: 2,
      stage1Recall: 1,
      stage1RecallCi95: { lower: 0.5, upper: 1 },
      databaseBenchmarksCount: 1,
      citationChasingRecoveryByStudy: [
        { benchmarkId: 'b1', found: true, foundVia: 'CITATION_CHASING', stage1Decision: 'INCLUDE' },
      ],
    } as never);
    expect(recall).not.toBeNull();
    const dateSummary = deriveSearchDateSummary([
      { prismaColumn: 'OTHER_METHODS', sourceDb: 'CrossRef', searchDate: '2026-01-01' },
      { prismaColumn: 'OTHER_METHODS', sourceDb: 'OpenAlex', searchDate: '2026-01-01' },
      { prismaColumn: 'DATABASES', sourceDb: 'Scopus', searchDate: '2026-01-01' },
    ]);
    expect(dateSummary).toContain('search');
    expect(dateSummary).toContain('CrossRef');
  });
});
