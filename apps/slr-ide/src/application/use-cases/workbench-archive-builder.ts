import type { JourneyRepositoryPort } from '@/application/ports/journey-ports';
import { computeCodingWorkbenchStats, countCodingQueueFilters } from '@/domain/coding/queue-filters';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { renderPrisma2020Svg } from '@/domain/reporting/prisma-svg';
import { sanitizeWorkbenchArchive } from '@/domain/reporting/workbench-archive-sanitizer';
import type { WorkbenchArchiveDb, WorkbenchArchiveVariant } from '@/domain/reporting/workbench-archive-types';
import { err, ok, type Result } from '@/domain/shared/result';
import { loadCodingOfRecordDataset } from './coding-record-dataset';
import { enrichProtocolVersion } from './protocol-dto';
import { getOrComputeValidationWorkbench, getOrCreateSharedSnapshot } from './reporting-read-cache';
import { getReportExportCounts } from './reporting-export-counts-use-case';
import { getReportsSummary } from './reporting-summary-use-case';
import type { ReviewExplorerUseCaseDeps } from './review-explorer-use-case';
import { getStage1ReviewWorkbench } from './review-use-cases';
import type { ScreeningUseCaseDeps } from './screening-dto';
import { getTwinAnatomyScenes } from './twin-anatomy-use-case';
import { buildAnatomyProvenanceFromJourneyRows } from './twin-anatomy-provenance';
import type { ValidationUseCaseDeps } from './validation-dto';
import { computeProjectCodebookMetrics } from './codebook-metrics-use-case';
import { getProjectWorkflowConfig } from './project-workflow-use-cases';
import { buildArchiveCodingExports, buildArchiveReportExports } from './workbench-archive-exports';
import { buildArchiveJourneySection } from './workbench-archive-journey-helper';

export type WorkbenchArchiveBuilderDeps = ReviewExplorerUseCaseDeps & {
  readonly journey?: JourneyRepositoryPort;
};

export function buildWorkbenchArchiveDb(
  deps: WorkbenchArchiveBuilderDeps,
  projectId: string,
  opts: {
    readonly variant: WorkbenchArchiveVariant;
    readonly includeHumanNotes: boolean;
    readonly protocolVersionId?: string;
    readonly template?: string;
    readonly appCommitHash: string;
  }
): Result<WorkbenchArchiveDb> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const allProtocols = deps.protocols.listByProject(projectId);
  const activeProtocol = selectActiveProtocolVersion(allProtocols, opts.protocolVersionId);
  const pvId = activeProtocol?.id;

  const dataset = loadCodingOfRecordDataset(deps, projectId, pvId);
  const lockedIds = dataset.blindLockState.lockedRecordIds;
  const snapshot = getOrCreateSharedSnapshot(deps, projectId, pvId);
  const flowInput = deps.reporting.getPrismaFlowData(projectId, pvId, lockedIds, snapshot);
  const metrics = computePrisma2020Flow({ ...flowInput, projectName: project.name });
  const svg = renderPrisma2020Svg(metrics);
  const includedRows = deps.reporting.getIncludedStudiesData?.(projectId, pvId, lockedIds, snapshot) ?? [];

  const journeySection = buildArchiveJourneySection({
    deps,
    projectId,
    pvId,
    variant: opts.variant,
    metrics,
    dataset,
    activeCodebookSha256: activeProtocol?.contentSha256 ?? null,
    snapshot,
  });
  const {
    flowAll, flowDatabases, flowOtherMethods,
    records: journeyRecords, sourceDbs: journeySourceDbs,
    sourceRows: journeySourceRows, detailsByRecordId: journeyDetails,
  } = journeySection;

  const anatomyRes = getTwinAnatomyScenes(deps, projectId, {
    template: opts.template,
    protocolVersionId: pvId,
    preloaded: {
      dataset,
      includedRows,
      ...(deps.journey ? { provenanceById: buildAnatomyProvenanceFromJourneyRows(journeyRecords, dataset.items) } : {}),
    },
  });
  const anatomyFallback = {
    activeCodebookVersion: activeProtocol?.codebook?.version ?? '1.0.0',
    blindLock: { active: lockedIds.size > 0, withheldRecordCount: lockedIds.size },
    template: { fileName: opts.template ?? '', sha256: '' },
  };
  const anatomyData = anatomyRes.ok ? anatomyRes.value : anatomyFallback;

  const valDeps = deps as unknown as ValidationUseCaseDeps;
  const valRes = valDeps.validation && valDeps.identification && valDeps.screening
    ? getOrComputeValidationWorkbench({ ...valDeps, reporting: deps.reporting }, projectId)
    : null;
  const summaryRes = getReportsSummary(deps, projectId, pvId, {
    snapshot,
    flowData: flowInput,
    validationWorkbench: valRes?.ok ? valRes.value : undefined,
  });
  if (!summaryRes.ok) return summaryRes;

  const reportExports = buildArchiveReportExports({
    deps,
    projectId,
    protocolVersionId: pvId,
    metrics,
    svg,
    snapshot,
    validationWorkbench: valRes?.ok ? valRes.value : undefined,
  });
  const codingExports = buildArchiveCodingExports({ deps: valDeps, projectId, dataset });

  const countsRes = getReportExportCounts(
    deps as unknown as Parameters<typeof getReportExportCounts>[0],
    projectId,
    pvId,
    {
      snapshot,
      dataset,
      validationWorkbench: valRes?.ok ? valRes.value : undefined,
      decisionsMarkdown: reportExports.decisions_log,
      codingExports,
    }
  );

  const scrDeps = deps as unknown as ScreeningUseCaseDeps;
  const s1Res = getStage1ReviewWorkbench(scrDeps, projectId, { stage: 'STAGE_1', limit: opts.variant === 'full' ? 2000 : 200, protocolVersionId: pvId });
  const s2Res = getStage1ReviewWorkbench(scrDeps, projectId, { stage: 'STAGE_2', limit: 2000, protocolVersionId: pvId });
  const s3Res = getStage1ReviewWorkbench(scrDeps, projectId, { stage: 'STAGE_3', limit: 2000, protocolVersionId: pvId });

  const listMeta = (deps.identification.listRecordMetadata ?? deps.identification.listRecords).bind(deps.identification);
  const allRecords = listMeta(projectId);
  const allRecordsById = new Map(allRecords.map((r) => [r.id, r]));
  const recordItems = allRecords.map((r) => ({
    id: r.id, projectId: r.projectId, canonicalIntoId: r.canonicalIntoId,
    primaryStudyRecordId: r.primaryStudyRecordId, title: r.title, authors: r.authors,
    year: r.year, venue: r.venue, doi: r.doi, createdAt: r.createdAt,
  }));

  const protocolDtos = allProtocols.map(enrichProtocolVersion);

  const codingItems = dataset.items.map((it) => {
    const rec = allRecordsById.get(it.recordId);
    return {
      record: {
        id: it.recordId,
        projectId,
        title: rec?.title ?? it.title,
        authors: rec?.authors ?? '',
        year: rec?.year ?? it.year,
        venue: rec?.venue ?? '',
        doi: rec?.doi ?? null,
        canonicalIntoId: rec?.canonicalIntoId ?? null,
        primaryStudyRecordId: rec?.primaryStudyRecordId ?? null,
        createdAt: rec?.createdAt ?? '',
      },
      hasFullText: false,
      fullTextSnippet: '',
      codingRecord: it.codingRecord,
      coderType: it.coderType,
      companionRecordIds: it.companionRecordIds,
      pages: [],
    };
  });
  const codingStats = computeCodingWorkbenchStats(
    dataset.items.map((it) => ({ record: { id: it.recordId }, codingRecord: it.codingRecord }))
  );
  const filterCounts = countCodingQueueFilters(
    dataset.items.map((it) => ({ record: { id: it.recordId }, codingRecord: it.codingRecord })),
    []
  );

  const runs = deps.screening.listRuns(projectId).map((r) => ({
    id: r.id, stage: r.stage, runKind: r.runKind ?? null, modelId: r.modelId,
    thinkingLevel: r.thinkingLevel, status: r.status, protocolVersionId: r.protocolVersionId ?? null,
    totalJobs: r.totalJobs, completedJobs: r.completedJobs, failedJobs: r.failedJobs, createdAt: r.createdAt,
  }));

  const rawDb: WorkbenchArchiveDb = {
    schemaVersion: 'slr-workbench-archive/2.0',
    meta: {
      projectName: project.name,
      protocolSemver: activeProtocol?.semver ?? '0.0.0',
      codebookVersion: anatomyData.activeCodebookVersion,
      variant: opts.variant,
      exportedAt: deps.clock.nowIso(),
      dataBlockSha256: '',
      withheldRecordCount: anatomyData.blindLock.withheldRecordCount,
      includeHumanNotes: opts.includeHumanNotes,
      recordCount: allRecords.length,
      studyCount: metrics.totalStudiesIncluded,
      appCommitHash: opts.appCommitHash,
      protocolVersions: allProtocols.map((p) => `v${p.semver}#${p.versionNumber}`),
      template: anatomyData.template.fileName,
      blindLock: anatomyData.blindLock,
    },
    project: { id: project.id, name: project.name, description: project.description, createdAt: project.createdAt, updatedAt: project.updatedAt },
    protocols: { versions: protocolDtos },
    prisma: {
      metrics, svg, activeProtocolVersionId: activeProtocol?.id ?? null,
      activeProtocolSemver: activeProtocol?.semver ?? null,
      availableProtocols: allProtocols.map((p) => ({
        id: p.id, semver: p.semver, status: p.status, versionNumber: p.versionNumber,
        createdAt: p.createdAt, frozenAt: p.frozenAt,
      })),
    },
    reportsSummary: summaryRes.value,
    exportCounts: countsRes.ok ? countsRes.value : null,
    journey: {
      flowAll, flowDatabases, flowOtherMethods,
      records: journeyRecords, sourceRows: journeySourceRows, sourceDbs: journeySourceDbs,
      detailsByRecordId: journeyDetails,
    },
    twinAnatomy: {
      templates: anatomyRes.ok && anatomyRes.value.template.fileName
        ? [{ fileName: anatomyRes.value.template.fileName, sha256: anatomyRes.value.template.sha256 }]
        : [],
      activeTemplate: anatomyRes.ok ? anatomyRes.value.template.fileName : '',
      data: anatomyRes.ok ? anatomyRes.value : null,
    },
    records: { items: recordItems, sourceDbs: journeySourceDbs, detailsByRecordId: {} },
    review: {
      stage1: s1Res.ok ? s1Res.value : null,
      stage2: s2Res.ok ? s2Res.value : null,
      stage3: s3Res.ok ? s3Res.value : null,
      sourceDetailsByRecordId: {},
    },
    validation: {
      workbench: null,
      modelVsHumanByRunId: {},
      codingAgreementCsv: { detail: codingExports.codingAgreementDetail, summary: codingExports.codingAgreementSummary },
      independentCoreCsv: { detail: codingExports.independentCoreDetail, summary: codingExports.independentCoreSummary },
      stage3AgreementCsv: '',
    },
    coding: {
      workbench: {
        projectId,
        activeProtocol: activeProtocol
          ? {
              id: activeProtocol.id,
              semver: activeProtocol.semver,
              versionNumber: activeProtocol.versionNumber,
              status: activeProtocol.status,
            }
          : null,
        activeProtocolId: dataset.activeProtocolId,
        stage4ProtocolId: dataset.stage4ProtocolId,
        codebook: dataset.codebook,
        maxQuoteWords: 40,
        amendments: [],
        stats: codingStats,
        filterCounts,
        items: codingItems,
        blindLock: { active: lockedIds.size > 0, lockedRecordCount: lockedIds.size },
      },
      exports: { long: codingExports.long, wide: codingExports.wide, supplement: codingExports.supplement, agreement: codingExports.agreement },
    },
    reportExports,
    runs,
    workflowConfig: (() => {
      const d = deps as unknown as { appSettings?: Parameters<typeof getProjectWorkflowConfig>[0]['appSettings'] };
      if (!d.appSettings) return null;
      const cfg = getProjectWorkflowConfig({ projects: deps.projects, appSettings: d.appSettings }, projectId);
      return cfg.ok ? cfg.value : null;
    })(),
    codebookMetrics: (() => {
      const d = deps as unknown as { hitlDecisions?: never; modelConsistencyRuns?: never };
      const cm = computeProjectCodebookMetrics(
        {
          projects: deps.projects,
          protocols: deps.protocols,
          coding: deps.coding,
          identification: deps.identification,
          hitlDecisions: d.hitlDecisions,
          modelConsistencyRuns: d.modelConsistencyRuns,
        },
        projectId,
        { protocolVersionId: pvId },
      );
      return cm.ok ? cm.value : null;
    })(),
  };

  return ok(sanitizeWorkbenchArchive(rawDb, opts.includeHumanNotes));
}
