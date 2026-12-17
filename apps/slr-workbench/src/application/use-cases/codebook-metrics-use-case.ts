import type {
  CodebookField,
  ModelConsistencyRun,
  PortablePaperRecordV2,
  ProvenanceSummary,
} from '@slr-magic/contracts';
import {
  aggregateCodebookFieldMetrics,
  compileTemplate3dScene,
  renderTemplate2dFallbackSvg,
} from '@slr-magic/visual';
import type {
  CodingRepositoryPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
} from '@/application/ports';
import type { HitlDecisionRepositoryPort } from '@/application/ports/hitl-ports';
import type { ModelConsistencyRepositoryPort } from '@/application/ports/model-consistency-ports';
import { isLegacyRmnCodebook } from '@/domain/project/workflow-config';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { err, ok, type Result } from '@/domain/shared/result';
import {
  mergeHitlDecisions,
  toContractCodebookFields,
  toPortableRecords,
} from './codebook-metrics-portable';
import { exportAuthoritativeCohort } from './hitl-shared';

export { toContractCodebookFields };

export interface CodebookMetricsDeps {
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly coding: CodingRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly hitlDecisions?: HitlDecisionRepositoryPort;
  readonly modelConsistencyRuns?: ModelConsistencyRepositoryPort;
}

export interface ProjectCodebookMetricsResult {
  readonly codebookId: string | null;
  readonly projectTitle: string;
  readonly totalCodedStudies: number;
  readonly isLegacyRmn: boolean;
  readonly fields: ReadonlyArray<{
    readonly fieldKey: string;
    readonly section: string;
    readonly question: string;
    readonly fieldType: string;
    readonly totalCodedPapers: number;
    readonly totalTagInstances: number;
    readonly tags: ReadonlyArray<{
      readonly token: string;
      readonly uniquePaperCount: number;
      readonly uniquePaperPrevalencePct: number;
      readonly tagShareCount: number;
      readonly tagSharePct: number;
    }>;
  }>;
  readonly template2dSvg: string | null;
  readonly contractFields: readonly CodebookField[];
  readonly portableRecords: readonly PortablePaperRecordV2[];
  readonly prismaCounts: Record<string, number>;
  readonly consistencyRuns: readonly ModelConsistencyRun[];
  readonly provenanceSummary: ProvenanceSummary;
}

export function computeProjectCodebookMetrics(
  deps: CodebookMetricsDeps,
  projectId: string,
  opts?: { readonly protocolVersionId?: string; readonly prismaCounts?: Record<string, number> },
): Result<ProjectCodebookMetricsResult> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const activeProtocol = selectActiveProtocolVersion(
    deps.protocols.listByProject(projectId),
    opts?.protocolVersionId,
  );
  if (!activeProtocol) {
    return ok({
      codebookId: null,
      projectTitle: project.name,
      totalCodedStudies: 0,
      isLegacyRmn: false,
      fields: [],
      template2dSvg: null,
      contractFields: [],
      portableRecords: [],
      prismaCounts: opts?.prismaCounts ?? {},
      consistencyRuns: [],
      provenanceSummary: {
        totalIncluded: 0,
        humanVerifiedCount: 0,
        humanSupervisedUnanimousCount: 0,
        pendingCount: 0,
      },
    });
  }

  const codebook = activeProtocol.codebook;
  const codingRecords = deps.coding.listAllCurrent(projectId).filter((r) => r.status !== 'INVALID');
  const contractFields = toContractCodebookFields(codebook.fields);
  const rawRecords = deps.identification.listRecords(projectId);
  const recordById = new Map(rawRecords.map((r) => [r.id, r]));
  const stage4Cohort = deps.hitlDecisions
    ? exportAuthoritativeCohort(
        { projects: deps.projects, hitlDecisions: deps.hitlDecisions },
        { projectId, protocolVersionId: activeProtocol.id, stage: 4, cohortPaperIds: rawRecords.map((r) => r.id) },
      )
    : null;
  const portableRecords = mergeHitlDecisions(
    toPortableRecords(codingRecords, codebook, recordById),
    stage4Cohort?.ok ? stage4Cohort.value.decisions : [],
    recordById,
  );

  const fields = codebook.fields.map((f, idx) => {
    const summary = aggregateCodebookFieldMetrics(portableRecords, contractFields[idx]!);
    return {
      fieldKey: f.id,
      section: f.section,
      question: f.question,
      fieldType: f.type,
      totalCodedPapers: summary.populatedRecords,
      totalTagInstances: summary.totalTagMentions,
      tags: summary.metrics.map((m) => ({
        token: m.token,
        uniquePaperCount: m.uniquePaperCount,
        uniquePaperPrevalencePct: m.uniquePaperPrevalencePct,
        tagShareCount: m.tagShareCount,
        tagSharePct: m.tagSharePct,
      })),
    };
  });

  const firstField = contractFields[0];
  const template2dSvg = firstField
    ? renderTemplate2dFallbackSvg(
        compileTemplate3dScene(
          {
            templateId: `${codebook.codebook_id}_overview`,
            title: `${project.name} — Dynamic Codebook Overview`,
            primaryAxisFieldKey: firstField.key,
            layout: 'grid_pillars',
            palette: ['#2563eb', '#0891b2', '#16a34a', '#d97706', '#dc2626', '#7c3aed'],
          },
          portableRecords,
          contractFields,
        ),
      )
    : null;

  const consistencyRuns = deps.modelConsistencyRuns
    ? deps.modelConsistencyRuns.listByProtocolStage(projectId, activeProtocol.id)
    : [];

  return ok({
    codebookId: codebook.codebook_id,
    projectTitle: project.name,
    totalCodedStudies: portableRecords.length,
    isLegacyRmn: isLegacyRmnCodebook(codebook),
    fields,
    template2dSvg,
    contractFields,
    portableRecords,
    prismaCounts: opts?.prismaCounts ?? { studiesIncludedInReview: portableRecords.length },
    consistencyRuns,
    provenanceSummary: stage4Cohort?.ok
      ? stage4Cohort.value.provenanceSummary
      : {
          totalIncluded: portableRecords.length,
          humanVerifiedCount: portableRecords.filter((r) => r.provenanceBadge === 'HUMAN_VERIFIED').length,
          humanSupervisedUnanimousCount: 0,
          pendingCount: portableRecords.filter((r) => r.provenanceBadge === 'PENDING').length,
        },
  });
}
