import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { DrizzleDb } from '../db/connection';
import { recordsTable } from '../db/schema';
import { mapRowToRecord } from './identification-mappers';

const METADATA_COLUMNS = {
  id: recordsTable.id,
  projectId: recordsTable.projectId,
  canonicalIntoId: recordsTable.canonicalIntoId,
  primaryStudyRecordId: recordsTable.primaryStudyRecordId,
  title: recordsTable.title,
  titleNorm: recordsTable.titleNorm,
  authors: recordsTable.authors,
  year: recordsTable.year,
  doi: recordsTable.doi,
  doiNorm: recordsTable.doiNorm,
  venue: recordsTable.venue,
  documentType: recordsTable.documentType,
  dbRecordId: recordsTable.dbRecordId,
  citationCount: recordsTable.citationCount,
  createdAt: recordsTable.createdAt,
  updatedAt: recordsTable.updatedAt,
};

function toMetadataRecord(row: {
  id: string;
  projectId: string;
  canonicalIntoId: string | null;
  primaryStudyRecordId: string | null;
  title: string;
  titleNorm: string;
  authors: string;
  year: number | null;
  doi: string | null;
  doiNorm: string | null;
  venue: string;
  documentType: string;
  dbRecordId: string | null;
  citationCount: number | null;
  createdAt: string;
  updatedAt: string;
}): CanonicalRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    canonicalIntoId: row.canonicalIntoId,
    primaryStudyRecordId: row.primaryStudyRecordId ?? null,
    title: row.title,
    titleNorm: row.titleNorm,
    abstract: '',
    authors: row.authors,
    year: row.year,
    doi: row.doi,
    doiNorm: row.doiNorm,
    authorKeywords: '',
    indexTerms: '',
    venue: row.venue,
    documentType: row.documentType,
    dbRecordId: row.dbRecordId,
    citationCount: row.citationCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function countRecordsQuery(db: DrizzleDb, projectId: string): number {
  const row = db
    .select({ cnt: sql<number>`COUNT(*)` })
    .from(recordsTable)
    .where(eq(recordsTable.projectId, projectId))
    .get();
  return row?.cnt ?? 0;
}

export function listRecordMetadataQuery(db: DrizzleDb, projectId: string): CanonicalRecord[] {
  return db
    .select(METADATA_COLUMNS)
    .from(recordsTable)
    .where(eq(recordsTable.projectId, projectId))
    .orderBy(asc(recordsTable.createdAt))
    .all()
    .map(toMetadataRecord);
}

export function listRecordsByIdsQuery(
  db: DrizzleDb,
  projectId: string,
  recordIds: readonly string[]
): CanonicalRecord[] {
  if (recordIds.length === 0) return [];
  const unique = Array.from(new Set(recordIds));
  const out: CanonicalRecord[] = [];
  for (let i = 0; i < unique.length; i += 400) {
    const chunk = unique.slice(i, i + 400);
    const rows = db
      .select(METADATA_COLUMNS)
      .from(recordsTable)
      .where(and(eq(recordsTable.projectId, projectId), inArray(recordsTable.id, chunk)))
      .all();
    for (const r of rows) out.push(toMetadataRecord(r));
  }
  return out;
}

export function listCompanionRecordsByPrimaryIdsQuery(
  db: DrizzleDb,
  projectId: string,
  primaryIds: readonly string[]
): CanonicalRecord[] {
  if (primaryIds.length === 0) return [];
  const unique = Array.from(new Set(primaryIds));
  const out: CanonicalRecord[] = [];
  for (let i = 0; i < unique.length; i += 400) {
    const chunk = unique.slice(i, i + 400);
    const rows = db
      .select(METADATA_COLUMNS)
      .from(recordsTable)
      .where(and(eq(recordsTable.projectId, projectId), inArray(recordsTable.primaryStudyRecordId, chunk)))
      .orderBy(asc(recordsTable.createdAt))
      .all();
    for (const r of rows) out.push(toMetadataRecord(r));
  }
  return out;
}

export function listFullRecordsByIdsQuery(
  db: DrizzleDb,
  projectId: string,
  recordIds: readonly string[]
): CanonicalRecord[] {
  if (recordIds.length === 0) return [];
  const unique = Array.from(new Set(recordIds));
  const out: CanonicalRecord[] = [];
  for (let i = 0; i < unique.length; i += 400) {
    const chunk = unique.slice(i, i + 400);
    const rows = db
      .select()
      .from(recordsTable)
      .where(and(eq(recordsTable.projectId, projectId), inArray(recordsTable.id, chunk)))
      .all();
    for (const r of rows) out.push(mapRowToRecord(r));
  }
  return out;
}
