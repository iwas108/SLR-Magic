import {
  autoMapCsvColumns,
  type CsvColumnMapping,
  detectCsvPreset,
  mapCsvRowToImportRow,
  parseRfc4180Csv,
} from '@/domain/identification/csv-parser';
import { processImportBatchRows } from '@/domain/identification/dedupe-engine';
import {
  parseBibtex,
  parseRis,
} from '@/domain/identification/ris-bibtex-parser';
import { renderPrismaSearchLogCsv } from '@/domain/identification/search-log-export';
import {
  derivePrismaColumn,
  type ImportBatch,
  type ImportFormat,
  type MappedImportRow,
  type SearchEntry,
} from '@/domain/identification/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { sha256Hex } from '@/domain/shared/sha256';
import { generateUlid } from '@/domain/shared/ulid';
import type { ClockPort } from '../ports';
import type {
  CreateSearchInput,
  IdentificationUseCaseDeps,
  ImportBatchInput,
  ImportFilePreview,
} from './identification-dto';

export type {
  CreateSearchInput,
  IdentificationUseCaseDeps,
  ImportBatchInput,
  ImportFilePreview,
  ManualRecordInput,
} from './identification-dto';

function nextId(clock: ClockPort): string {
  return generateUlid(clock.nowMs(), clock.randomBytes(10));
}

function detectFileFormat(
  fileName: string,
  fileContent: string,
  formatHint?: ImportFormat
): ImportFormat {
  if (formatHint) return formatHint;
  const lowerName = fileName.toLowerCase();
  const trimmed = fileContent.trimStart();
  if (lowerName.endsWith('.ris') || /^TY\s+-/m.test(trimmed)) return 'RIS';
  if (lowerName.endsWith('.bib') || /^@[a-zA-Z]+\s*\{/m.test(trimmed)) {
    return 'BIBTEX';
  }
  return detectCsvPreset(parseRfc4180Csv(fileContent).headers);
}

function parseContentIntoRows(
  fileContent: string,
  format: ImportFormat,
  customMapping?: Partial<CsvColumnMapping>
): readonly MappedImportRow[] {
  if (format === 'RIS') return parseRis(fileContent);
  if (format === 'BIBTEX') return parseBibtex(fileContent);
  const parsed = parseRfc4180Csv(fileContent);
  const autoMap = autoMapCsvColumns(parsed.headers, format);
  const finalMap: CsvColumnMapping = { ...autoMap, ...customMapping };
  return parsed.rows.map((r, i) =>
    mapCsvRowToImportRow(r, i + 1, finalMap, format)
  );
}

export function createSearchEntry(
  deps: IdentificationUseCaseDeps,
  projectId: string,
  input: CreateSearchInput
): Result<SearchEntry> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  if (!input.searchDate.trim()) {
    return err('VALIDATION_ERROR', 'Search date is required.');
  }
  const search: SearchEntry = {
    id: nextId(deps.clock),
    projectId,
    sourceDb: input.sourceDb,
    searchArm: input.searchArm,
    prismaColumn: derivePrismaColumn(input.searchArm, input.sourceDb),
    platformInterface: (input.platformInterface ?? '').trim(),
    searchDate: input.searchDate.trim(),
    searchString: (input.searchString ?? '').trim(),
    filters: (input.filters ?? '').trim(),
    hitsReported: input.hitsReported ?? null,
    notes: (input.notes ?? '').trim(),
    createdAt: deps.clock.nowIso(),
  };
  deps.identification.insertSearch(projectId, search);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps.clock),
    eventType: 'SEARCH_ENTRY_CREATED',
    entityType: 'search',
    entityId: search.id,
    payloadJson: JSON.stringify({
      sourceDb: search.sourceDb,
      searchArm: search.searchArm,
      prismaColumn: search.prismaColumn,
    }),
    createdAt: deps.clock.nowIso(),
  });
  return ok(search);
}

export function previewImportFile(
  deps: IdentificationUseCaseDeps,
  projectId: string,
  input: {
    readonly fileName: string;
    readonly fileContent: string;
    readonly formatHint?: ImportFormat;
  }
): Result<ImportFilePreview> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const detectedFormat = detectFileFormat(
    input.fileName,
    input.fileContent,
    input.formatHint
  );
  const fileSha256 = sha256Hex(input.fileContent);
  const duplicateBatches = deps.identification.findBatchesBySha256(
    projectId,
    fileSha256
  );

  if (detectedFormat === 'RIS' || detectedFormat === 'BIBTEX') {
    const rows = parseContentIntoRows(input.fileContent, detectedFormat);
    return ok({
      detectedFormat,
      fileSha256,
      totalRows: rows.length,
      headers: ['title', 'authors', 'year', 'doi', 'venue', 'documentType'],
      suggestedMapping: autoMapCsvColumns([]),
      sampleRows: rows.slice(0, 5).map((r) => ({
        title: r.title,
        authors: r.authors,
        year: r.year,
        doi: r.doi,
        venue: r.venue,
        documentType: r.documentType,
      })),
      duplicateBatches,
    });
  }

  const parsed = parseRfc4180Csv(input.fileContent);
  return ok({
    detectedFormat,
    fileSha256,
    totalRows: parsed.rows.length,
    headers: parsed.headers,
    suggestedMapping: autoMapCsvColumns(parsed.headers, detectedFormat),
    sampleRows: parsed.rows.slice(0, 5),
    duplicateBatches,
  });
}

export function importBatchToProject(
  deps: IdentificationUseCaseDeps,
  projectId: string,
  input: ImportBatchInput
): Result<{
  readonly batch: ImportBatch;
  readonly duplicateSha256Warning: boolean;
}> {
  const search = deps.identification.findSearchById(projectId, input.searchId);
  if (!search) {
    return err('NOT_FOUND', `Search entry not found (id: ${input.searchId}).`);
  }
  const format = detectFileFormat(
    input.fileName,
    input.fileContent,
    input.format
  );
  const fileSha256 = sha256Hex(input.fileContent);
  const existingShaBatches = deps.identification.findBatchesBySha256(
    projectId,
    fileSha256
  );
  const rows = parseContentIntoRows(
    input.fileContent,
    format,
    input.columnMapping
  );
  const removedRows = input.removedAutomationContent
    ? parseContentIntoRows(input.removedAutomationContent, format)
    : [];

  const batchId = nextId(deps.clock);
  const nowIso = deps.clock.nowIso();
  const existingActiveRecords = deps.identification.listRecords(projectId);
  const processed = processImportBatchRows({
    projectId,
    searchId: search.id,
    batchId,
    format,
    fileName: input.fileName.trim() || 'import.csv',
    fileSha256,
    rows,
    removedAutomationRows: removedRows,
    automationRemovedCount: input.automationRemovedCount ?? 0, // invariant-ok: optional import removal count defaults to 0
    automationRemovedReason: input.automationRemovedReason ?? '',
    otherRemovedCount: input.otherRemovedCount ?? 0, // invariant-ok: optional import removal count defaults to 0
    otherRemovedReason: input.otherRemovedReason ?? '',
    notes: input.notes ?? '',
    existingActiveRecords,
    nowIso,
    nextId: () => nextId(deps.clock),
  });

  deps.identification.saveBatchAtomic(projectId, {
    batch: processed.batch,
    sourceRows: processed.sourceRows,
    newRecords: processed.insertedRecords,
    updatedRecords: processed.updatedExistingRecords,
    recordSources: processed.recordSources,
  });
  deps.appSettings?.deleteKey?.(`identification.dedupe_candidates.${projectId}`);

  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps.clock),
    eventType: 'IMPORT_BATCH_COMMITTED',
    entityType: 'import_batch',
    entityId: processed.batch.id,
    payloadJson: JSON.stringify({
      fileName: processed.batch.fileName,
      format: processed.batch.format,
      rowsInFile: processed.batch.rowsInFile,
      rowsInserted: processed.batch.rowsInserted,
    }),
    createdAt: nowIso,
  });

  return ok({
    batch: processed.batch,
    duplicateSha256Warning: existingShaBatches.length > 0,
  });
}

export function exportSearchLogCsv(
  deps: IdentificationUseCaseDeps,
  projectId: string
): Result<{ readonly filename: string; readonly content: string }> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const searches = deps.identification.listSearches(projectId);
  const batches = deps.identification.listBatches(projectId);
  return ok({
    filename: 'prisma-s-search-log.csv',
    content: renderPrismaSearchLogCsv(searches, batches),
  });
}
