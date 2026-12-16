import { and, eq } from 'drizzle-orm';
import type { SaveBatchAtomicPayload } from '@/application/ports/identification-ports';
import type { DrizzleDb } from '../db/connection';
import {
  importBatchesTable,
  recordsTable,
  recordSourcesTable,
  sourceRowsTable,
} from '../db/schema';

export function writeBatchAtomic(
  db: DrizzleDb,
  projectId: string,
  payload: SaveBatchAtomicPayload
): void {
  db.transaction((tx) => {
    tx.insert(importBatchesTable)
      .values({
        id: payload.batch.id,
        projectId,
        searchId: payload.batch.searchId,
        format: payload.batch.format,
        fileName: payload.batch.fileName,
        fileSha256: payload.batch.fileSha256,
        rowsInFile: payload.batch.rowsInFile,
        rowsInvalid: payload.batch.rowsInvalid,
        rowsDupWithinFile: payload.batch.rowsDupWithinFile,
        rowsDupExisting: payload.batch.rowsDupExisting,
        rowsInserted: payload.batch.rowsInserted,
        automationRemovedCount: payload.batch.automationRemovedCount,
        automationRemovedReason: payload.batch.automationRemovedReason,
        otherRemovedCount: payload.batch.otherRemovedCount,
        otherRemovedReason: payload.batch.otherRemovedReason,
        isLegacy: payload.batch.isLegacy ? 1 : 0,
        notes: payload.batch.notes,
        createdAt: payload.batch.createdAt,
      })
      .run();

    for (const sr of payload.sourceRows) {
      tx.insert(sourceRowsTable)
        .values({
          id: sr.id,
          projectId,
          batchId: sr.batchId,
          rowIndex: sr.rowIndex,
          dbRecordId: sr.dbRecordId,
          rawDoi: sr.rawDoi,
          rawTitle: sr.rawTitle,
          rawYear: sr.rawYear,
          rawAuthors: sr.rawAuthors,
          rawRowJson: sr.rawRowJson,
          createdAt: sr.createdAt,
        })
        .run();
    }

    for (const rec of payload.newRecords) {
      tx.insert(recordsTable)
        .values({
          id: rec.id,
          projectId,
          canonicalIntoId: rec.canonicalIntoId,
          title: rec.title,
          titleNorm: rec.titleNorm,
          abstract: rec.abstract,
          authors: rec.authors,
          year: rec.year,
          doi: rec.doi,
          doiNorm: rec.doiNorm,
          authorKeywords: rec.authorKeywords,
          indexTerms: rec.indexTerms,
          venue: rec.venue,
          documentType: rec.documentType,
          dbRecordId: rec.dbRecordId,
          citationCount: rec.citationCount,
          createdAt: rec.createdAt,
          updatedAt: rec.updatedAt,
        })
        .run();
    }

    for (const rec of payload.updatedRecords) {
      tx.update(recordsTable)
        .set({
          canonicalIntoId: rec.canonicalIntoId,
          title: rec.title,
          titleNorm: rec.titleNorm,
          abstract: rec.abstract,
          authors: rec.authors,
          year: rec.year,
          doi: rec.doi,
          doiNorm: rec.doiNorm,
          authorKeywords: rec.authorKeywords,
          indexTerms: rec.indexTerms,
          venue: rec.venue,
          documentType: rec.documentType,
          dbRecordId: rec.dbRecordId,
          citationCount: rec.citationCount,
          updatedAt: rec.updatedAt,
        })
        .where(
          and(
            eq(recordsTable.projectId, projectId),
            eq(recordsTable.id, rec.id)
          )
        )
        .run();
    }

    for (const rs of payload.recordSources) {
      tx.insert(recordSourcesTable)
        .values({
          id: rs.id,
          projectId,
          batchId: rs.batchId,
          sourceRowId: rs.sourceRowId,
          recordId: rs.recordId,
          status: rs.status,
          matchedBy: rs.matchedBy,
          createdAt: rs.createdAt,
        })
        .run();
    }
  });
}
