import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type {
  IdentificationRepositoryPort,
  SaveBatchAtomicPayload,
} from '@/application/ports/identification-ports';
import type {
  CanonicalRecord,
  DedupeDecision,
  ImportBatch,
  RecordSource,
  RecordTag,
  ReferenceDecision,
  SearchEntry,
  SourceRow,
} from '@/domain/identification/types';
import type { DrizzleDb } from '../db/connection';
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
import { writeBatchAtomic } from './identification-batch-writer';
import {
  countRecordsQuery,
  listCompanionRecordsByPrimaryIdsQuery,
  listFullRecordsByIdsQuery,
  listRecordMetadataQuery,
  listRecordsByIdsQuery,
} from './identification-metadata-queries';
import {
  mapRowToBatch,
  mapRowToDedupeDecision,
  mapRowToRecord,
  mapRowToRecordSource,
  mapRowToRecordTag,
  mapRowToReferenceDecision,
  mapRowToSearch,
  mapRowToSourceRow,
} from './identification-mappers';

export class SqliteIdentificationRepository implements IdentificationRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  listSearches(projectId: string): SearchEntry[] {
    return this.db.select().from(searchesTable)
      .where(eq(searchesTable.projectId, projectId))
      .orderBy(asc(searchesTable.createdAt)).all().map(mapRowToSearch);
  }

  findSearchById(projectId: string, searchId: string): SearchEntry | null {
    const row = this.db.select().from(searchesTable)
      .where(and(eq(searchesTable.projectId, projectId), eq(searchesTable.id, searchId))).get();
    return row ? mapRowToSearch(row) : null;
  }

  insertSearch(projectId: string, search: SearchEntry): void {
    this.db.insert(searchesTable).values({ ...search, projectId }).run();
  }

  listBatches(projectId: string): ImportBatch[] {
    return this.db.select().from(importBatchesTable)
      .where(eq(importBatchesTable.projectId, projectId))
      .orderBy(asc(importBatchesTable.createdAt)).all().map(mapRowToBatch);
  }

  findBatchesBySha256(projectId: string, fileSha256: string): ImportBatch[] {
    return this.db.select().from(importBatchesTable)
      .where(and(eq(importBatchesTable.projectId, projectId), eq(importBatchesTable.fileSha256, fileSha256)))
      .all().map(mapRowToBatch);
  }

  saveBatchAtomic(projectId: string, payload: SaveBatchAtomicPayload): void {
    writeBatchAtomic(this.db, projectId, payload);
  }

  listSourceRowsByIds(projectId: string, sourceRowIds: readonly string[]): SourceRow[] {
    if (sourceRowIds.length === 0) return [];
    return this.db.select().from(sourceRowsTable)
      .where(and(eq(sourceRowsTable.projectId, projectId), inArray(sourceRowsTable.id, [...sourceRowIds])))
      .orderBy(asc(sourceRowsTable.rowIndex)).all().map(mapRowToSourceRow);
  }

  listRecordSources(projectId: string): RecordSource[] {
    return this.db.select().from(recordSourcesTable)
      .where(eq(recordSourcesTable.projectId, projectId))
      .orderBy(asc(recordSourcesTable.createdAt)).all().map(mapRowToRecordSource);
  }

  listRecordSourcesByRecordId(projectId: string, recordId: string): RecordSource[] {
    return this.db.select().from(recordSourcesTable)
      .where(and(eq(recordSourcesTable.projectId, projectId), eq(recordSourcesTable.recordId, recordId)))
      .orderBy(asc(recordSourcesTable.createdAt)).all().map(mapRowToRecordSource);
  }

  listRecords(projectId: string): CanonicalRecord[] {
    return this.db
      .select()
      .from(recordsTable)
      .where(eq(recordsTable.projectId, projectId))
      .orderBy(asc(recordsTable.createdAt))
      .all()
      .map(mapRowToRecord);
  }

  countRecords(projectId: string): number { return countRecordsQuery(this.db, projectId); }
  listRecordMetadata(projectId: string): CanonicalRecord[] { return listRecordMetadataQuery(this.db, projectId); }
  listRecordsByIds(projectId: string, recordIds: readonly string[]): CanonicalRecord[] { return listRecordsByIdsQuery(this.db, projectId, recordIds); }
  listFullRecordsByIds(projectId: string, recordIds: readonly string[]): CanonicalRecord[] { return listFullRecordsByIdsQuery(this.db, projectId, recordIds); }
  listCompanionRecordsByPrimaryIds(projectId: string, primaryIds: readonly string[]): CanonicalRecord[] { return listCompanionRecordsByPrimaryIdsQuery(this.db, projectId, primaryIds); }

  findRecordById(
    projectId: string,
    recordId: string
  ): CanonicalRecord | null {
    const row = this.db
      .select()
      .from(recordsTable)
      .where(
        and(
          eq(recordsTable.projectId, projectId),
          eq(recordsTable.id, recordId)
        )
      )
      .get();
    return row ? mapRowToRecord(row) : null;
  }

  updateRecord(projectId: string, record: CanonicalRecord): void {
    this.db
      .update(recordsTable)
      .set({
        canonicalIntoId: record.canonicalIntoId,
        primaryStudyRecordId: record.primaryStudyRecordId ?? null,
        title: record.title,
        titleNorm: record.titleNorm,
        abstract: record.abstract,
        authors: record.authors,
        year: record.year,
        doi: record.doi,
        doiNorm: record.doiNorm,
        authorKeywords: record.authorKeywords,
        indexTerms: record.indexTerms,
        venue: record.venue,
        documentType: record.documentType,
        dbRecordId: record.dbRecordId,
        citationCount: record.citationCount,
        updatedAt: record.updatedAt,
      })
      .where(and(eq(recordsTable.projectId, projectId), eq(recordsTable.id, record.id)))
      .run();
  }

  updatePrimaryStudyRecordId(
    projectId: string,
    recordId: string,
    primaryStudyRecordId: string | null,
    updatedAt: string
  ): void {
    this.db
      .update(recordsTable)
      .set({ primaryStudyRecordId, updatedAt })
      .where(and(eq(recordsTable.projectId, projectId), eq(recordsTable.id, recordId)))
      .run();
  }

  listCompanionRecords(projectId: string, primaryRecordId: string): CanonicalRecord[] {
    return this.db
      .select()
      .from(recordsTable)
      .where(
        and(
          eq(recordsTable.projectId, projectId),
          eq(recordsTable.primaryStudyRecordId, primaryRecordId)
        )
      )
      .orderBy(asc(recordsTable.createdAt))
      .all()
      .map(mapRowToRecord);
  }

  listAllCompanions(projectId: string): CanonicalRecord[] {
    return this.db
      .select()
      .from(recordsTable)
      .where(
        and(
          eq(recordsTable.projectId, projectId),
          isNotNull(recordsTable.primaryStudyRecordId)
        )
      )
      .orderBy(asc(recordsTable.createdAt))
      .all()
      .map(mapRowToRecord);
  }

  listDedupeDecisions(projectId: string): DedupeDecision[] {
    return this.db
      .select()
      .from(dedupeDecisionsTable)
      .where(eq(dedupeDecisionsTable.projectId, projectId))
      .orderBy(asc(dedupeDecisionsTable.createdAt))
      .all()
      .map(mapRowToDedupeDecision);
  }

  insertDedupeDecision(projectId: string, decision: DedupeDecision): void {
    this.db
      .insert(dedupeDecisionsTable)
      .values({ ...decision, projectId })
      .run();
  }

  listRecordTags(projectId: string): RecordTag[] {
    return this.db
      .select()
      .from(recordTagsTable)
      .where(eq(recordTagsTable.projectId, projectId))
      .orderBy(asc(recordTagsTable.createdAt))
      .all()
      .map(mapRowToRecordTag);
  }

  insertRecordTag(projectId: string, tag: RecordTag): void {
    this.db
      .insert(recordTagsTable)
      .values({ ...tag, projectId })
      .onConflictDoNothing()
      .run();
  }

  deleteRecordTag(projectId: string, recordId: string, tag: string): void {
    this.db
      .delete(recordTagsTable)
      .where(
        and(
          eq(recordTagsTable.projectId, projectId),
          eq(recordTagsTable.recordId, recordId),
          eq(recordTagsTable.tag, tag)
        )
      )
      .run();
  }

  listReferenceDecisions(projectId: string): ReferenceDecision[] {
    return this.db
      .select()
      .from(referenceDecisionsTable)
      .where(eq(referenceDecisionsTable.projectId, projectId))
      .orderBy(desc(referenceDecisionsTable.createdAt), sql`rowid DESC`)
      .all()
      .map(mapRowToReferenceDecision);
  }

  listReferenceDecisionsByRecordId(
    projectId: string,
    recordId: string
  ): ReferenceDecision[] {
    return this.db
      .select()
      .from(referenceDecisionsTable)
      .where(
        and(
          eq(referenceDecisionsTable.projectId, projectId),
          eq(referenceDecisionsTable.recordId, recordId)
        )
      )
      .orderBy(desc(referenceDecisionsTable.createdAt), sql`rowid DESC`)
      .all()
      .map(mapRowToReferenceDecision);
  }

  insertReferenceDecisions(
    projectId: string,
    decisions: readonly ReferenceDecision[]
  ): void {
    if (decisions.length === 0) return;
    this.db.transaction((tx) => {
      for (const dec of decisions) {
        tx.insert(referenceDecisionsTable)
          .values({ ...dec, projectId })
          .run();
      }
    });
  }
}
