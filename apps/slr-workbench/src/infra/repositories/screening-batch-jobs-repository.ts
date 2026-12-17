import type Database from 'better-sqlite3';
import { and, asc, eq } from 'drizzle-orm';
import type {
  BatchJobRecord,
  BatchJobState,
  BatchSubmissionProgress,
  BatchUploadedFileRef,
  ScreeningStage,
} from '@/domain/screening/types';
import type { DrizzleDb } from '../db/connection';
import { batchJobsTable } from '../db/schema';

function mapBatchJobRow(row: typeof batchJobsTable.$inferSelect): BatchJobRecord {
  let uploadedPdfFiles: readonly BatchUploadedFileRef[] = [];
  try {
    uploadedPdfFiles = JSON.parse(row.uploadedPdfFilesJson || '[]') as BatchUploadedFileRef[];
  } catch {
    uploadedPdfFiles = [];
  }
  let submissionProgress: BatchSubmissionProgress | null = null;
  if (row.submissionProgressJson) {
    try {
      submissionProgress = JSON.parse(row.submissionProgressJson) as BatchSubmissionProgress;
    } catch {
      submissionProgress = null;
    }
  }
  return {
    id: row.id,
    projectId: row.projectId,
    runId: row.runId,
    batchName: row.batchName ?? null,
    stage: row.stage as ScreeningStage,
    state: row.state as BatchJobState,
    inputFileName: row.inputFileName ?? null,
    outputFileName: row.outputFileName ?? null,
    uploadedPdfFiles,
    requestCount: row.requestCount,
    succeededCount: row.succeededCount,
    failedCount: row.failedCount,
    submittedAt: row.submittedAt ?? null,
    completedAt: row.completedAt ?? null,
    lastPolledAt: row.lastPolledAt ?? null,
    errorMessage: row.errorMessage ?? null,
    filesDeletedAt: row.filesDeletedAt ?? null,
    submissionProgress,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class ScreeningBatchJobsRepository {
  constructor(private readonly db: DrizzleDb, private readonly sqlite: Database.Database) {}

  claimJobsForBatch(projectId: string, jobIds: readonly string[], batchJobId: string, nowIso: string): void {
    if (jobIds.length === 0) return;
    const claimedBy = `batch:${batchJobId}`;
    const stmt = this.sqlite.prepare(
      `UPDATE jobs SET status = 'RUNNING', attempts = attempts + 1, claimed_by = ?, claimed_at = ?, updated_at = ? WHERE project_id = ? AND id = ? AND status = 'QUEUED'`
    );
    const tx = this.sqlite.transaction(() => {
      for (const jobId of jobIds) stmt.run(claimedBy, nowIso, nowIso, projectId, jobId);
    });
    tx();
  }

  requeueJobForLiveFallback(projectId: string, jobId: string, nowIso: string): void {
    this.sqlite
      .prepare(
        `UPDATE jobs SET status = 'QUEUED', claimed_by = NULL, claimed_at = NULL, fallback_mode = 'LIVE_STREAMING', updated_at = ? WHERE project_id = ? AND id = ?`
      )
      .run(nowIso, projectId, jobId);
  }

  insertBatchJob(projectId: string, batchJob: BatchJobRecord): void {
    this.db
      .insert(batchJobsTable)
      .values({
        id: batchJob.id,
        projectId,
        runId: batchJob.runId,
        batchName: batchJob.batchName,
        stage: batchJob.stage,
        state: batchJob.state,
        inputFileName: batchJob.inputFileName,
        outputFileName: batchJob.outputFileName,
        uploadedPdfFilesJson: JSON.stringify(batchJob.uploadedPdfFiles),
        requestCount: batchJob.requestCount,
        succeededCount: batchJob.succeededCount,
        failedCount: batchJob.failedCount,
        submittedAt: batchJob.submittedAt,
        completedAt: batchJob.completedAt,
        lastPolledAt: batchJob.lastPolledAt,
        errorMessage: batchJob.errorMessage,
        filesDeletedAt: batchJob.filesDeletedAt,
        submissionProgressJson: batchJob.submissionProgress ? JSON.stringify(batchJob.submissionProgress) : null,
        createdAt: batchJob.createdAt,
        updatedAt: batchJob.updatedAt,
      })
      .run();
  }

  updateBatchJob(
    projectId: string,
    batchJobId: string,
    patch: Partial<
      Pick<
        BatchJobRecord,
        | 'batchName'
        | 'state'
        | 'inputFileName'
        | 'outputFileName'
        | 'uploadedPdfFiles'
        | 'requestCount'
        | 'succeededCount'
        | 'failedCount'
        | 'submittedAt'
        | 'completedAt'
        | 'lastPolledAt'
        | 'errorMessage'
        | 'filesDeletedAt'
        | 'submissionProgress'
        | 'updatedAt'
      >
    >
  ): void {
    const dbPatch: Partial<typeof batchJobsTable.$inferInsert> = {};
    if (patch.batchName !== undefined) dbPatch.batchName = patch.batchName;
    if (patch.state !== undefined) dbPatch.state = patch.state;
    if (patch.inputFileName !== undefined) dbPatch.inputFileName = patch.inputFileName;
    if (patch.outputFileName !== undefined) dbPatch.outputFileName = patch.outputFileName;
    if (patch.uploadedPdfFiles !== undefined) {
      dbPatch.uploadedPdfFilesJson = JSON.stringify(patch.uploadedPdfFiles);
    }
    if (patch.requestCount !== undefined) dbPatch.requestCount = patch.requestCount;
    if (patch.succeededCount !== undefined) dbPatch.succeededCount = patch.succeededCount;
    if (patch.failedCount !== undefined) dbPatch.failedCount = patch.failedCount;
    if (patch.submittedAt !== undefined) dbPatch.submittedAt = patch.submittedAt;
    if (patch.completedAt !== undefined) dbPatch.completedAt = patch.completedAt;
    if (patch.lastPolledAt !== undefined) dbPatch.lastPolledAt = patch.lastPolledAt;
    if (patch.errorMessage !== undefined) dbPatch.errorMessage = patch.errorMessage;
    if (patch.filesDeletedAt !== undefined) dbPatch.filesDeletedAt = patch.filesDeletedAt;
    if (patch.submissionProgress !== undefined) {
      dbPatch.submissionProgressJson = patch.submissionProgress ? JSON.stringify(patch.submissionProgress) : null;
    }
    if (patch.updatedAt !== undefined) dbPatch.updatedAt = patch.updatedAt;

    this.db
      .update(batchJobsTable)
      .set(dbPatch)
      .where(and(eq(batchJobsTable.projectId, projectId), eq(batchJobsTable.id, batchJobId)))
      .run();
  }

  findBatchJobById(projectId: string, batchJobId: string): BatchJobRecord | null {
    const row = this.db
      .select()
      .from(batchJobsTable)
      .where(and(eq(batchJobsTable.projectId, projectId), eq(batchJobsTable.id, batchJobId)))
      .get();
    return row ? mapBatchJobRow(row) : null;
  }

  listBatchJobsByRun(projectId: string, runId: string): BatchJobRecord[] {
    return this.db
      .select()
      .from(batchJobsTable)
      .where(and(eq(batchJobsTable.projectId, projectId), eq(batchJobsTable.runId, runId)))
      .orderBy(asc(batchJobsTable.createdAt))
      .all()
      .map(mapBatchJobRow);
  }
}
