import type {
  CanonicalRecord,
  DedupeDecision,
  DedupeDecisionAction,
  DedupeMatchStrategy,
  ImportBatch,
  ImportFormat,
  PrismaColumn,
  RecordSource,
  RecordSourceStatus,
  RecordTag,
  ReferenceDecision,
  SearchArm,
  SearchEntry,
  SourceDatabase,
  SourceRow,
} from '@/domain/identification/types';
import {
  dedupeDecisionsTable,
  importBatchesTable,
  recordsTable,
  recordSourcesTable,
  recordTagsTable,
  referenceDecisionsTable,
  searchesTable,
  sourceRowsTable,
} from '../db/schema';

export type SearchRow = typeof searchesTable.$inferSelect;
export type ImportBatchRow = typeof importBatchesTable.$inferSelect;
export type SourceRowRow = typeof sourceRowsTable.$inferSelect;
export type RecordRow = typeof recordsTable.$inferSelect;
export type RecordSourceRow = typeof recordSourcesTable.$inferSelect;
export type DedupeDecisionRow = typeof dedupeDecisionsTable.$inferSelect;
export type RecordTagRow = typeof recordTagsTable.$inferSelect;
export type ReferenceDecisionRow = typeof referenceDecisionsTable.$inferSelect;

export function mapRowToSearch(row: SearchRow): SearchEntry {
  return {
    id: row.id,
    projectId: row.projectId,
    sourceDb: row.sourceDb as SourceDatabase,
    searchArm: row.searchArm as SearchArm,
    prismaColumn: row.prismaColumn as PrismaColumn,
    platformInterface: row.platformInterface,
    searchDate: row.searchDate,
    searchString: row.searchString,
    filters: row.filters,
    hitsReported: row.hitsReported,
    notes: row.notes,
    createdAt: row.createdAt,
  };
}

export function mapRowToBatch(row: ImportBatchRow): ImportBatch {
  return {
    id: row.id,
    projectId: row.projectId,
    searchId: row.searchId,
    format: row.format as ImportFormat,
    fileName: row.fileName,
    fileSha256: row.fileSha256,
    rowsInFile: row.rowsInFile,
    rowsInvalid: row.rowsInvalid,
    rowsDupWithinFile: row.rowsDupWithinFile,
    rowsDupExisting: row.rowsDupExisting,
    rowsInserted: row.rowsInserted,
    automationRemovedCount: row.automationRemovedCount,
    automationRemovedReason: row.automationRemovedReason,
    otherRemovedCount: row.otherRemovedCount,
    otherRemovedReason: row.otherRemovedReason,
    isLegacy: row.isLegacy === 1,
    notes: row.notes,
    createdAt: row.createdAt,
  };
}

export function mapRowToSourceRow(row: SourceRowRow): SourceRow {
  return {
    id: row.id,
    projectId: row.projectId,
    batchId: row.batchId,
    rowIndex: row.rowIndex,
    dbRecordId: row.dbRecordId,
    rawDoi: row.rawDoi,
    rawTitle: row.rawTitle,
    rawYear: row.rawYear,
    rawAuthors: row.rawAuthors,
    rawRowJson: row.rawRowJson,
    createdAt: row.createdAt,
  };
}

export function mapRowToRecord(row: RecordRow): CanonicalRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    canonicalIntoId: row.canonicalIntoId,
    primaryStudyRecordId: row.primaryStudyRecordId ?? null,
    title: row.title,
    titleNorm: row.titleNorm,
    abstract: row.abstract,
    authors: row.authors,
    year: row.year,
    doi: row.doi,
    doiNorm: row.doiNorm,
    authorKeywords: row.authorKeywords,
    indexTerms: row.indexTerms,
    venue: row.venue,
    documentType: row.documentType,
    dbRecordId: row.dbRecordId,
    citationCount: row.citationCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapRowToRecordSource(row: RecordSourceRow): RecordSource {
  return {
    id: row.id,
    projectId: row.projectId,
    batchId: row.batchId,
    sourceRowId: row.sourceRowId,
    recordId: row.recordId,
    status: row.status as RecordSourceStatus,
    matchedBy: (row.matchedBy as DedupeMatchStrategy | null) ?? null,
    createdAt: row.createdAt,
  };
}

export function mapRowToDedupeDecision(row: DedupeDecisionRow): DedupeDecision {
  return {
    id: row.id,
    projectId: row.projectId,
    recordAId: row.recordAId,
    recordBId: row.recordBId,
    similarityScore: row.similarityScore,
    action: row.action as DedupeDecisionAction,
    actor: row.actor as 'SYSTEM' | 'HUMAN',
    reason: row.reason,
    createdAt: row.createdAt,
  };
}

export function mapRowToRecordTag(row: RecordTagRow): RecordTag {
  return {
    id: row.id,
    projectId: row.projectId,
    recordId: row.recordId,
    tag: row.tag,
    createdAt: row.createdAt,
  };
}

export function mapRowToReferenceDecision(
  row: ReferenceDecisionRow
): ReferenceDecision {
  return {
    id: row.id,
    projectId: row.projectId,
    recordId: row.recordId,
    sourceLabel: row.sourceLabel,
    stage: row.stage,
    decision: row.decision as 'INCLUDE' | 'EXCLUDE' | 'PASS',
    exclusionCode: row.exclusionCode,
    disagreementLabel:
      (row.disagreementLabel as ReferenceDecision['disagreementLabel']) ?? null,
    notes: row.notes,
    createdAt: row.createdAt,
  };
}
