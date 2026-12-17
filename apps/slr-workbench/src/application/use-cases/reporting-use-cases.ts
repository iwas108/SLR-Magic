import type {
  ClockPort,
  PrismaSvgToPdfRenderer,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
  ReportingRepositoryPort,
} from '@/application/ports';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { buildMethodsLogPrismaSummary } from '@/domain/reporting/prisma-not-retrieved';
import { renderPrisma2020Svg } from '@/domain/reporting/prisma-svg';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import {
  generateEvidenceQuotesCsv,
  generateMethodsLogJson,
  generateScreeningLongCsv,
} from '@/domain/reporting/replication-bundle';
import { VALIDATION_RESULTS_CSV_HEADER } from '@/domain/reporting/validation-results-export';
import {
  generateSearchAndImportLogCsv,
  generateDeduplicationLogCsv,
  generateRmnSynthesisCsv,
  generateValidationResultsCsv,
} from '@/domain/reporting/synthesis-exports';
import type { ReportingExportSnapshot } from '@/application/ports/reporting-ports';
import {
  buildReportingCacheKey,
  getCachedPrismaDiagram,
  getOrComputeValidationWorkbench,
  getOrCreateSharedSnapshot,
  setCachedPrismaDiagram,
  type PrismaDiagramResult,
} from './reporting-read-cache';
import type { ValidationUseCaseDeps, ValidationWorkbenchDto } from './validation-dto';
import {
  resolveStage4BlindLockState,
  type BlindLockDeps,
} from './independent-core-blindness';
import {
  buildReplicationBundleArchive,
  assertReplicationBundleSecurity,
  type ReplicationBundleArchiveOptions,
} from './replication-bundle-builder';
import { buildIndependentCoreMethodsLogAudit } from './independent-core-pool-use-case';
import type { Prisma2020FlowMetrics, ReplicationManifest } from '@/domain/reporting/types';
import { err, ok, type Result } from '@/domain/shared/result';

export interface ReportingUseCaseDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly reporting: ReportingRepositoryPort;
  readonly renderPrismaSvgToPdf?: PrismaSvgToPdfRenderer;
}

export async function getPrismaFlowPdf(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string
): Promise<Result<{ readonly pdfBytes: Uint8Array; readonly svg: string }>> {
  const diagramRes = getPrismaFlowDiagram(deps, projectId, protocolVersionId);
  if (!diagramRes.ok) {
    return diagramRes;
  }
  if (!deps.renderPrismaSvgToPdf) {
    return err('VALIDATION_ERROR', 'PRISMA PDF renderer is not configured.');
  }
  const pdfBytes = await deps.renderPrismaSvgToPdf(diagramRes.value.svg);
  return ok({ pdfBytes, svg: diagramRes.value.svg });
}

export function getPrismaFlowDiagram(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string
): Result<PrismaDiagramResult> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const allProtocols = deps.protocols.listByProject(projectId);
  const activeProtocol = selectActiveProtocolVersion(allProtocols, protocolVersionId);
  const activeProtocolVersionId = activeProtocol?.id;
  const cacheKey = buildReportingCacheKey(deps, projectId, activeProtocolVersionId);
  const cached = getCachedPrismaDiagram(cacheKey);
  if (cached) return ok(cached);

  const lockedRecordIds = resolveStage4BlindLockState(deps as BlindLockDeps, projectId).lockedRecordIds;
  const snapshot = getOrCreateSharedSnapshot(deps, projectId, activeProtocolVersionId);
  const flowInput = deps.reporting.getPrismaFlowData(projectId, activeProtocolVersionId, lockedRecordIds, snapshot);
  const metrics = computePrisma2020Flow({ ...flowInput, projectName: project.name });
  const svg = renderPrisma2020Svg(metrics);

  const dto = {
    metrics,
    svg,
    activeProtocolVersionId,
    activeProtocolSemver: activeProtocol ? `v${activeProtocol.semver}` : undefined,
    availableProtocols: allProtocols.map((p) => ({
      id: p.id,
      semver: p.semver,
      versionNumber: p.versionNumber,
      status: p.status,
      createdAt: p.createdAt,
      frozenAt: p.frozenAt,
    })),
  };
  setCachedPrismaDiagram(cacheKey, dto);
  return ok(dto);
}

function projectSlug(name: string, id: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return s || id;
}

export function exportScreeningLong(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string,
  snapshot?: ReportingExportSnapshot
): Result<{
  readonly csv: string;
  readonly fileName: string;
}> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const rows = deps.reporting.getScreeningLongData(projectId, protocolVersionId, snapshot);
  const csv = generateScreeningLongCsv(rows);
  const slug = projectSlug(project.name, project.id);
  const fileName = `${slug}-screening_long.csv`;

  return ok({ csv, fileName });
}

export function exportEvidenceQuotes(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string
): Result<{
  readonly csv: string;
  readonly fileName: string;
}> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const activeProtocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), protocolVersionId);
  const lockedRecordIds = resolveStage4BlindLockState(deps as BlindLockDeps, projectId).lockedRecordIds;
  const quotes = deps.reporting.getEvidenceQuotesData(projectId, lockedRecordIds, activeProtocol?.id ?? null);
  const csv = generateEvidenceQuotesCsv(quotes);
  const slug = projectSlug(project.name, project.id);
  const fileName = `${slug}-evidence_quotes.csv`;

  return ok({ csv, fileName });
}

export function exportMethodsLog(
  deps: ReportingUseCaseDeps,
  projectId: string,
  preloaded?: {
    readonly snapshot?: ReportingExportSnapshot;
    readonly metrics?: Prisma2020FlowMetrics;
  }
): Result<{
  readonly json: string;
  readonly fileName: string;
}> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const entries = deps.reporting.getMethodsLogData(projectId);
  const remediationAudit = deps.reporting.getTechnicalErrorRemediationAudit?.(projectId);
  const pdfOptimizations = deps.reporting.getPdfOptimizationMethodsLog?.(projectId);
  const lockState = resolveStage4BlindLockState(deps as BlindLockDeps, projectId);
  const coreAudit = buildIndependentCoreMethodsLogAudit(deps as BlindLockDeps, projectId, lockState);
  let resolvedMetrics = preloaded?.metrics;
  if (!resolvedMetrics) {
    const activeProtocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId));
    const snapshot = preloaded?.snapshot ?? getOrCreateSharedSnapshot(deps, projectId, activeProtocol?.id);
    const flowInput = deps.reporting.getPrismaFlowData(projectId, activeProtocol?.id, lockState.lockedRecordIds, snapshot);
    resolvedMetrics = computePrisma2020Flow({ ...flowInput, projectName: project.name });
  }
  const prismaFlow = buildMethodsLogPrismaSummary(resolvedMetrics);
  const json = generateMethodsLogJson(entries, remediationAudit, pdfOptimizations, coreAudit, prismaFlow);
  const slug = projectSlug(project.name, project.id);
  const fileName = `${slug}-methods_log.json`;

  return ok({ json, fileName });
}

export function exportSearchAndImportLog(
  deps: ReportingUseCaseDeps,
  projectId: string,
  snapshot?: ReportingExportSnapshot
): Result<{
  readonly csv: string;
  readonly fileName: string;
}> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const rows = deps.reporting.getSearchAndImportLogData(projectId, snapshot);
  const csv = generateSearchAndImportLogCsv(rows);
  const slug = projectSlug(project.name, project.id);
  const fileName = `${slug}-search_and_import_log.csv`;

  return ok({ csv, fileName });
}

export function exportDeduplicationLog(
  deps: ReportingUseCaseDeps,
  projectId: string
): Result<{
  readonly csv: string;
  readonly fileName: string;
}> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const rows = deps.reporting.getDeduplicationLogData(projectId);
  const csv = generateDeduplicationLogCsv(rows);
  const slug = projectSlug(project.name, project.id);
  const fileName = `${slug}-deduplication_log.csv`;

  return ok({ csv, fileName });
}

export function exportRmnSynthesis(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string,
  snapshot?: ReportingExportSnapshot
): Result<{
  readonly csv: string;
  readonly fileName: string;
}> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const activeProtocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), protocolVersionId);
  const lockedRecordIds = resolveStage4BlindLockState(deps as BlindLockDeps, projectId).lockedRecordIds;
  const rows = deps.reporting.getRmnSynthesisData(projectId, lockedRecordIds, activeProtocol?.id, snapshot);
  const csv = generateRmnSynthesisCsv(rows);
  const slug = projectSlug(project.name, project.id);
  const fileName = `${slug}-rmn_synthesis.csv`;

  return ok({ csv, fileName });
}

export function exportValidationResults(
  deps: ReportingUseCaseDeps,
  projectId: string,
  preloadedValidation?: ValidationWorkbenchDto
): Result<{
  readonly csv: string;
  readonly fileName: string;
}> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }

  let csv = `${VALIDATION_RESULTS_CSV_HEADER}\r\n`;
  if (preloadedValidation) {
    csv = generateValidationResultsCsv(preloadedValidation);
  } else {
    const valDeps = deps as unknown as ValidationUseCaseDeps;
    if (valDeps.validation && valDeps.identification && valDeps.screening) {
      const valResult = getOrComputeValidationWorkbench({ ...valDeps, reporting: deps.reporting }, projectId);
      if (valResult.ok) {
        csv = generateValidationResultsCsv(valResult.value);
      }
    }
  }

  const slug = projectSlug(project.name, project.id);
  const fileName = `${slug}-validation_results.csv`;

  return ok({ csv, fileName });
}

export async function getReplicationBundle(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string,
  options?: ReplicationBundleArchiveOptions
): Promise<
  Result<{
    readonly manifest: ReplicationManifest;
    readonly bundleFiles: Readonly<Record<string, string>>;
    readonly bundleFileEncodings: Readonly<Record<string, 'utf8' | 'base64'>>;
  }>
> {
  return buildReplicationBundleArchive(deps, projectId, protocolVersionId, options);
}

export { assertReplicationBundleSecurity };
