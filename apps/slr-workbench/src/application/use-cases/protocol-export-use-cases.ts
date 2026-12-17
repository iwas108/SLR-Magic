import { err, ok, type Result } from '@/domain/shared/result';
import type { AppSettingsRepositoryPort, ProjectRepositoryPort, ProtocolRepositoryPort } from '../ports';
import {
  renderCodebookSupplementCsv,
  renderCodebookSupplementMarkdown,
  renderPrismaPRegistrationMarkdown,
  renderProtocolExportMarkdown,
} from '@/domain/protocol/protocol-export';
import { getProjectWorkflowConfig } from './project-workflow-use-cases';
import { enrichProtocolVersion } from './protocol-dto';

export type ProtocolExportFormat = 'json' | 'markdown' | 'codebook_csv' | 'codebook_md' | 'prisma_p';

export interface ProtocolExportResult {
  readonly filename: string;
  readonly contentType: string;
  readonly content: string;
}

export function exportProtocolPackage(
  deps: {
    readonly protocols: ProtocolRepositoryPort;
    readonly projects?: ProjectRepositoryPort;
    readonly appSettings?: AppSettingsRepositoryPort;
  },
  projectId: string,
  protocolVersionId: string,
  format: ProtocolExportFormat
): Result<ProtocolExportResult> {
  const version = deps.protocols.findById(projectId, protocolVersionId);
  if (!version) return err('NOT_FOUND', `Protocol version not found (id: ${protocolVersionId}).`);
  if (format === 'json') {
    return ok({
      filename: `protocol-v${version.semver}-${version.status.toLowerCase()}.json`,
      contentType: 'application/json; charset=utf-8',
      content: JSON.stringify(enrichProtocolVersion(version), null, 2),
    });
  }
  if (format === 'markdown') {
    return ok({
      filename: `protocol-v${version.semver}-${version.status.toLowerCase()}.md`,
      contentType: 'text/markdown; charset=utf-8',
      content: renderProtocolExportMarkdown(version),
    });
  }
  if (format === 'prisma_p') {
    const project = deps.projects?.findById(projectId);
    const wfRes = deps.projects && deps.appSettings ? getProjectWorkflowConfig({ projects: deps.projects, appSettings: deps.appSettings }, projectId) : null;
    const wf = wfRes && wfRes.ok ? wfRes.value : null;
    return ok({
      filename: `prisma-p-protocol-v${version.semver}.md`,
      contentType: 'text/markdown; charset=utf-8',
      content: renderPrismaPRegistrationMarkdown(version, {
        projectName: project?.name,
        reviewType: wf?.reviewType,
        domainContext: wf?.domainContext ?? project?.domainContext,
        researchQuestions: wf?.researchQuestions,
      }),
    });
  }
  if (format === 'codebook_csv') {
    return ok({
      filename: `codebook-supplement-v${version.semver}.csv`,
      contentType: 'text/csv; charset=utf-8',
      content: renderCodebookSupplementCsv(version.codebook),
    });
  }
  return ok({
    filename: `codebook-supplement-v${version.semver}.md`,
    contentType: 'text/markdown; charset=utf-8',
    content: renderCodebookSupplementMarkdown(version.codebook),
  });
}
