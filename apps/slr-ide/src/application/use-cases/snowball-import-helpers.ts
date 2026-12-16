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
