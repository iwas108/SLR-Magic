import crypto from 'node:crypto';
import {
  SCHEMA_VERSION_V2,
  SlrViewerSnapshotV2Schema,
  type HumanDecision,
  type SlrViewerSnapshotV2,
} from '@slr-magic/contracts';
import { exportAuthoritativeCohort } from '@/application/use-cases/hitl-shared';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import type { WorkbenchArchiveVariant } from '@/domain/reporting/workbench-archive-types';
import { err, ok, type Result } from '@/domain/shared/result';
import type { ArchiveV2Deps } from './archive-v2-use-cases';
import {
  buildConservedPrismaCounts,
  mergeStageQualityIfEmpty,
  resolveWorkflowRqs,
  toContractAmendment,
  toPortableRecord,
  toProtocolDefinition,
} from './archive-v2-mappers';
import { buildWorkbenchArchiveDb, type WorkbenchArchiveBuilderDeps } from './workbench-archive-builder';

export function exportSlrViewerSnapshotV2(
  deps: ArchiveV2Deps,
  input: {
    readonly projectId: string;
    readonly protocolVersionId: string;
    readonly stage: number;
    readonly prismaCounts?: Record<string, number>;
    readonly variant?: WorkbenchArchiveVariant;
    readonly includeHumanNotes?: boolean;
  },
): Result<SlrViewerSnapshotV2> {
  const project = deps.projects.findById(input.projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (${input.projectId}).`);
  }
  const protocol = deps.protocols.findById(input.projectId, input.protocolVersionId);
  if (!protocol) {
    return err('NOT_FOUND', `Protocol version not found (${input.protocolVersionId}).`);
  }

  const rawRecords = deps.identification.listRecords(input.projectId);
  const paperIds = rawRecords.map((r) => r.id);
  const cohortRes = exportAuthoritativeCohort(deps, {
    projectId: input.projectId,
    protocolVersionId: input.protocolVersionId,
    stage: input.stage,
    cohortPaperIds: paperIds,
  });
  if (!cohortRes.ok) return cohortRes;

  const loadStage = (stage: number): readonly HumanDecision[] => {
    const res = exportAuthoritativeCohort(deps, {
      projectId: input.projectId,
      protocolVersionId: input.protocolVersionId,
      stage,
      cohortPaperIds: paperIds,
    });
    return res.ok ? res.value.decisions : [];
  };
  const stage1Decisions = input.stage >= 2 ? loadStage(1) : [];
  const stage3Map = new Map((input.stage === 4 ? loadStage(3) : []).map((d) => [d.paperId, d]));
  const decisionByPaper = new Map(cohortRes.value.decisions.map((d) => [d.paperId, d]));

  const workflowRqs = resolveWorkflowRqs(deps, input.projectId);
  const amendments = deps.coding ? deps.coding.listAmendments(input.projectId).map(toContractAmendment) : [];
  const consistencyRuns = deps.consistencyRuns
    ? deps.consistencyRuns.listByProtocolStage(input.projectId, input.protocolVersionId, input.stage)
    : [];

  let realPrismaCounts: Record<string, number> | undefined;
  const fullDeps = deps as unknown as Partial<WorkbenchArchiveBuilderDeps>;
  if (!input.prismaCounts && fullDeps.reporting) {
    const flow = computePrisma2020Flow({
      ...fullDeps.reporting.getPrismaFlowData(input.projectId, input.protocolVersionId),
      projectName: project.name,
    });
    const dbIdent = typeof flow.databaseTotalIdentified === 'number' ? flow.databaseTotalIdentified : 0;
    const otherIdent = typeof flow.otherMethodsRecordsIdentified === 'number' ? flow.otherMethodsRecordsIdentified : 0;
    const autoRem = typeof flow.databaseAutomationRemoved === 'number' ? flow.databaseAutomationRemoved : 0;
    const otherRem = typeof flow.databaseOtherRemoved === 'number' ? flow.databaseOtherRemoved : 0;
    if (dbIdent + otherIdent > 0 && (flow.stage1Screened > 0 || flow.totalStudiesIncluded > 0)) {
      realPrismaCounts = {
        identifiedDatabases: dbIdent,
        identifiedRegisters: 0,
        identifiedOtherMethods: otherIdent,
        duplicatesRemoved: flow.databaseDuplicatesRemoved,
        automationIneligible: autoRem,
        otherRemovedBeforeScreening: otherRem,
        recordsScreened: flow.stage1Screened,
        recordsExcludedTitleAbstract: flow.stage1Excluded,
        reportsSoughtForRetrieval: flow.fulltextReportsSought,
        reportsNotRetrieved: flow.fulltextReportsNotRetrieved,
        reportsAssessedForEligibility: flow.fulltextReportsAssessed,
        studiesIncludedInReview: flow.totalStudiesIncluded,
        snowballingAdded: typeof flow.otherMethodsStudiesIncluded === 'number' ? flow.otherMethodsStudiesIncluded : 0,
      };
      for (const r of [...flow.stage2ExclusionReasons, ...(flow.otherMethodsExclusionReasons ?? [])]) {
        const key = `reportsExcluded:${r.label || r.code}`;
        const prev = realPrismaCounts[key];
        realPrismaCounts[key] = (typeof prev === 'number' ? prev : 0) + r.count;
      }
    }
  }

  let workbench: SlrViewerSnapshotV2['workbench'] | undefined;
  let dataBlockSha256: string | undefined;
  if (fullDeps.reporting && fullDeps.coding && fullDeps.screening) {
    const wbRes = buildWorkbenchArchiveDb(fullDeps as WorkbenchArchiveBuilderDeps, input.projectId, {
      variant: input.variant === 'light' ? 'light' : 'full',
      includeHumanNotes: input.includeHumanNotes !== false,
      protocolVersionId: input.protocolVersionId,
      appCommitHash: 'slr-viewer-v2',
    });
    if (wbRes.ok) {
      const enriched = {
        ...wbRes.value,
        coding: {
          ...wbRes.value.coding,
          workbench: wbRes.value.coding.workbench
            ? { ...wbRes.value.coding.workbench, amendments }
            : null,
        },
        hitlSummary: {
          provenanceSummary: cohortRes.value.provenanceSummary,
          consistencyRuns,
        },
      };
      dataBlockSha256 = crypto.createHash('sha256').update(JSON.stringify(enriched), 'utf8').digest('hex');
      workbench = {
        ...enriched,
        meta: { ...enriched.meta, dataBlockSha256 },
      } as unknown as SlrViewerSnapshotV2['workbench'];
    }
  }

  const snapshot = SlrViewerSnapshotV2Schema.parse({
    schemaVersion: SCHEMA_VERSION_V2,
    format: 'slr-viewer',
    projectId: project.id,
    projectTitle: project.name,
    domainContext: project.domainContext ?? 'general',
    protocol: toProtocolDefinition(protocol, project.domainContext ?? 'general', workflowRqs),
    amendments,
    provenanceSummary: cohortRes.value.provenanceSummary,
    prismaCounts:
      input.prismaCounts ??
      realPrismaCounts ??
      buildConservedPrismaCounts({
        rawRecords,
        stage: input.stage,
        stage1Decisions,
        activeStageDecisions: cohortRes.value.decisions,
      }),
    records: rawRecords.map((r) =>
      toPortableRecord(r, mergeStageQualityIfEmpty(decisionByPaper.get(r.id), stage3Map.get(r.id))),
    ),
    consistencyRuns,
    ...(workbench ? { workbench } : {}),
    ...(dataBlockSha256 ? { dataBlockSha256 } : {}),
    exportedAt: deps.clock.nowIso(),
  });

  return ok(snapshot);
}
