import { and, asc, eq, inArray, notInArray } from 'drizzle-orm';
import {
  sortAvailableBatchesForBulkLink,
  suggestDirectionForBatch,
} from '@/domain/snowballing/bulk-chase';
import type {
  SnowballAvailableBatchDto,
  SnowballBulkChaseRef,
  SnowballDirection,
} from '@/domain/snowballing/types';
import type { DrizzleDb } from '../db/connection';
import {
  humanDecisionsTable,
  importBatchesTable,
  searchesTable,
  snowballSeedChasesTable,
  snowballSeedNotesTable,
} from '../db/schema';
import { SqliteHitlDecisionRepository } from './hitl-decision-repository';
import { loadEnabledStagesConfig } from './reporting-prisma-query-helpers';

export interface BulkSeedChaseInsertRow {
  readonly id: string;
  readonly iterationNumber: number;
  readonly seedRecordId: string;
  readonly direction: SnowballDirection;
  readonly batchId: string;
  readonly chasedDate: string;
  readonly notes: string;
  readonly createdAt: string;
}

export async function queryAvailableImportBatches(
  db: DrizzleDb,
  projectId: string
): Promise<ReadonlyArray<SnowballAvailableBatchDto>> {
  const rows = db
    .select({
      batchId: importBatchesTable.id,
      searchId: importBatchesTable.searchId,
      fileName: importBatchesTable.fileName,
      rowsInFile: importBatchesTable.rowsInFile,
      rowsInserted: importBatchesTable.rowsInserted,
      rowsDupExisting: importBatchesTable.rowsDupExisting,
      createdAt: importBatchesTable.createdAt,
      sourceDb: searchesTable.sourceDb,
      searchArm: searchesTable.searchArm,
      prismaColumn: searchesTable.prismaColumn,
      searchDate: searchesTable.searchDate,
    })
    .from(importBatchesTable)
    .innerJoin(
      searchesTable,
      and(
        eq(searchesTable.id, importBatchesTable.searchId),
        eq(searchesTable.projectId, projectId)
      )
    )
    .where(eq(importBatchesTable.projectId, projectId))
    .all();

  const dtos: SnowballAvailableBatchDto[] = rows.map((r) => ({
    batchId: r.batchId,
    searchId: r.searchId,
    fileName: r.fileName,
    sourceDb: r.sourceDb,
    searchArm: r.searchArm,
    prismaColumn: r.prismaColumn,
    searchDate: r.searchDate,
    rowsInFile: r.rowsInFile,
    rowsInserted: r.rowsInserted,
    rowsDupExisting: r.rowsDupExisting,
    createdAt: r.createdAt,
    suggestedDirection: suggestDirectionForBatch({
      searchArm: r.searchArm,
      fileName: r.fileName,
    }),
  }));

  return sortAvailableBatchesForBulkLink(dtos);
}

export async function queryBulkSeedChases(
  db: DrizzleDb,
  projectId: string
): Promise<
  Map<
    string,
    {
      backward: SnowballBulkChaseRef | null;
      forward: SnowballBulkChaseRef | null;
    }
  >
> {
  const rows = db
    .select({
      id: snowballSeedChasesTable.id,
      iterationNumber: snowballSeedChasesTable.iterationNumber,
      seedRecordId: snowballSeedChasesTable.seedRecordId,
      direction: snowballSeedChasesTable.direction,
      batchId: snowballSeedChasesTable.batchId,
      chasedDate: snowballSeedChasesTable.chasedDate,
      notes: snowballSeedChasesTable.notes,
      createdAt: snowballSeedChasesTable.createdAt,
      batchFileName: importBatchesTable.fileName,
    })
    .from(snowballSeedChasesTable)
    .innerJoin(
      importBatchesTable,
      and(
        eq(importBatchesTable.id, snowballSeedChasesTable.batchId),
        eq(importBatchesTable.projectId, projectId)
      )
    )
    .where(eq(snowballSeedChasesTable.projectId, projectId))
    .orderBy(asc(snowballSeedChasesTable.createdAt))
    .all();

  const map = new Map<
    string,
    {
      backward: SnowballBulkChaseRef | null;
      forward: SnowballBulkChaseRef | null;
    }
  >();

  for (const r of rows) {
    const dir = r.direction as SnowballDirection;
    const entry = map.get(r.seedRecordId) ?? {
      backward: null,
      forward: null,
    };
    const ref: SnowballBulkChaseRef = {
      id: r.id,
      iterationNumber: r.iterationNumber,
      direction: dir,
      batchId: r.batchId,
      batchFileName: r.batchFileName,
      chasedDate: r.chasedDate,
      notes: r.notes,
      createdAt: r.createdAt,
    };
    if (dir === 'BACKWARD') {
      entry.backward = ref;
    } else if (dir === 'FORWARD') {
      entry.forward = ref;
    }
    map.set(r.seedRecordId, entry);
  }

  return map;
}

export async function queryLatestSeedNotes(
  db: DrizzleDb,
  projectId: string
): Promise<Map<string, { readonly note: string; readonly createdAt: string }>> {
  const rows = db
    .select({
      seedRecordId: snowballSeedNotesTable.seedRecordId,
      note: snowballSeedNotesTable.note,
      createdAt: snowballSeedNotesTable.createdAt,
    })
    .from(snowballSeedNotesTable)
    .where(eq(snowballSeedNotesTable.projectId, projectId))
    .orderBy(asc(snowballSeedNotesTable.createdAt))
    .all();

  const map = new Map<string, { readonly note: string; readonly createdAt: string }>();
  for (const r of rows) {
    map.set(r.seedRecordId, { note: r.note, createdAt: r.createdAt });
  }
  return map;
}

export function insertBulkSeedChasesAtomic(
  db: DrizzleDb,
  projectId: string,
  rows: readonly BulkSeedChaseInsertRow[]
): { readonly insertedCount: number; readonly skippedExistingCount: number } {
  if (rows.length === 0) {
    return { insertedCount: 0, skippedExistingCount: 0 };
  }
  return db.transaction((tx) => {
    let insertedCount = 0;
    let skippedExistingCount = 0;
    for (const row of rows) {
      const info = tx
        .insert(snowballSeedChasesTable)
        .values({
          id: row.id,
          projectId,
          iterationNumber: row.iterationNumber,
          seedRecordId: row.seedRecordId,
          direction: row.direction,
          batchId: row.batchId,
          chasedDate: row.chasedDate,
          notes: row.notes,
          createdAt: row.createdAt,
        })
        .onConflictDoNothing()
        .run();
      if (info.changes > 0) {
        insertedCount += 1;
      } else {
        skippedExistingCount += 1;
      }
    }
    return { insertedCount, skippedExistingCount };
  });
}

export function queryConfirmedSeedIds(db: DrizzleDb, projectId: string): Set<string> {
  const enabledStages = loadEnabledStagesConfig(db, projectId);
  const stage2Enabled = enabledStages?.stage2 !== false;
  const targetStages = stage2Enabled ? ['STAGE_2', 'STAGE2'] : ['STAGE_1', 'STAGE1'];
  const targetStageNum = stage2Enabled ? 2 : 1;
  const humanRows = db
    .select({ recordId: humanDecisionsTable.recordId, decision: humanDecisionsTable.decision, createdAt: humanDecisionsTable.createdAt })
    .from(humanDecisionsTable)
    .where(and(eq(humanDecisionsTable.projectId, projectId), inArray(humanDecisionsTable.stage, targetStages), notInArray(humanDecisionsTable.mode, ['BLIND_AUDIT', 'INTRA_RATER', 'BLIND'])))
    .orderBy(asc(humanDecisionsTable.createdAt))
    .all();
  const hitlRows = new SqliteHitlDecisionRepository(db)
    .listByStage(projectId, targetStageNum)
    .map((d) => ({ recordId: d.paperId, decision: d.decision, createdAt: d.signedAt }));
  const latest = new Map<string, { decision: string | null; at: string }>();
  for (const row of [...humanRows, ...hitlRows]) {
    const prev = latest.get(row.recordId);
    if (!prev || row.createdAt >= prev.at) latest.set(row.recordId, { decision: row.decision, at: row.createdAt });
  }
  const includes = new Set<string>();
  for (const [recId, entry] of latest.entries()) if (entry.decision === 'INCLUDE') includes.add(recId);
  return includes;
}

export function insertSeedNoteRecord(
  db: DrizzleDb,
  projectId: string,
  row: {
    readonly id: string;
    readonly seedRecordId: string;
    readonly note: string;
    readonly createdAt: string;
  }
): void {
  db.insert(snowballSeedNotesTable)
    .values({
      id: row.id,
      projectId,
      seedRecordId: row.seedRecordId,
      note: row.note,
      createdAt: row.createdAt,
    })
    .run();
}
