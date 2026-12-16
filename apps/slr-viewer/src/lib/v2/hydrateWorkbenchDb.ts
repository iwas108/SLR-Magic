import type { SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';
import { buildCodebookMetrics } from './hydration/hydrateCodebookMetrics';
import { buildFallbackPrisma, buildHydratedProtocolVersion } from './hydration/hydratePrismaFlow';
import { buildHydratedJourneyRecords, buildHydratedRecordsItems } from './hydration/hydrateRecordsAndReview';
import { buildHydratedCodingAndDetails, buildHydratedFlowGraph } from './hydration/hydrateCodingAndJourney';

export function hydrateWorkbenchDb(snapshot: SlrViewerSnapshotV2): WorkbenchArchiveDb {
  const codebookMetrics = buildCodebookMetrics(snapshot);
  const hitlSummary = {
    provenanceSummary: snapshot.provenanceSummary,
    consistencyRuns: snapshot.consistencyRuns,
  };

  if (snapshot.workbench) {
    const wb = snapshot.workbench as unknown as WorkbenchArchiveDb;
    return {
      ...wb,
      codebookMetrics: wb.codebookMetrics ?? codebookMetrics,
      hitlSummary: wb.hitlSummary ?? hitlSummary,
    };
  }

  const { metrics, svg } = buildFallbackPrisma(snapshot);
  const protocolVersion = buildHydratedProtocolVersion(snapshot);
  const journeyRecords = buildHydratedJourneyRecords(snapshot);
  const { codingItems, detailsByRecordId } = buildHydratedCodingAndDetails(snapshot);

  return {
    schemaVersion: 'slr-workbench-archive/2.0',
    meta: {
      projectName: snapshot.projectTitle,
      protocolSemver: snapshot.protocol.version,
      codebookVersion: snapshot.protocol.version,
      variant: 'full',
      exportedAt: snapshot.exportedAt,
      dataBlockSha256: snapshot.dataBlockSha256 ?? '0'.repeat(64),
      withheldRecordCount: 0,
      includeHumanNotes: true,
      recordCount: snapshot.records.length,
      studyCount: metrics.totalStudiesIncluded,
      appCommitHash: 'slr-viewer-v2',
      protocolVersions: [`v${snapshot.protocol.version}#1`],
      template: '',
      blindLock: { active: false, withheldRecordCount: 0 },
    },
    project: {
      id: snapshot.projectId,
      name: snapshot.projectTitle,
      description: `Domain: ${snapshot.domainContext}`,
      createdAt: snapshot.exportedAt,
      updatedAt: snapshot.exportedAt,
    },
    protocols: { versions: [protocolVersion] },
    prisma: {
      metrics,
      svg,
      activeProtocolVersionId: snapshot.protocol.id,
      activeProtocolSemver: snapshot.protocol.version,
      availableProtocols: [
        {
          id: snapshot.protocol.id,
          semver: snapshot.protocol.version,
          status: snapshot.protocol.frozenAt ? 'FROZEN' : 'DRAFT',
          versionNumber: 1,
          createdAt: snapshot.exportedAt,
          frozenAt: snapshot.protocol.frozenAt ?? null,
        },
      ],
    },
    reportsSummary: { validationSummary: null },
    exportCounts: null,
    journey: {
      flowAll: buildHydratedFlowGraph('ALL', metrics, snapshot),
      flowDatabases: buildHydratedFlowGraph('DATABASES', metrics, snapshot),
      flowOtherMethods: buildHydratedFlowGraph('OTHER_METHODS', metrics, snapshot),
      records: journeyRecords,
      sourceRows: [],
      sourceDbs: ['Snapshot'],
      detailsByRecordId,
    },
    twinAnatomy: { templates: [], activeTemplate: '', data: null },
    records: { items: buildHydratedRecordsItems(snapshot), sourceDbs: ['Snapshot'], detailsByRecordId: {} },
    review: { stage1: null, stage2: null, stage3: null, sourceDetailsByRecordId: {} },
    validation: {
      workbench: null,
      modelVsHumanByRunId: {},
      codingAgreementCsv: { detail: '', summary: '' },
      independentCoreCsv: { detail: '', summary: '' },
      stage3AgreementCsv: '',
    },
    coding: {
      workbench: {
        projectId: snapshot.projectId,
        activeProtocol: { id: snapshot.protocol.id, semver: snapshot.protocol.version, versionNumber: 1, status: 'FROZEN' },
        activeProtocolId: snapshot.protocol.id,
        stage4ProtocolId: snapshot.protocol.id,
        codebook: protocolVersion.codebook,
        maxQuoteWords: 40,
        amendments: [],
        stats: {
          totalRecords: snapshot.records.length,
          totalEligible: snapshot.records.length,
          codedCount: snapshot.records.filter((r) => r.finalStage === 4).length,
          verifiedCount: snapshot.provenanceSummary.humanVerifiedCount,
          inReviewCount: 0,
          flaggedCount: 0,
        },
        filterCounts: {},
        items: codingItems,
        blindLock: { active: false, lockedRecordCount: 0 },
      },
      exports: { long: '', wide: '', supplement: '', agreement: '' },
    },
    reportExports: {},
    runs: [],
    workflowConfig: null,
    codebookMetrics,
    hitlSummary,
  };
}
