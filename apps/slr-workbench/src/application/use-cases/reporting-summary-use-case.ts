import type { ReportingExportSnapshot } from '@/application/ports/reporting-ports';
import type { ComputePrismaFlowInput } from '@/domain/reporting/prisma-flow';
import type { IdentificationRepositoryPort } from '@/application/ports';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import {
  buildReportsValidationSummary,
  type D23CompanionLinkSummary,
  type ReportsValidationSummary,
} from '@/domain/reporting/validation-summary';
import { err, ok, type Result } from '@/domain/shared/result';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import {
  resolveStage4BlindLockState,
  type BlindLockDeps,
} from './independent-core-blindness';
import {
  buildReportingCacheKey,
  getCachedReportsSummary,
  getOrComputeValidationWorkbench,
  getOrCreateSharedSnapshot,
  setCachedReportsSummary,
} from './reporting-read-cache';
import type { ReportingUseCaseDeps } from './reporting-use-cases';
import type { ValidationUseCaseDeps } from './validation-dto';
import type { getValidationWorkbench } from './validation-use-cases';

export interface ReportsSummaryDto {
  readonly validationSummary: ReportsValidationSummary;
  readonly blindLock: {
    readonly active: boolean;
    readonly preDrawLockActive: boolean;
    readonly activeSampleLocked: boolean;
    readonly withheldRecordCount: number;
  };
  readonly stageSources?: {
    readonly stage1?: string;
    readonly stage2?: string;
    readonly stage3?: string;
    readonly stage4?: string;
  };
}

function collectD23CompanionLinks(
  identification: IdentificationRepositoryPort | undefined,
  projectId: string,
  includedIds: ReadonlySet<string>
): D23CompanionLinkSummary[] {
  if (!identification) return [];
  const targetRecords =
    includedIds.size > 0 && identification.listRecordsByIds
      ? identification.listRecordsByIds(projectId, Array.from(includedIds))
      : (identification.listRecordMetadata ?? identification.listRecords).call(identification, projectId);
  const byId = new Map(targetRecords.map((r) => [r.id, r]));
  const missingPrimaryIds = new Set<string>();
  for (const r of targetRecords) {
    if (r.canonicalIntoId === null && r.primaryStudyRecordId && !byId.has(r.primaryStudyRecordId)) {
      missingPrimaryIds.add(r.primaryStudyRecordId);
    }
  }
  if (missingPrimaryIds.size > 0 && identification.listRecordsByIds) {
    for (const p of identification.listRecordsByIds(projectId, Array.from(missingPrimaryIds))) {
      byId.set(p.id, p);
    }
  }
  const links: D23CompanionLinkSummary[] = [];

  for (const r of targetRecords) {
    if (r.canonicalIntoId !== null || !r.primaryStudyRecordId) continue;
    if (includedIds.size > 0 && !includedIds.has(r.id)) continue;
    const primary = byId.get(r.primaryStudyRecordId);
    links.push({
      companionRecordId: r.id,
      companionShortId: r.id.slice(-8),
      companionTitle: r.title,
      primaryStudyRecordId: r.primaryStudyRecordId,
      primaryShortId: r.primaryStudyRecordId.slice(-8),
      primaryTitle: primary?.title ?? r.primaryStudyRecordId,
    });
  }
  return links.sort((a, b) => a.companionShortId.localeCompare(b.companionShortId));
}

export function getReportsSummary(
  deps: ReportingUseCaseDeps & { readonly identification?: IdentificationRepositoryPort },
  projectId: string,
  protocolVersionId?: string,
  preloaded?: {
    readonly snapshot?: ReportingExportSnapshot;
    readonly flowData?: ComputePrismaFlowInput;
    readonly validationWorkbench?: Extract<ReturnType<typeof getValidationWorkbench>, { ok: true }>['value'];
  }
): Result<ReportsSummaryDto> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }

  const allProtocols = deps.protocols.listByProject(projectId);
  const activeProtocol = selectActiveProtocolVersion(allProtocols, protocolVersionId);
  const cacheKey = !preloaded ? buildReportingCacheKey(deps, projectId, activeProtocol?.id) : null;
  const cached = getCachedReportsSummary(cacheKey);
  if (cached) return ok(cached);

  const lockState = resolveStage4BlindLockState(deps as BlindLockDeps, projectId);
  const sharedSnapshot = preloaded?.snapshot ?? getOrCreateSharedSnapshot(deps, projectId, activeProtocol?.id);
  const flowData =
    preloaded?.flowData ??
    deps.reporting.getPrismaFlowData(
      projectId,
      activeProtocol?.id,
      lockState.lockedRecordIds,
      sharedSnapshot
    );
  const d23CompanionLinks = collectD23CompanionLinks(
    deps.identification,
    projectId,
    flowData.finalIncludedRecordIds
  );

  const valDeps = deps as unknown as ValidationUseCaseDeps;
  const valRes = preloaded?.validationWorkbench
    ? ok(preloaded.validationWorkbench)
    : valDeps.validation && valDeps.identification && valDeps.screening
      ? getOrComputeValidationWorkbench({ ...valDeps, reporting: deps.reporting }, projectId)
      : null;

  const validationSummary =
    valRes && valRes.ok
      ? buildReportsValidationSummary({
          samples: valRes.value.samples,
          benchmarkRecall: valRes.value.benchmarkRecall,
          aiVsHumanStage1: valRes.value.aiVsHumanStage1,
          aiVsHumanStage2: valRes.value.aiVsHumanStage2,
          repeatRunStage1: valRes.value.repeatRunStage1,
          repeatRunSeed: valRes.value.repeatRunSeed ?? null,
          v1ComparisonStage2: valRes.value.stage2PilotV1Comparison?.comparison ?? valRes.value.v1ComparisonStage2,
          stage2Repilot: valRes.value.stage2Repilot,
          stage1ExclusionAuditReport: valRes.value.stage1ExclusionAuditReport ?? null,
          codingCheckReport: valRes.value.codingCheckReport,
          independentCoreCheck: valRes.value.independentCoreCheck,
          d23CompanionLinks,
        })
      : buildReportsValidationSummary({
          samples: [],
          d23CompanionLinks,
        });

  let stageSources: ReportsSummaryDto['stageSources'];
  if (activeProtocol?.id) {
    const resolveLabel = (stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4') => {
      const resolved = resolveStageSourceVersion(deps.protocols, projectId, activeProtocol.id, stage);
      return resolved.sourceSemver || resolved.sourceVersionId;
    };
    stageSources = {
      stage1: resolveLabel('STAGE_1'),
      stage2: resolveLabel('STAGE_2'),
      stage3: resolveLabel('STAGE_3'),
      stage4: resolveLabel('STAGE_4'),
    };
  }

  const dto: ReportsSummaryDto = {
    validationSummary,
    blindLock: {
      active: lockState.lockedRecordIds.size > 0,
      preDrawLockActive: lockState.preDrawLockActive,
      activeSampleLocked: lockState.activeSampleLocked,
      withheldRecordCount: lockState.lockedRecordIds.size,
    },
    stageSources,
  };
  setCachedReportsSummary(cacheKey, dto);
  return ok(dto);
}
