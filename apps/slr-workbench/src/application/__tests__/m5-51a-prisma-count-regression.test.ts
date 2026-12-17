import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { seedRegressionProject } from './helpers/m5-51a-fixture-seed';

describe('M5.51a PRISMA count regression guard', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-51a-reg';
  let pvId = '';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    container.projects.insert({
      id: projectId,
      name: 'M5.51a Regression Guard',
      description: 'Locks all PRISMA arm arithmetic before M5.51a changes',
      createdAt: container.clock.nowIso(),
      updatedAt: container.clock.nowIso(),
    });
    const seeded = seedProtocolFromDocs(container, projectId);
    if (!seeded.ok) throw new Error(seeded.error);
    pvId = seeded.value.id;
    container.dbHandle.sqlite
      .prepare(`UPDATE protocol_versions SET status = 'FROZEN', frozen_at = ? WHERE id = ?`)
      .run(container.clock.nowIso(), pvId);
    seedRegressionProject(container, projectId, pvId);
  });

  afterEach(() => {
    container.close();
  });

  it('preserves exact PRISMA counts across both arms, D23 grouping, QA bands, and reconciliation', () => {
    const res = getPrismaFlowDiagram(container, projectId, pvId);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const m = res.value.metrics;
    expect({
      databasesSearchedCount: m.databasesSearchedCount,
      databaseHitsReported: m.databaseHitsReported,
      databaseRecordsIdentified: m.databaseRecordsIdentified,
      databaseAutomationRemoved: m.databaseAutomationRemoved,
      databaseOtherRemoved: m.databaseOtherRemoved,
      databaseDuplicatesRemoved: m.databaseDuplicatesRemoved,
      databaseRecordsScreened: m.databaseRecordsScreened,
      stage1Screened: m.stage1Screened,
      stage1Included: m.stage1Included,
      stage1Excluded: m.stage1Excluded,
      fulltextReportsSought: m.fulltextReportsSought,
      fulltextReportsNotRetrieved: m.fulltextReportsNotRetrieved,
      fulltextReportsAssessed: m.fulltextReportsAssessed,
      fulltextReportsExcluded: m.fulltextReportsExcluded,
      databaseStudiesIncluded: m.databaseStudiesIncluded,
      databaseReportsOfIncludedStudies: m.databaseReportsOfIncludedStudies,
      databaseAdditionalReports: m.databaseAdditionalReports,
      otherMethodsRecordsIdentified: m.otherMethodsRecordsIdentified,
      otherMethodsAutomationRemoved: m.otherMethodsAutomationRemoved,
      otherMethodsDuplicatesRemoved: m.otherMethodsDuplicatesRemoved,
      otherMethodsUniqueRecords: m.otherMethodsUniqueRecords,
      otherStage1Excluded: m.otherStage1Excluded,
      otherMethodsReportsSought: m.otherMethodsReportsSought,
      otherMethodsReportsNotRetrieved: m.otherMethodsReportsNotRetrieved,
      otherMethodsReportsAssessed: m.otherMethodsReportsAssessed,
      otherMethodsReportsExcluded: m.otherMethodsReportsExcluded,
      otherMethodsStudiesIncluded: m.otherMethodsStudiesIncluded,
      otherMethodsReportsOfIncludedStudies: m.otherMethodsReportsOfIncludedStudies,
      otherMethodsAdditionalReports: m.otherMethodsAdditionalReports,
      totalStudiesIncluded: m.totalStudiesIncluded,
      totalReportsOfIncludedStudies: m.totalReportsOfIncludedStudies,
      additionalReportsOfIncludedStudies: m.additionalReportsOfIncludedStudies,
      qaBandCounts: m.qaBandCounts,
      studiesCodedInStage4: m.studiesCodedInStage4,
      rmnLatencyCounts: m.rmnLatencyCounts,
      reconciliation: m.reconciliation,
    }).toEqual({
      databasesSearchedCount: 2,
      databaseHitsReported: 15,
      databaseRecordsIdentified: 12,
      databaseAutomationRemoved: 2,
      databaseOtherRemoved: 1,
      databaseDuplicatesRemoved: 3,
      databaseRecordsScreened: 9,
      stage1Screened: 9,
      stage1Included: 6,
      stage1Excluded: 3,
      fulltextReportsSought: 6,
      fulltextReportsNotRetrieved: 1,
      fulltextReportsAssessed: 5,
      fulltextReportsExcluded: 3,
      databaseStudiesIncluded: 2,
      databaseReportsOfIncludedStudies: 2,
      databaseAdditionalReports: 0,
      otherMethodsRecordsIdentified: 18,
      otherMethodsAutomationRemoved: 2,
      otherMethodsDuplicatesRemoved: 2,
      otherMethodsUniqueRecords: 14,
      otherStage1Excluded: 6,
      otherMethodsReportsSought: 8,
      otherMethodsReportsNotRetrieved: 1,
      otherMethodsReportsAssessed: 7,
      otherMethodsReportsExcluded: 4,
      otherMethodsStudiesIncluded: 2,
      otherMethodsReportsOfIncludedStudies: 3,
      otherMethodsAdditionalReports: 1,
      totalStudiesIncluded: 4,
      totalReportsOfIncludedStudies: 5,
      additionalReportsOfIncludedStudies: 1,
      qaBandCounts: { high: 2, moderate: 1, low: 1, unassessed: 0 },
      studiesCodedInStage4: 4,
      rmnLatencyCounts: { R: 2, M: 1, N: 1 },
      reconciliation: {
        isConsistent: true,
        status: 'Consistent',
        totalAwaiting: 0,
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
      },
    });
  });
});
