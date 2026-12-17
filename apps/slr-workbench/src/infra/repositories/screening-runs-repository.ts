import type Database from 'better-sqlite3';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { JobRecord, JobStatus, LlmCallRecord, RunRecord, RunStatus } from '@/domain/screening/types';
import type { DrizzleDb } from '../db/connection';
import { jobsTable, llmCallsTable, runsTable } from '../db/schema';
import { mapJobRow, mapLlmCallRow, mapRunRow } from './screening-mappers';
import { ScreeningRunRetryQueries } from './screening-run-retry-queries';
import type { RunRetryCandidatesReport } from '@/application/ports/screening-run-retry-types';

type RunAuditExtra = { sampleSeed?: string | null; primaryRunId?: string | null; extractorVersion?: number | null; extractorV1FilesCount?: number | null; extractorV2FilesCount?: number | null };
const attachAudit = (base: RunRecord, extra?: RunAuditExtra | null, missing = 0): RunRecord => ({
  ...base, missingUsageCount: missing,
  sampleSeed: extra?.sampleSeed ?? null, primaryRunId: extra?.primaryRunId ?? null,
  extractorVersion: extra?.extractorVersion ?? null, extractorV1FilesCount: extra?.extractorV1FilesCount ?? null, extractorV2FilesCount: extra?.extractorV2FilesCount ?? null,
});

export class ScreeningRunsRepository {
  private readonly retryQueries: ScreeningRunRetryQueries;

  constructor(private readonly db: DrizzleDb, private readonly sqlite: Database.Database) {
    this.retryQueries = new ScreeningRunRetryQueries(sqlite);
  }

  listRuns(projectId: string): RunRecord[] {
    const missingRows = this.sqlite
      .prepare(`SELECT run_id as runId, COUNT(*) as missingCount FROM llm_calls WHERE project_id = ? AND warning = 'USAGE_MISSING' GROUP BY run_id`)
      .all(projectId) as Array<{ runId: string; missingCount: number }>;
    const missingMap = new Map(missingRows.map((r) => [r.runId, r.missingCount]));
    const extraRows = this.sqlite
      .prepare(
        `SELECT entity_id as runId, json_extract(payload_json, '$.sampleSeed') as sampleSeed, json_extract(payload_json, '$.primaryRunId') as primaryRunId, json_extract(payload_json, '$.extractorVersion') as extractorVersion, json_extract(payload_json, '$.extractorV1FilesCount') as extractorV1FilesCount, json_extract(payload_json, '$.extractorV2FilesCount') as extractorV2FilesCount FROM audit_events WHERE project_id = ? AND event_type = 'RUN_STARTED'`
      )
      .all(projectId) as Array<{ runId: string; sampleSeed: string | null; primaryRunId: string | null; extractorVersion: number | null; extractorV1FilesCount: number | null; extractorV2FilesCount: number | null }>;
    const extraMap = new Map(extraRows.map((r) => [r.runId, r]));
    return this.db
      .select()
      .from(runsTable)
      .where(eq(runsTable.projectId, projectId))
      .orderBy(desc(runsTable.createdAt))
      .all()
      .map((row) => attachAudit(mapRunRow(row), extraMap.get(row.id), missingMap.get(row.id) ?? 0));
  }

  findRunById(projectId: string, runId: string): RunRecord | null {
    const row = this.db.select().from(runsTable).where(and(eq(runsTable.projectId, projectId), eq(runsTable.id, runId))).get();
    if (!row) return null;
    const missingRow = this.sqlite
      .prepare(`SELECT COUNT(*) as missingCount FROM llm_calls WHERE project_id = ? AND run_id = ? AND warning = 'USAGE_MISSING'`)
      .get(projectId, runId) as { missingCount: number } | undefined;
    const auditRow = this.sqlite
      .prepare(`SELECT json_extract(payload_json, '$.sampleSeed') as sampleSeed, json_extract(payload_json, '$.primaryRunId') as primaryRunId, json_extract(payload_json, '$.extractorVersion') as extractorVersion, json_extract(payload_json, '$.extractorV1FilesCount') as extractorV1FilesCount, json_extract(payload_json, '$.extractorV2FilesCount') as extractorV2FilesCount FROM audit_events WHERE project_id = ? AND entity_id = ? AND event_type = 'RUN_STARTED'`)
      .get(projectId, runId) as RunAuditExtra | undefined;
    return attachAudit(mapRunRow(row), auditRow, missingRow?.missingCount ?? 0);
  }

  getPastUsageStats(
    projectId: string,
    params: {
      readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4';
      readonly modelId: string;
      readonly serviceTier?: 'standard' | 'flex' | 'batch';
      readonly thinkingLevel: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
    }
  ) {
    const row = this.sqlite
      .prepare(
        `SELECT COUNT(*) as callCount,
                COALESCE(SUM(c.input_tokens), 0) as totalInputTokens,
                COALESCE(AVG(c.input_tokens), 0) as meanInputTokens,
                COALESCE(AVG(c.output_tokens), 0) as meanOutputTokens,
                COALESCE(AVG(c.thinking_tokens), 0) as meanThinkingTokens,
                COALESCE(SUM((SELECT f.page_count FROM files f WHERE f.project_id = c.project_id AND (f.file_sha256 = c.pdf_sha256 OR f.record_id = c.record_id) AND f.page_count IS NOT NULL AND f.deleted_at IS NULL ORDER BY (CASE WHEN f.file_sha256 = c.pdf_sha256 THEN 1 ELSE 2 END), f.created_at DESC LIMIT 1)), 0) as totalPages,
                COALESCE(SUM(CASE WHEN (SELECT f.page_count FROM files f WHERE f.project_id = c.project_id AND (f.file_sha256 = c.pdf_sha256 OR f.record_id = c.record_id) AND f.page_count IS NOT NULL AND f.deleted_at IS NULL ORDER BY (CASE WHEN f.file_sha256 = c.pdf_sha256 THEN 1 ELSE 2 END), f.created_at DESC LIMIT 1) > 0 THEN c.input_tokens ELSE 0 END), 0) as totalInputTokensForPages,
                COALESCE(SUM(CASE WHEN c.raw_request_json LIKE '%[VALIDATOR REPAIR NOTICE]%' THEN 1 ELSE 0 END), 0) as repairCallCount,
                COALESCE(SUM(CASE WHEN c.raw_request_json IS NULL OR c.raw_request_json NOT LIKE '%[VALIDATOR REPAIR NOTICE]%' THEN 1 ELSE 0 END), 0) as primaryCallCount
         FROM llm_calls c INNER JOIN runs r ON c.run_id = r.id AND c.project_id = r.project_id
         WHERE c.project_id = ? AND r.stage = ? AND c.model_id = ?
           AND c.thinking_level = ? AND c.status = 'completed' AND c.usage_json IS NOT NULL
           AND (c.warning IS NULL OR c.warning != 'USAGE_MISSING')`
      )
      .get(projectId, params.stage, params.modelId, params.thinkingLevel) as
      | { callCount: number; totalInputTokens: number; meanInputTokens: number; meanOutputTokens: number; meanThinkingTokens: number; totalPages: number; totalInputTokensForPages: number; repairCallCount: number; primaryCallCount: number }
      | undefined;
    const totalPages = row?.totalPages ?? 0;
    const totalInputTokensForPages = row?.totalInputTokensForPages ?? 0;
    const repairCallCount = row?.repairCallCount ?? 0;
    const primaryCallCount = row?.primaryCallCount ?? 0;
    return {
      callCount: row?.callCount ?? 0,
      meanInputTokens: row?.meanInputTokens ?? 0,
      meanOutputTokens: row?.meanOutputTokens ?? 0,
      meanThinkingTokens: row?.meanThinkingTokens ?? 0,
      totalInputTokens: row?.totalInputTokens ?? 0,
      totalPages,
      inputTokensPerPage: totalPages > 0 ? Math.round(totalInputTokensForPages / totalPages) : null,
      repairCallCount,
      repairCallRate: primaryCallCount > 0 ? repairCallCount / primaryCallCount : 0,
    };
  }

  insertRunWithJobs(projectId: string, run: RunRecord, jobs: readonly JobRecord[]): void {
    const { sampleSeed: _s, missingUsageCount: _m, primaryRunId: _p, extractorVersion: _ev, extractorV1FilesCount: _v1, extractorV2FilesCount: _v2, ...runData } = run;
    const tx = this.sqlite.transaction(() => {
      this.db.insert(runsTable).values({
        ...runData,
        stream: run.stream ?? false,
        projectId,
      }).run();
      for (const job of jobs) this.db.insert(jobsTable).values({ ...job, projectId }).run();
    });
    tx();
  }

  updateRunStatusAndCounters(
    projectId: string,
    runId: string,
    patch: Partial<Pick<RunRecord, 'status' | 'spentUsd' | 'startedAt' | 'finishedAt' | 'budgetCapUsd'>>
  ): void {
    this.db.update(runsTable).set(patch).where(and(eq(runsTable.projectId, projectId), eq(runsTable.id, runId))).run();
  }

  updateRunMaxOutputTokens(projectId: string, runId: string, maxOutputTokens: number): void {
    this.db.update(runsTable).set({ maxOutputTokens }).where(and(eq(runsTable.projectId, projectId), eq(runsTable.id, runId))).run();
  }

  reconcileRunCounters(
    projectId: string,
    runId: string,
    values: { readonly completedJobs: number; readonly failedJobs: number; readonly spentUsd: number; readonly status: RunStatus; readonly finishedAt: string | null }
  ): void {
    this.db.update(runsTable).set(values).where(and(eq(runsTable.projectId, projectId), eq(runsTable.id, runId))).run();
  }

  incrementRunCounters(
    projectId: string,
    runId: string,
    deltas: { readonly completedJobs?: number; readonly failedJobs?: number; readonly spentUsd?: number }
  ): void {
    this.sqlite
      .prepare(`UPDATE runs SET completed_jobs = completed_jobs + ?, failed_jobs = failed_jobs + ?, spent_usd = spent_usd + ? WHERE project_id = ? AND id = ?`)
      .run(deltas.completedJobs ?? 0, deltas.failedJobs ?? 0, deltas.spentUsd ?? 0, projectId, runId);
  }

  sumLlmCallsCostByRun(projectId: string, runId: string): number {
    const row = this.sqlite
      .prepare(`SELECT COALESCE(SUM(cost_usd), 0) as totalCost FROM llm_calls WHERE project_id = ? AND run_id = ?`)
      .get(projectId, runId) as { totalCost: number } | undefined;
    return row?.totalCost ?? 0;
  }

  countActiveJobs(projectId: string, runId: string): number {
    const row = this.sqlite
      .prepare(`SELECT COUNT(*) as count FROM jobs WHERE project_id = ? AND run_id = ? AND status IN ('QUEUED', 'RUNNING')`)
      .get(projectId, runId) as { count: number } | undefined;
    return row?.count ?? 0;
  }

  listJobsByRun(projectId: string, runId: string): JobRecord[] {
    return this.db
      .select()
      .from(jobsTable)
      .where(and(eq(jobsTable.projectId, projectId), eq(jobsTable.runId, runId)))
      .orderBy(asc(jobsTable.createdAt))
      .all()
      .map(mapJobRow);
  }

  claimNextQueuedJob(projectId: string, runId: string, nowIso: string, claimedBy = 'worker', fallbackModeOnly = false): JobRecord | null {
    const fallbackClause = fallbackModeOnly ? ` AND fallback_mode = 'LIVE_STREAMING'` : '';
    const row = this.sqlite.prepare(`
      UPDATE jobs SET status = 'RUNNING', attempts = attempts + 1, claimed_by = ?, claimed_at = ?, updated_at = ?
      WHERE id = (SELECT id FROM jobs WHERE project_id = ? AND run_id = ? AND status = 'QUEUED'${fallbackClause} ORDER BY created_at ASC LIMIT 1)
      RETURNING *;
    `).get(claimedBy, nowIso, nowIso, projectId, runId) as typeof jobsTable.$inferSelect | undefined;
    return row ? mapJobRow(row) : null;
  }

  updateJobStatus(
    projectId: string,
    jobId: string,
    patch: {
      readonly status: JobStatus;
      readonly attempts?: number;
      readonly lastError?: string | null;
      readonly lastErrorCode?: string | null;
      readonly updatedAt: string;
    }
  ): void {
    this.db.update(jobsTable).set(patch).where(and(eq(jobsTable.projectId, projectId), eq(jobsTable.id, jobId))).run();
  }

  cancelQueuedJobsForRun(projectId: string, runId: string, nowIso: string): void {
    this.db.update(jobsTable).set({ status: 'CANCELLED', updatedAt: nowIso })
      .where(and(eq(jobsTable.projectId, projectId), eq(jobsTable.runId, runId), eq(jobsTable.status, 'QUEUED'))).run();
  }

  findRetryCandidates(projectId: string, runId: string): RunRetryCandidatesReport {
    return this.retryQueries.findRetryCandidates(projectId, runId);
  }

  requeueJobs(
    projectId: string,
    runId: string,
    jobIds: readonly string[],
    nowIso: string,
    newConcurrency?: number
  ): { readonly requeuedCount: number } {
    return this.retryQueries.requeueJobs(projectId, runId, jobIds, nowIso, newConcurrency);
  }

  retryFailedJobs(projectId: string, runId: string, nowIso: string, includeTechnicalErrors = false): number {
    return this.retryQueries.retryFailedJobs(projectId, runId, nowIso, includeTechnicalErrors);
  }

  retryRecoverableJobs(
    projectId: string, runId: string, nowIso: string, includeTechnicalErrors = true
  ): { readonly totalRetried: number; readonly failedRetried: number; readonly completedRetried: number } {
    return this.retryQueries.retryRecoverableJobs(projectId, runId, nowIso, includeTechnicalErrors);
  }

  resetStaleRunningJobs(
    projectId: string,
    staleBeforeIso: string,
    nowIso: string,
    runId?: string
  ): number {
    if (runId) {
      const stmt = this.sqlite.prepare(
        `UPDATE jobs SET status = 'QUEUED', claimed_by = NULL, claimed_at = NULL, updated_at = ? WHERE project_id = ? AND run_id = ? AND status = 'RUNNING' AND (claimed_by IS NULL OR claimed_by NOT LIKE 'batch:%') AND (claimed_at < ? OR claimed_at IS NULL)`
      );
      return stmt.run(nowIso, projectId, runId, staleBeforeIso).changes;
    }
    const stmt = this.sqlite.prepare(
      `UPDATE jobs SET status = 'QUEUED', claimed_by = NULL, claimed_at = NULL, updated_at = ? WHERE project_id = ? AND status = 'RUNNING' AND (claimed_by IS NULL OR claimed_by NOT LIKE 'batch:%') AND (claimed_at < ? OR claimed_at IS NULL)`
    );
    return stmt.run(nowIso, projectId, staleBeforeIso).changes;
  }

  resetAbandonedRunningJobs(
    projectId: string,
    currentPid: number,
    nowIso: string
  ): { resetCount: number; jobIds: string[] } {
    const currentClaimA = `worker-${currentPid}`;
    const currentClaimB = `worker:${currentPid}`;
    const selectStmt = this.sqlite.prepare(`
      SELECT id FROM jobs
      WHERE project_id = ?
        AND status = 'RUNNING'
        AND (claimed_by IS NULL OR (claimed_by NOT IN (?, ?) AND claimed_by NOT LIKE 'batch:%'))
    `);
    const rows = selectStmt.all(projectId, currentClaimA, currentClaimB) as Array<{ id: string }>;
    if (rows.length === 0) {
      return { resetCount: 0, jobIds: [] };
    }
    const jobIds = rows.map((r) => r.id);
    const updateStmt = this.sqlite.prepare(`
      UPDATE jobs
      SET status = 'QUEUED',
          claimed_by = NULL,
          claimed_at = NULL,
          updated_at = ?
      WHERE project_id = ?
        AND status = 'RUNNING'
        AND (claimed_by IS NULL OR (claimed_by NOT IN (?, ?) AND claimed_by NOT LIKE 'batch:%'))
    `);
    const info = updateStmt.run(nowIso, projectId, currentClaimA, currentClaimB);
    return { resetCount: info.changes, jobIds };
  }

  insertLlmCall(projectId: string, call: LlmCallRecord): void {
    this.db.insert(llmCallsTable).values({
      ...call,
      streamed: call.streamed ?? false,
      segments: call.segments ?? 1,
      projectId,
    }).run();
  }

  listLlmCallsByRun(projectId: string, runId: string): LlmCallRecord[] {
    return this.db
      .select()
      .from(llmCallsTable)
      .where(and(eq(llmCallsTable.projectId, projectId), eq(llmCallsTable.runId, runId)))
      .orderBy(asc(llmCallsTable.createdAt))
      .all()
      .map(mapLlmCallRow);
  }
}
