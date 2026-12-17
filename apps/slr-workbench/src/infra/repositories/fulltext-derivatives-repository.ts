import { and, desc, eq } from 'drizzle-orm';
import type { FileDerivativesRepositoryPort } from '@/application/ports/file-derivatives-ports';
import type {
  DerivativeMethod,
  DerivativeStatus,
  DownsampleLadderRungId,
  FileDerivativeRecord,
} from '@/domain/fulltext/pdf-optimization';
import type { DrizzleDb } from '../db/connection';
import { fileDerivativesTable } from '../db/schema';

function mapRow(r: typeof fileDerivativesTable.$inferSelect): FileDerivativeRecord {
  return {
    id: r.id,
    projectId: r.projectId,
    recordId: r.recordId,
    originalFileId: r.originalFileId,
    originalSha256: r.originalSha256,
    derivedSha256: r.derivedSha256,
    derivedRelPath: r.derivedRelPath,
    originalSizeBytes: r.originalSizeBytes,
    derivedSizeBytes: r.derivedSizeBytes,
    pageCount: r.pageCount,
    method: r.method as DerivativeMethod,
    ladderRung: r.ladderRung as DownsampleLadderRungId | null,
    paramsJson: r.paramsJson,
    toolVersionsJson: r.toolVersionsJson,
    validationJson: r.validationJson,
    status: r.status as DerivativeStatus,
    confirmedBy: r.confirmedBy,
    confirmedAt: r.confirmedAt,
    rejectionReason: r.rejectionReason,
    createdAt: r.createdAt,
  };
}

export class SqliteFileDerivativesRepository implements FileDerivativesRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  insertDerivative(projectId: string, record: FileDerivativeRecord): void {
    this.db
      .insert(fileDerivativesTable)
      .values({
        id: record.id,
        projectId,
        recordId: record.recordId,
        originalFileId: record.originalFileId,
        originalSha256: record.originalSha256,
        derivedSha256: record.derivedSha256,
        derivedRelPath: record.derivedRelPath,
        originalSizeBytes: record.originalSizeBytes,
        derivedSizeBytes: record.derivedSizeBytes,
        pageCount: record.pageCount,
        method: record.method,
        ladderRung: record.ladderRung,
        paramsJson: record.paramsJson,
        toolVersionsJson: record.toolVersionsJson,
        validationJson: record.validationJson,
        status: record.status,
        confirmedBy: record.confirmedBy,
        confirmedAt: record.confirmedAt,
        rejectionReason: record.rejectionReason,
        createdAt: record.createdAt,
      })
      .run();
  }

  findDerivativeById(projectId: string, derivativeId: string): FileDerivativeRecord | null {
    const row = this.db
      .select()
      .from(fileDerivativesTable)
      .where(
        and(
          eq(fileDerivativesTable.projectId, projectId),
          eq(fileDerivativesTable.id, derivativeId)
        )
      )
      .get();
    return row ? mapRow(row) : null;
  }

  findLatestDerivativeForFile(projectId: string, originalFileId: string): FileDerivativeRecord | null {
    const row = this.db
      .select()
      .from(fileDerivativesTable)
      .where(
        and(
          eq(fileDerivativesTable.projectId, projectId),
          eq(fileDerivativesTable.originalFileId, originalFileId)
        )
      )
      .orderBy(desc(fileDerivativesTable.createdAt))
      .limit(1)
      .get();
    return row ? mapRow(row) : null;
  }

  findConfirmedDerivativeForFile(
    projectId: string,
    originalFileId: string,
    originalSha256: string
  ): FileDerivativeRecord | null {
    const row = this.db
      .select()
      .from(fileDerivativesTable)
      .where(
        and(
          eq(fileDerivativesTable.projectId, projectId),
          eq(fileDerivativesTable.originalFileId, originalFileId),
          eq(fileDerivativesTable.originalSha256, originalSha256),
          eq(fileDerivativesTable.status, 'CONFIRMED')
        )
      )
      .orderBy(desc(fileDerivativesTable.createdAt))
      .limit(1)
      .get();
    return row ? mapRow(row) : null;
  }

  listDerivativesByProject(projectId: string): FileDerivativeRecord[] {
    return this.db
      .select()
      .from(fileDerivativesTable)
      .where(eq(fileDerivativesTable.projectId, projectId))
      .orderBy(desc(fileDerivativesTable.createdAt))
      .all()
      .map(mapRow);
  }

  updateDerivativeConfirmation(
    projectId: string,
    derivativeId: string,
    params: {
      readonly status: 'CONFIRMED' | 'REJECTED';
      readonly confirmedBy: string | null;
      readonly confirmedAt: string | null;
      readonly rejectionReason: string | null;
    }
  ): void {
    this.db
      .update(fileDerivativesTable)
      .set({
        status: params.status,
        confirmedBy: params.confirmedBy,
        confirmedAt: params.confirmedAt,
        rejectionReason: params.rejectionReason,
      })
      .where(
        and(
          eq(fileDerivativesTable.projectId, projectId),
          eq(fileDerivativesTable.id, derivativeId)
        )
      )
      .run();
  }

  deleteByOriginalFileId(projectId: string, originalFileId: string): FileDerivativeRecord[] {
    const rows = this.db
      .select()
      .from(fileDerivativesTable)
      .where(
        and(
          eq(fileDerivativesTable.projectId, projectId),
          eq(fileDerivativesTable.originalFileId, originalFileId)
        )
      )
      .all()
      .map(mapRow);
    if (rows.length > 0) {
      this.db
        .delete(fileDerivativesTable)
        .where(
          and(
            eq(fileDerivativesTable.projectId, projectId),
            eq(fileDerivativesTable.originalFileId, originalFileId)
          )
        )
        .run();
    }
    return rows;
  }
}
