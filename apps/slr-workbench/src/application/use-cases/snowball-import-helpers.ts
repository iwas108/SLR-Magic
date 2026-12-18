import { err, ok, type Result } from '@/domain/shared/result';
import {
  generateSnowballLinksCsv,
  generateSnowballPrismaMetricsCsv,
} from '@/domain/snowballing/exports';
import type { ProjectRepositoryPort, SnowballRepositoryPort } from '../ports';
import {
  autoMapCsvColumns,
  detectCsvPreset,
  mapCsvRowToImportRow,
  parseRfc4180Csv,
} from '@/domain/identification/csv-parser';
import {
  parseBibtex,
  parseRis,
} from '@/domain/identification/ris-bibtex-parser';
import type { ImportFormat, MappedImportRow } from '@/domain/identification/types';

export function detectFileFormat(
  fileName: string,
  fileContent: string,
  hint?: ImportFormat
): ImportFormat {
  if (hint) return hint;
  const lowerName = fileName.toLowerCase();
  const trimmed = fileContent.trimStart();
  if (lowerName.endsWith('.ris') || /^TY\s+-/m.test(trimmed)) return 'RIS';
  if (lowerName.endsWith('.bib') || /^@[a-zA-Z]+\s*\{/m.test(trimmed)) {
    return 'BIBTEX';
  }
  return detectCsvPreset(parseRfc4180Csv(fileContent).headers);
}

export function parseContentIntoRows(
  fileContent: string,
  format: ImportFormat
): readonly MappedImportRow[] {
  if (format === 'RIS') return parseRis(fileContent);
  if (format === 'BIBTEX') return parseBibtex(fileContent);
  const parsed = parseRfc4180Csv(fileContent);
  const autoMap = autoMapCsvColumns(parsed.headers, format);
  return parsed.rows.map((r, i) =>
    mapCsvRowToImportRow(r, i + 1, autoMap, format)
  );
}

export async function exportSnowballCsv(
  deps: { readonly projects: ProjectRepositoryPort; readonly snowball: SnowballRepositoryPort },
  projectId: string,
  type: 'links' | 'prisma'
): Promise<Result<{ readonly fileName: string; readonly csv: string }>> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  if (type === 'prisma') {
    const metrics = await deps.snowball.getPrismaMetrics(projectId);
    return ok({ fileName: `snowball_prisma_${projectId.slice(0, 8)}.csv`, csv: generateSnowballPrismaMetricsCsv(metrics) });
  }
  const links = await deps.snowball.getLinks(projectId);
  return ok({ fileName: `snowball_links_${projectId.slice(0, 8)}.csv`, csv: generateSnowballLinksCsv(links) });
}
