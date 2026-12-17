import { describe, expect, it } from 'vitest';
import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';
import { handleCoreRoutes } from '../virtual-api/handlers-core';
import { handleReportingVisualRoutes } from '../virtual-api/handlers-reporting-visual';
import { handleScreeningRoutes } from '../virtual-api/handlers-screening';

function makeMockArchiveDb(): WorkbenchArchiveDb {
  return {
    schemaVersion: 'slr-workbench-archive/2.0',
    meta: {
      projectName: 'Test', protocolSemver: '1.0.0', codebookVersion: '2.3.0',
      variant: 'full', exportedAt: '2026-12-05T00:00:00Z', dataBlockSha256: 'abc',
      withheldRecordCount: 0, includeHumanNotes: true, recordCount: 2, studyCount: 1,
      appCommitHash: 'deadbeef', protocolVersions: ['v1.0.0#1'], template: 'edge-dt-anatomy.v2.yaml',
      blindLock: { active: false, withheldRecordCount: 0 },
    },
    project: { id: 'p1', name: 'Test', description: '', createdAt: '', updatedAt: '' },
    protocols: { versions: [] },
    prisma: { metrics: {} as WorkbenchArchiveDb['prisma']['metrics'], svg: '<svg/>', activeProtocolVersionId: 'pv1', activeProtocolSemver: '1.0.0', availableProtocols: [] },
    reportsSummary: null,
    exportCounts: null,
    journey: {
      flowAll: { arm: 'ALL', totalIngested: 2, preImportAutomationRemoved: 0, preImportOtherRemoved: 0, importDuplicatesRemoved: 0, postImportMergedCount: 0, reconciliationStatus: 'Consistent', prismaMetrics: {} as WorkbenchArchiveDb['prisma']['metrics'], nodes: [], links: [] },
      flowDatabases: { arm: 'DATABASES', totalIngested: 2, preImportAutomationRemoved: 0, preImportOtherRemoved: 0, importDuplicatesRemoved: 0, postImportMergedCount: 0, reconciliationStatus: 'Consistent', prismaMetrics: {} as WorkbenchArchiveDb['prisma']['metrics'], nodes: [], links: [] },
      flowOtherMethods: { arm: 'OTHER_METHODS', totalIngested: 0, preImportAutomationRemoved: 0, preImportOtherRemoved: 0, importDuplicatesRemoved: 0, postImportMergedCount: 0, reconciliationStatus: 'Consistent', prismaMetrics: {} as WorkbenchArchiveDb['prisma']['metrics'], nodes: [], links: [] },
      records: [
        {
          recordId: 'rec-inc', shortId: 'rec-inc', title: 'Included Edge Twin', authors: 'A. Alpha',
          year: 2026, doi: '10.1000/a', arm: 'DATABASES', sourceDb: 'Scopus',
          canonicalIntoId: null, primaryStudyRecordId: null, isBenchmark: true,
          terminalBucket: 's4_coded', terminalLabel: 'Coded', primaryReason: 'QA: 7/8 (HIGH)',
          decisionActor: 'HUMAN_CONFIRMED', qaBand: 'HIGH', qaTotal: 7, codingStatus: 'CODED',
          rCount: 4, buckets: ['db_identified', 'db_screened', 'total_included', 's3_appraised', 's4_coded'],
          steps: [{ stage: 'S1', status: 'PASSED', summary: 'Included' }],
        },
        {
          recordId: 'rec-exc', shortId: 'rec-exc', title: 'Excluded No DOI Study', authors: 'B. Beta',
          year: 2025, doi: null, arm: 'DATABASES', sourceDb: 'IEEE Xplore',
          canonicalIntoId: null, primaryStudyRecordId: null, isBenchmark: false,
          terminalBucket: 'db_excluded_s1', terminalLabel: 'Stage 1 excluded (EC-2)', primaryReason: 'EC-2',
          decisionActor: 'AI_ONLY', qaBand: null, qaTotal: null, codingStatus: 'NA',
          rCount: null, buckets: ['db_identified', 'db_screened', 'db_excluded_s1'],
          steps: [{ stage: 'S1', status: 'EXCLUDED', summary: 'EC-2' }],
        },
      ],
      sourceRows: [
        {
          sourceRowId: 'sr-db-dup', batchId: 'b1', batchFileName: 'scopus.csv', batchFileSha256: 'abc',
          searchId: 's1', sourceDb: 'Scopus', searchArm: 'S1', prismaColumn: 'DATABASES',
          rowIndex: 2, rawTitle: 'DB Dup', rawDoi: null, rawAuthors: 'A', rawYear: 2026,
          status: 'DUP_WITHIN_FILE', matchedBy: 'DOI', recordId: 'rec-inc', canonicalRecordId: 'rec-inc',
        },
        {
          sourceRowId: 'sr-om-dup', batchId: 'b2', batchFileName: 'snowball.csv', batchFileSha256: 'def',
          searchId: 's2', sourceDb: 'Backward Citation', searchArm: 'BACKWARD_CITATION', prismaColumn: 'OTHER_METHODS',
          rowIndex: 3, rawTitle: 'Other Dup', rawDoi: null, rawAuthors: 'B', rawYear: 2026,
          status: 'DUP_EXISTING', matchedBy: 'TITLE_YEAR', recordId: 'rec-inc', canonicalRecordId: 'rec-inc',
        },
      ],
    sourceDbs: ['IEEE Xplore', 'Scopus'],
    detailsByRecordId: {
      'rec-inc': {
        recordId: 'rec-inc', shortId: 'rec-inc', title: 'Included Edge Twin', authors: 'A. Alpha',
        year: 2026, venue: 'IEEE', doi: '10.1000/a', arm: 'DATABASES', canonicalIntoId: null,
        primaryStudyRecordId: null, isBenchmark: true, steps: [],
        stage0Sources: [
          { sourceRowId: 'sr-1', batchFileName: 'scopus.csv', batchFileSha256: 'abc', sourceDb: 'Scopus', searchArm: 'S1', prismaColumn: 'DATABASES', searchDate: '2026-01-01', rowIndex: 17, rawTitle: 'Included Edge Twin', rawDoi: '10.1000/a', status: 'PRIMARY', matchedBy: null },
          { sourceRowId: 'sr-1b', batchFileName: 'ieee.csv', batchFileSha256: 'def', sourceDb: 'IEEE Xplore', searchArm: 'S2', prismaColumn: 'DATABASES', searchDate: '2026-01-02', rowIndex: 4, rawTitle: 'Included Edge Twin', rawDoi: '10.1000/a', status: 'DUP_EXISTING', matchedBy: 'DOI' },
        ],
        snowballLinks: [],
        dedupe: { canonicalTargetId: null, mergedChildren: [], companionRecords: [], decisions: [{ id: 'dd-1', action: 'KEEP_SEPARATE', similarityScore: 0.85, actor: 'HUMAN', reason: 'Distinct', createdAt: '2026-01-02' }] },
        stage1: { effectiveDecision: 'INCLUDE', actor: 'HUMAN_CONFIRMED', outcomeStatus: 'ASSESSED', primaryReason: 'NONE', needsHuman: false, aiRun: null, criteria: [], humanDecision: null, v1Reference: null },
        retrieval: { effectiveStatus: 'RETRIEVED', notRetrievedReason: null, files: [], derivatives: [], events: [] },
        stage2: null, stage3: { status: 'ASSESSED', primaryStudyRecordId: null, qaTotal: 7, qaBand: 'HIGH', actor: 'HUMAN_CONFIRMED', items: [], humanRationale: null },
        stage4: { status: 'CODED', primaryStudyRecordId: null, coderType: 'HUMAN', codebookVersion: '2.3.0', codebookSha256: null, rCount: 4, mCount: 1, nCount: 1, rmnDimensions: null, validationFlags: [], supersessionCount: 0 },
        auditEvents: [],
      },
    },
    },
    twinAnatomy: { templates: [{ fileName: 'edge-dt-anatomy.v2.yaml', sha256: 'abc' }], activeTemplate: 'edge-dt-anatomy.v2.yaml', data: null },
    records: {
      items: [
        { id: 'rec-inc', projectId: 'p1', canonicalIntoId: null, primaryStudyRecordId: null, title: 'Included Edge Twin', authors: 'A. Alpha', year: 2026, venue: 'IEEE', doi: '10.1000/a', createdAt: '' },
        { id: 'rec-exc', projectId: 'p1', canonicalIntoId: null, primaryStudyRecordId: null, title: 'Excluded No DOI Study', authors: 'B. Beta', year: 2025, venue: 'Sensors', doi: null, createdAt: '' },
      ],
      sourceDbs: ['IEEE Xplore', 'Scopus'],
      detailsByRecordId: {},
    },
    review: {
      stage1: {
        items: [
          { record: { id: 'rec-inc', title: 'Included Edge Twin', authors: 'A. Alpha', doi: '10.1000/a' }, status: { source: 'HUMAN', effectiveDecision: 'INCLUDE', effectivePrimaryCode: 'NONE', needsHuman: false, latestStageResult: { needsHumanReasons: [] } }, tags: ['benchmark'], disagreesWithV1: false },
          { record: { id: 'rec-exc', title: 'Excluded No DOI Study', authors: 'B. Beta', doi: null }, status: { source: 'AI', effectiveDecision: 'EXCLUDE', effectivePrimaryCode: 'EC-2', needsHuman: true, latestStageResult: { needsHumanReasons: ['LOW_CONFIDENCE_EXCLUDE'] } }, tags: [], disagreesWithV1: true },
        ],
        counts: { totalCanonical: 2, screenedCount: 2, unscreenedCount: 0, includedCount: 1, excludedCount: 1, needsHumanCount: 1, humanReviewedCount: 1, disagreementWithV1Count: 1, benchmarkCount: 1 },
        recentHumanDecisions: [],
      },
      stage2: null, stage3: null, sourceDetailsByRecordId: {},
    },
    validation: {
      workbench: null, modelVsHumanByRunId: {},
      codingAgreementCsv: { detail: 'field,agree\r\ndomain,1', summary: 'summary' },
      independentCoreCsv: { detail: 'id,agree\r\nrec-inc,1', summary: 'metric,val\r\npooled,1' },
      stage3AgreementCsv: '',
    },
    coding: { workbench: null, exports: { long: 'col\r\nlong', wide: 'col\r\nwide', supplement: 'col\r\nsupp', agreement: 'col\r\nagr' } },
    reportExports: { prisma_counts_csv: 'section,count\r\nincluded,1', protocol_files: '{"codebookVersion":"2.3.0","files":[]}', methods_log: '{"stages":[]}' },
    runs: [],
  };
}

describe('Offline Read-Only Workbench virtual API handlers', () => {
  it('filters Review queue using item.status across all filters, subFilters, and targetRecordId', async () => {
    const db = makeMockArchiveDb();
    const call = async (qs: string) => {
      const res = handleScreeningRoutes(db, '/api/projects/p1/review', new URLSearchParams(qs));
      expect(res).not.toBeNull();
      return (await res!.json()) as {
        items: Array<{ record: { id: string } }>;
        page: { totalFiltered: number; targetRecordFound?: boolean; targetRecordIndexInPage?: number | null };
      };
    };

    expect((await call('stage=STAGE_1&filter=INCLUDE')).items.map((i) => i.record.id)).toEqual(['rec-inc']);
    expect((await call('stage=STAGE_1&filter=HUMAN_REVIEWED')).items.map((i) => i.record.id)).toEqual(['rec-inc']);
    expect((await call('stage=STAGE_1&filter=NEEDS_HUMAN&subFilter=LOW_CONFIDENCE_EXCLUDE')).items.map((i) => i.record.id)).toEqual(['rec-exc']);
    expect((await call('stage=STAGE_1&filter=EXCLUDE&subFilter=EC-2')).items.map((i) => i.record.id)).toEqual(['rec-exc']);
    expect((await call('stage=STAGE_1&filter=EXCLUDE&subFilter=EC-3')).items).toHaveLength(0);
    expect((await call('stage=STAGE_1&filter=BENCHMARK')).items.map((i) => i.record.id)).toEqual(['rec-inc']);
    expect((await call('stage=STAGE_1&filter=DISAGREEMENT_V1')).items.map((i) => i.record.id)).toEqual(['rec-exc']);
    const targeted = await call('stage=STAGE_1&filter=ALL_SCREENED&record=rec-exc');
    expect(targeted.page.totalFiltered).toBe(2);
    expect(targeted.page.targetRecordFound).toBe(true);
    expect(targeted.page.targetRecordIndexInPage).toBe(1);
  });

  it('serves all offline export types with non-empty content and accurate JSON/CSV headers', async () => {
    const db = makeMockArchiveDb();
    const checkExport = async (type: string, expectedExt: string, expectedSubstr: string) => {
      const res = handleReportingVisualRoutes(db, '/api/projects/p1/reports/export', new URLSearchParams(`type=${type}`));
      expect(res).not.toBeNull();
      expect(res!.headers.get('Content-Disposition')).toContain(`.${expectedExt}`);
      expect(await res!.text()).toContain(expectedSubstr);
    };

    await checkExport('prisma_counts_csv', 'csv', 'section,count');
    await checkExport('protocol_files', 'json', '"codebookVersion":"2.3.0"');
    await checkExport('methods_log', 'json', '"stages"');
    await checkExport('coding_wide', 'csv', 'wide');
    await checkExport('coding_long', 'csv', 'long');
    await checkExport('evidence_supplement', 'csv', 'supp');
    await checkExport('coding_agreement', 'csv', 'domain,1');
    await checkExport('independent_core_agreement', 'csv', 'rec-inc,1');
    await checkExport('independent_core_summary', 'csv', 'pooled,1');
    await checkExport('stage1_decisions', 'csv', 'rec-inc');
    await checkExport('quality_appraisal', 'csv', 'HIGH');
  });

  it('filters offline records by EMPTY_DOI and searchArm and returns real rowIndex and dedupeDecisions', async () => {
    const db = makeMockArchiveDb();
    const emptyDoiRes = handleCoreRoutes(db, '/api/projects/p1/records', new URLSearchParams('status=EMPTY_DOI'));
    const emptyDoi = (await emptyDoiRes!.json()) as { records: Array<{ id: string }> };
    expect(emptyDoi.records.map((r) => r.id)).toEqual(['rec-exc']);

    const armRes = handleCoreRoutes(db, '/api/projects/p1/records', new URLSearchParams('searchArm=S1'));
    const armBody = (await armRes!.json()) as { records: Array<{ id: string }>; searchArms: string[] };
    expect(armBody.records.map((r) => r.id)).toContain('rec-inc');
    expect(armBody.searchArms).toEqual(['S1', 'S2']);

    // Secondary sourceDb (IEEE Xplore) must match rec-inc via stage0Sources, not just primary sourceDb
    const secDbRes = handleCoreRoutes(db, '/api/projects/p1/records', new URLSearchParams('sourceDb=IEEE Xplore'));
    const secDbBody = (await secDbRes!.json()) as { records: Array<{ id: string }> };
    expect(secDbBody.records.map((r) => r.id)).toContain('rec-inc');

    // view=sources&status=REMOVED_PRE&arm=DATABASES must exclude OTHER_METHODS pre-screen removals
    const dbSrcRes = handleCoreRoutes(db, '/api/projects/p1/journey', new URLSearchParams('view=sources&status=REMOVED_PRE&arm=DATABASES'));
    const dbSrcBody = (await dbSrcRes!.json()) as { items: Array<{ sourceRowId: string }>; total: number };
    expect(dbSrcBody.total).toBe(1);
    expect(dbSrcBody.items.map((i) => i.sourceRowId)).toEqual(['sr-db-dup']);

    const detRes = handleCoreRoutes(db, '/api/projects/p1/records', new URLSearchParams('recordId=rec-inc'));
    const detBody = (await detRes!.json()) as {
      detail: {
        sourceTrace: Array<{ sourceRow: { rowIndex: number } }>;
        dedupeDecisions: Array<{ id: string }>;
      };
    };
    expect(detBody.detail.sourceTrace[0]?.sourceRow.rowIndex).toBe(17);
    expect(detBody.detail.dedupeDecisions).toHaveLength(1);
  });

  it('returns only the embedded activeTemplate as selectable from offline /visual/templates', async () => {
    const db = makeMockArchiveDb();
    const multiTplDb: WorkbenchArchiveDb = {
      ...db,
      twinAnatomy: {
        templates: [
          { fileName: 'edge-dt-anatomy.v2.yaml', sha256: 'abc', title: 'Edge DT v2' },
          { fileName: 'edge-dt-anatomy.v1.yaml', sha256: 'def', title: 'Edge DT v1', selectable: true },
        ],
        activeTemplate: 'edge-dt-anatomy.v2.yaml',
        data: { template: { fileName: 'edge-dt-anatomy.v2.yaml', title: 'Edge DT v2', sha256: 'abc' } },
      },
    };
    const res = handleReportingVisualRoutes(multiTplDb, '/api/projects/p1/visual/templates', new URLSearchParams());
    expect(res).not.toBeNull();
    const body = (await res!.json()) as {
      templates: Array<{ fileName: string; title: string; selectable: boolean; valid: boolean }>;
      activeTemplate: string;
    };
    expect(body.activeTemplate).toBe('edge-dt-anatomy.v2.yaml');
    expect(body.templates).toHaveLength(1);
    expect(body.templates[0]).toMatchObject({
      fileName: 'edge-dt-anatomy.v2.yaml',
      title: 'Edge DT v2',
      selectable: true,
      valid: true,
    });

    // When templates list omits activeTemplate, synthesize only the embedded activeTemplate entry
    const missingFromListDb: WorkbenchArchiveDb = {
      ...db,
      twinAnatomy: {
        templates: [{ fileName: 'edge-dt-anatomy.v1.yaml', sha256: 'def' }],
        activeTemplate: 'edge-dt-anatomy.v2.yaml',
        data: { template: { fileName: 'edge-dt-anatomy.v2.yaml', title: 'Embedded v2', sha256: 'xyz' } },
      },
    };
    const res2 = handleReportingVisualRoutes(missingFromListDb, '/api/projects/p1/visual/templates', new URLSearchParams());
    const body2 = (await res2!.json()) as {
      templates: Array<{ fileName: string; title: string; sha256?: string; selectable: boolean; valid: boolean }>;
      activeTemplate: string;
    };
    expect(body2.templates).toEqual([
      { fileName: 'edge-dt-anatomy.v2.yaml', title: 'Embedded v2', sha256: 'xyz', selectable: true, valid: true },
    ]);

    // Blank title on matched template falls back to embedded template title rather than empty string
    const blankTitleDb: WorkbenchArchiveDb = {
      ...db,
      twinAnatomy: {
        templates: [{ fileName: 'edge-dt-anatomy.v2.yaml', title: '   ', sha256: 'abc' }],
        activeTemplate: 'edge-dt-anatomy.v2.yaml',
        data: { template: { fileName: 'edge-dt-anatomy.v2.yaml', title: 'Fallback v2 Title', sha256: 'abc' } },
      },
    };
    const blankRes = handleReportingVisualRoutes(blankTitleDb, '/api/projects/p1/visual/templates', new URLSearchParams());
    const blankBody = (await blankRes!.json()) as { templates: Array<{ title: string }> };
    expect(blankBody.templates[0]?.title).toBe('Fallback v2 Title');

    // When no embedded data exists (even if activeTemplate string is set), return empty templates and 404 on /anatomy
    const noDataDb: WorkbenchArchiveDb = {
      ...db,
      twinAnatomy: { templates: [{ fileName: 'edge-dt-anatomy.v1.yaml', sha256: 'def' }], activeTemplate: 'edge-dt-anatomy.v1.yaml', data: null },
    };
    const res3 = handleReportingVisualRoutes(noDataDb, '/api/projects/p1/visual/templates', new URLSearchParams());
    expect(await res3!.json()).toEqual({ templates: [], activeTemplate: '' });
    const anat404 = handleReportingVisualRoutes(noDataDb, '/api/projects/p1/visual/anatomy', new URLSearchParams());
    expect(anat404?.status).toBe(404);
  });

  it('exports filtered journey records and source rows as CSV and JSON offline', async () => {
    const db = makeMockArchiveDb();
    const recCsv = handleCoreRoutes(
      db,
      '/api/projects/p1/journey',
      new URLSearchParams({ view: 'export', format: 'csv', scope: 'canonical', qaBand: 'HIGH' })
    );
    expect(recCsv?.status).toBe(200);
    expect(await recCsv!.text()).toContain('rec-inc');

    const srcJson = handleCoreRoutes(
      db,
      '/api/projects/p1/journey',
      new URLSearchParams({ view: 'export', format: 'json', scope: 'sources', status: 'REMOVED_PRE', arm: 'DATABASES' })
    );
    expect(srcJson?.status).toBe(200);
    const parsed = (await srcJson!.json()) as { meta: { scope: string; total: number }; items: Array<{ sourceRowId: string }> };
    expect(parsed.meta).toEqual({ scope: 'sources', arm: 'DATABASES', bucket: 'ALL', total: 1 });
    expect(parsed.items[0]?.sourceRowId).toBe('sr-db-dup');
  });

  it('serves /review/source stub and disables /validation JSON workbench offline while keeping agreement CSVs', async () => {
    const db = makeMockArchiveDb();
    const srcRes = handleScreeningRoutes(db, '/api/projects/p1/review/source', new URLSearchParams({ recordId: 'rec-inc' }));
    expect(srcRes?.status).toBe(200);
    expect(await srcRes!.json()).toMatchObject({ recordId: 'rec-inc', activeFile: null, pages: [] });

    const valJson = handleScreeningRoutes(db, '/api/projects/p1/validation', new URLSearchParams());
    expect(valJson).toBeNull();

    const codingCsv = handleScreeningRoutes(db, '/api/projects/p1/validation', new URLSearchParams({ codingAgreement: 'detail' }));
    expect(codingCsv?.status).toBe(200);
    expect(await codingCsv!.text()).toContain('domain,1');
  });
});
