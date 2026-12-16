import { err, ok, type Result } from '@/domain/shared/result';
import type { ProtocolRepositoryPort } from '../ports';
import {
  renderCodebookSupplementCsv,
  renderCodebookSupplementMarkdown,
  renderProtocolExportMarkdown,
} from '@/domain/protocol/protocol-export';
import { enrichProtocolVersion } from './protocol-dto';

export type ProtocolExportFormat = 'json' | 'markdown' | 'codebook_csv' | 'codebook_md';

export interface ProtocolExportResult {
  readonly filename: string;
  readonly contentType: string;
  readonly content: string;
}

export function exportProtocolPackage(
  deps: { readonly protocols: ProtocolRepositoryPort },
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
