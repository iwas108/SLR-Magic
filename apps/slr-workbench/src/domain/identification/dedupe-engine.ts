import {
  normalizeDoi,
  normalizeTitle,
  parseOptionalInt,
  parseYear,
} from './normalizer';
import {
  enrichCanonicalRecord,
  matchExactDuplicate,
} from './dedupe-record-ops';
import {
  assertBatchCounterInvariant,
  type CanonicalRecord,
  type DedupeMatchStrategy,
  type ImportBatch,
  type ImportFormat,
  type MappedImportRow,
  type RecordSource,
  type SourceRow,
} from './types';

export { enrichCanonicalRecord, matchExactDuplicate } from './dedupe-record-ops';

export interface ProcessImportBatchInput {
  readonly projectId: string;
  readonly searchId: string;
  readonly batchId: string;
  readonly format: ImportFormat;
  readonly fileName: string;
  readonly fileSha256: string;
  readonly rows: ReadonlyArray<MappedImportRow>;
  readonly removedAutomationRows?: ReadonlyArray<MappedImportRow>;
  readonly automationRemovedCount: number;
  readonly automationRemovedReason: string;
  readonly otherRemovedCount: number;
  readonly otherRemovedReason: string;
  readonly notes: string;
  readonly existingActiveRecords: ReadonlyArray<CanonicalRecord>;
  readonly nowIso: string;
  readonly nextId: () => string;
}

export interface ProcessImportBatchOutput {
  readonly batch: ImportBatch;
  readonly sourceRows: ReadonlyArray<SourceRow>;
  readonly recordSources: ReadonlyArray<RecordSource>;
  readonly insertedRecords: ReadonlyArray<CanonicalRecord>;
  readonly updatedExistingRecords: ReadonlyArray<CanonicalRecord>;
}

export function processImportBatchRows(
  input: ProcessImportBatchInput
): ProcessImportBatchOutput {
  const sourceRows: SourceRow[] = [];
  const recordSources: RecordSource[] = [];
  const inFileRecords: CanonicalRecord[] = [];
  const existingMap = new Map<string, CanonicalRecord>();
  const touchedExistingIds = new Set<string>();

  for (const r of input.existingActiveRecords) {
    if (r.canonicalIntoId === null) {
      existingMap.set(r.id, r);
    }
  }

  let rowsInvalid = 0;
  let rowsDupWithinFile = 0;
  let rowsDupExisting = 0;
  let rowsInserted = 0;

  for (const row of input.rows) {
    const sourceRowId = input.nextId();
    const rawTitle = row.title.trim();
    const rawDoi = row.doi.trim();
    const rawYear = row.year.trim();
    const rawAuthors = row.authors.trim();
    const dbRecordId = row.dbRecordId.trim() || null;

    sourceRows.push({
      id: sourceRowId,
      projectId: input.projectId,
      batchId: input.batchId,
      rowIndex: row.rowIndex,
      dbRecordId,
      rawDoi: rawDoi || null,
      rawTitle: rawTitle || null,
      rawYear: rawYear || null,
      rawAuthors: rawAuthors || null,
      rawRowJson: JSON.stringify(row.rawRow),
      createdAt: input.nowIso,
    });

    if (!rawTitle) {
      rowsInvalid += 1;
      recordSources.push({
        id: input.nextId(),
        projectId: input.projectId,
        batchId: input.batchId,
        sourceRowId,
        recordId: null,
        status: 'INVALID',
        matchedBy: null,
        createdAt: input.nowIso,
      });
      continue;
    }

    const doiNorm = normalizeDoi(rawDoi);
    const titleNorm = normalizeTitle(rawTitle);
    const year = parseYear(rawYear);
    const citationCount = parseOptionalInt(row.citationCount);
    const incomingFields = {
      abstract: row.abstract.trim(),
      authors: rawAuthors,
      year,
      doi: rawDoi || null,
      doiNorm,
      authorKeywords: row.authorKeywords.trim(),
      indexTerms: row.indexTerms.trim(),
      venue: row.venue.trim(),
      documentType: row.documentType.trim(),
      dbRecordId,
      citationCount,
    };

    // 1. Check within-file records first (DOI priority, then TITLE_YEAR)
    const inFileMatch = findBestExactMatch(
      { doiNorm, titleNorm, year, authors: rawAuthors },
      inFileRecords
    );
    if (inFileMatch) {
      rowsDupWithinFile += 1;
      const enriched = enrichCanonicalRecord(
        inFileMatch.target,
        incomingFields,
        input.nowIso
      );
      if (enriched.changed) {
        const idx = inFileRecords.findIndex(
          (r) => r.id === inFileMatch.target.id
        );
        inFileRecords[idx] = enriched.record;
      }
      recordSources.push({
        id: input.nextId(),
        projectId: input.projectId,
        batchId: input.batchId,
        sourceRowId,
        recordId: inFileMatch.target.id,
        status: 'DUP_WITHIN_FILE',
        matchedBy: inFileMatch.matchedBy,
        createdAt: input.nowIso,
      });
      continue;
    }

    // 2. Check existing project records (DOI priority, then TITLE_YEAR)
    const existingList = Array.from(existingMap.values());
    const existingMatch = findBestExactMatch(
      { doiNorm, titleNorm, year, authors: rawAuthors },
      existingList
    );
    if (existingMatch) {
      rowsDupExisting += 1;
      const enriched = enrichCanonicalRecord(
        existingMatch.target,
        incomingFields,
        input.nowIso
      );
      if (enriched.changed) {
        existingMap.set(existingMatch.target.id, enriched.record);
        touchedExistingIds.add(existingMatch.target.id);
      }
      recordSources.push({
        id: input.nextId(),
        projectId: input.projectId,
        batchId: input.batchId,
        sourceRowId,
        recordId: existingMatch.target.id,
        status: 'DUP_EXISTING',
        matchedBy: existingMatch.matchedBy,
        createdAt: input.nowIso,
      });
      continue;
    }

    // 3. Insert new canonical record
    rowsInserted += 1;
    const recordId = input.nextId();
    const newRecord: CanonicalRecord = {
      id: recordId,
      projectId: input.projectId,
      canonicalIntoId: null,
      title: rawTitle,
      titleNorm,
      ...incomingFields,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    };
    inFileRecords.push(newRecord);
    recordSources.push({
      id: input.nextId(),
      projectId: input.projectId,
      batchId: input.batchId,
      sourceRowId,
      recordId,
      status: 'PRIMARY',
      matchedBy: null,
      createdAt: input.nowIso,
    });
  }

  const removedRows = input.removedAutomationRows ?? [];
  for (let i = 0; i < removedRows.length; i += 1) {
    const r = removedRows[i]!;
    const sourceRowId = input.nextId();
    sourceRows.push({
      id: sourceRowId,
      projectId: input.projectId,
      batchId: input.batchId,
      rowIndex: input.rows.length + i + 1,
      dbRecordId: r.dbRecordId.trim() || null,
      rawDoi: r.doi.trim() || null,
      rawTitle: r.title.trim() || null,
      rawYear: r.year.trim() || null,
      rawAuthors: r.authors.trim() || null,
      rawRowJson: JSON.stringify(r.rawRow),
      createdAt: input.nowIso,
    });
    recordSources.push({
      id: input.nextId(),
      projectId: input.projectId,
      batchId: input.batchId,
      sourceRowId,
      recordId: null,
      status: 'REMOVED_AUTOMATION',
      matchedBy: null,
      createdAt: input.nowIso,
    });
  }

  const effectiveAutoRemoved =
    removedRows.length > 0
      ? removedRows.length
      : Math.max(0, input.automationRemovedCount);

  const batch: ImportBatch = {
    id: input.batchId,
    projectId: input.projectId,
    searchId: input.searchId,
    format: input.format,
    fileName: input.fileName,
    fileSha256: input.fileSha256,
    rowsInFile: input.rows.length,
    rowsInvalid,
    rowsDupWithinFile,
    rowsDupExisting,
    rowsInserted,
    automationRemovedCount: effectiveAutoRemoved,
    automationRemovedReason: input.automationRemovedReason.trim(),
    otherRemovedCount: Math.max(0, input.otherRemovedCount),
    otherRemovedReason: input.otherRemovedReason.trim(),
    isLegacy: false,
    notes: input.notes.trim(),
    createdAt: input.nowIso,
  };

  /* v8 ignore next 3 */
  if (!assertBatchCounterInvariant(batch)) {
    throw new Error('Batch counter invariant violated.');
  }

  return {
    batch,
    sourceRows,
    recordSources,
    insertedRecords: inFileRecords,
    updatedExistingRecords: Array.from(touchedExistingIds).map((id) => existingMap.get(id)!),
  };
}

function findBestExactMatch(
  candidate: { readonly doiNorm: string | null; readonly titleNorm: string; readonly year: number | null; readonly authors?: string },
  pool: ReadonlyArray<CanonicalRecord>
): { readonly target: CanonicalRecord; readonly matchedBy: DedupeMatchStrategy } | null {
  if (candidate.doiNorm !== null) {
    for (const target of pool) {
      if (target.doiNorm === candidate.doiNorm) return { target, matchedBy: 'DOI' };
    }
  }
  for (const target of pool) {
    const m = matchExactDuplicate(candidate, target);
    if (m !== null) return { target, matchedBy: m };
  }
  return null;
}
