import fs from 'node:fs';
import path from 'node:path';
import {
  generateFulltextExclusionsCsv,
  generateIncludedStudiesCsv,
  generatePrismaCountsCsv,
  generatePrismaCountsJson,
  generateRetrievalLogCsv,
} from '@/domain/reporting/additional-exports';
import { compileDecisionsLogMarkdown } from '@/domain/reporting/decisions-log';
import { serializeProtocolFilesJson } from '@/domain/reporting/protocol-files-export';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { err, ok, type Result } from '@/domain/shared/result';
import type { ReportingExportSnapshot } from '@/application/ports/reporting-ports';
import { resolveStage4BlindLockState, type BlindLockDeps } from './independent-core-blindness';
import type { ReportingUseCaseDeps } from './reporting-use-cases';

function projectSlug(name: string, id: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  return s || id;
}

export function resolveDocsDirForExport(): string {
  const cwd = process.cwd();
  const direct = path.resolve(cwd, 'docs');
  return fs.existsSync(direct) ? direct : path.resolve(cwd, '..', 'docs');
}

export function exportIncludedStudies(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string,
  snapshot?: ReportingExportSnapshot
): Result<{ readonly csv: string; readonly fileName: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const activeProtocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), protocolVersionId);
  const lockedIds = resolveStage4BlindLockState(deps as BlindLockDeps, projectId).lockedRecordIds;
  const rows = deps.reporting.getIncludedStudiesData?.(projectId, activeProtocol?.id, lockedIds, snapshot) ?? [];
  return ok({
    csv: generateIncludedStudiesCsv(rows),
    fileName: `${projectSlug(project.name, project.id)}-included_studies.csv`,
  });
}

export function exportFulltextExclusions(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string,
  snapshot?: ReportingExportSnapshot
): Result<{ readonly csv: string; readonly fileName: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const activeProtocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), protocolVersionId);
  const rows = deps.reporting.getFulltextExclusionsData?.(projectId, activeProtocol?.id, snapshot) ?? [];
  return ok({
    csv: generateFulltextExclusionsCsv(rows),
    fileName: `${projectSlug(project.name, project.id)}-fulltext_exclusions.csv`,
  });
}

export function exportRetrievalLog(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string,
  snapshot?: ReportingExportSnapshot
): Result<{ readonly csv: string; readonly fileName: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const activeProtocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), protocolVersionId);
  const rows = deps.reporting.getRetrievalLogData?.(projectId, activeProtocol?.id, snapshot) ?? [];
  return ok({
    csv: generateRetrievalLogCsv(rows),
    fileName: `${projectSlug(project.name, project.id)}-retrieval_log.csv`,
  });
}

export function exportPrismaCountsCsv(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string
): Result<{ readonly csv: string; readonly fileName: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const activeProtocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), protocolVersionId);
  const lockedIds = resolveStage4BlindLockState(deps as BlindLockDeps, projectId).lockedRecordIds;
  const flowInput = deps.reporting.getPrismaFlowData(projectId, activeProtocol?.id, lockedIds);
  const metrics = computePrisma2020Flow({ ...flowInput, projectName: project.name });
  return ok({
    csv: generatePrismaCountsCsv(metrics),
    fileName: `${projectSlug(project.name, project.id)}-prisma_counts.csv`,
  });
}

export function exportPrismaCountsJson(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string
): Result<{ readonly json: string; readonly fileName: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const activeProtocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), protocolVersionId);
  const lockedIds = resolveStage4BlindLockState(deps as BlindLockDeps, projectId).lockedRecordIds;
  const flowInput = deps.reporting.getPrismaFlowData(projectId, activeProtocol?.id, lockedIds);
  const metrics = computePrisma2020Flow({ ...flowInput, projectName: project.name });
  return ok({
    json: generatePrismaCountsJson(metrics),
    fileName: `${projectSlug(project.name, project.id)}-prisma_counts.json`,
  });
}

function readDocsFile(docsDir: string, relPath: string): string {
  const full = path.join(docsDir, relPath);
  return fs.existsSync(full) ? fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n') : '';
}

function compileAsRecordedDecisionsLog(docsDir: string): string {
  return compileDecisionsLogMarkdown({
    readmeMd: readDocsFile(docsDir, path.join('prompts_v2', 'README.md')),
    d11d12Md: readDocsFile(docsDir, 'DECISIONS_D11_D12.md'),
    codebookV2DecisionsMd: readDocsFile(docsDir, 'CODEBOOK_V2_DECISIONS.md'),
  });
}

export function exportDecisionsLog(
  deps: ReportingUseCaseDeps,
  projectId: string
): Result<{ readonly markdown: string; readonly fileName: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const docsDir = resolveDocsDirForExport();
  const published = readDocsFile(docsDir, 'DECISIONS_LOG_PUBLISHED.md').trim();
  const markdown = published ? `${published}\n` : compileAsRecordedDecisionsLog(docsDir);
  return ok({ markdown, fileName: 'decisions_log.md' });
}

export function exportDecisionsLogAsRecorded(
  deps: ReportingUseCaseDeps,
  projectId: string
): Result<{ readonly markdown: string; readonly fileName: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const markdown = compileAsRecordedDecisionsLog(resolveDocsDirForExport());
  return ok({ markdown, fileName: 'decisions_log_as_recorded.md' });
}

export function exportProtocolFiles(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string
): Result<{ readonly json: string; readonly fileName: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const activeProtocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), protocolVersionId);
  if (!activeProtocol) return err('NOT_FOUND', 'No protocol version found for project.');
  return ok({
    json: serializeProtocolFilesJson(activeProtocol),
    fileName: `${projectSlug(project.name, project.id)}-protocol_files_v${activeProtocol.semver}.json`,
  });
}
