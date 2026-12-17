import type Database from 'better-sqlite3';
import type { RetryCandidateJob, RunRetryCandidatesReport } from '@/application/ports/screening-run-retry-types';

export interface RetryCandidateJobRow {
  readonly jobId: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly status: string;
  readonly lastErrorCode: string | null;
  readonly lastError: string | null;
}

export class ScreeningRunRetryQueries {
  constructor(private readonly sqlite: Database.Database) {}

  findRetryCandidates(projectId: string, runId: string): RunRetryCandidatesReport {
    const runRow = this.sqlite
      .prepare(`SELECT stage, concurrency FROM runs WHERE project_id = ? AND id = ?`)
      .get(projectId, runId) as { stage: string; concurrency: number } | undefined;

    if (!runRow) {
      return { runId, retryableJobs: [], skippedJobs: [], totalRetryable: 0 };
    }

    const candidateJobs = this.sqlite
      .prepare(
        `SELECT j.id as jobId, j.record_id as recordId, r.title as recordTitle, j.status, j.last_error_code as lastErrorCode, j.last_error as lastError
         FROM jobs j
         INNER JOIN records r ON r.id = j.record_id AND r.project_id = j.project_id
         WHERE j.project_id = ? AND j.run_id = ?
           AND (
             j.status IN ('FAILED', 'CANCELLED')
             OR (j.status = 'SUCCEEDED' AND EXISTS (
               SELECT 1 FROM stage_results sr
               WHERE sr.project_id = j.project_id AND sr.run_id = j.run_id AND sr.record_id = j.record_id
                 AND sr.outcome_status = 'NOT_ASSESSED'
                 AND sr.created_at = (
                   SELECT MAX(sr2.created_at) FROM stage_results sr2
                   WHERE sr2.project_id = j.project_id AND sr2.run_id = j.run_id AND sr2.record_id = j.record_id
                 )
             ))
           )`
      )
      .all(projectId, runId) as RetryCandidateJobRow[];

    const retryable: RetryCandidateJob[] = [];
    const skipped: RetryCandidateJob[] = [];

    const checkHumanStmt = this.sqlite.prepare(
      `SELECT 1 FROM human_decisions WHERE project_id = ? AND record_id = ? AND stage = ? AND mode = 'STANDARD' LIMIT 1`
    );

    const checkValidResultStmt = this.sqlite.prepare(
      `SELECT sr.outcome_status as outcomeStatus, sr.needs_human_reasons_json as reasonsJson,
              sr.error_code as errorCode, cr.status as codingStatus
       FROM stage_results sr
       LEFT JOIN coding_records cr ON cr.project_id = sr.project_id AND cr.llm_audit_log_id = sr.llm_call_id
       WHERE sr.project_id = ? AND sr.run_id = ? AND sr.record_id = ?
       ORDER BY sr.created_at DESC LIMIT 1`
    );

    const checkDerivativeStmt = this.sqlite.prepare(
      `SELECT 1 FROM file_derivatives
       WHERE project_id = ? AND record_id = ? AND status = 'CONFIRMED'
       LIMIT 1`
    );

    for (const job of candidateJobs) {
      // 1. Skip records with human decision
      const hasHuman = Boolean(checkHumanStmt.get(projectId, job.recordId, runRow.stage));
      if (hasHuman) {
        skipped.push({
          jobId: job.jobId,
          recordId: job.recordId,
          recordTitle: job.recordTitle,
          previousStatus: job.status,
          isRetryable: false,
          skipReason: 'HUMAN_DECISION_EXISTS',
        });
        continue;
      }

      // 2. Skip records with existing valid result
      const latestSr = checkValidResultStmt.get(projectId, runId, job.recordId) as {
        outcomeStatus: string | null;
        reasonsJson: string | null;
        errorCode: string | null;
        codingStatus: string | null;
      } | undefined;

      if (latestSr && latestSr.outcomeStatus && latestSr.outcomeStatus !== 'NOT_ASSESSED') {
        const reasons = latestSr.reasonsJson ? JSON.parse(latestSr.reasonsJson) : [];
        const hasTechReasons = Array.isArray(reasons) && reasons.some((r: string) =>
          r === 'OUTPUT_TOKEN_CUTOFF' || r === 'LLM_HTTP_ERROR' || r === 'PDF_LIMIT_EXCEEDED' || r === 'PDF_MISSING_ON_DISK' || r === 'TIMEOUT'
        );
        const isCodingInvalid = runRow.stage === 'STAGE_4' && latestSr.codingStatus === 'INVALID';
        if (!hasTechReasons && !isCodingInvalid) {
          skipped.push({
            jobId: job.jobId,
            recordId: job.recordId,
            recordTitle: job.recordTitle,
            previousStatus: job.status,
            isRetryable: false,
            skipReason: 'VALID_RESULT_EXISTS',
          });
          continue;
        }
      }

      // 3. Never retry PDF_LIMIT_EXCEEDED without confirmed derivative
      const isPdfLimit =
        job.lastErrorCode === 'PDF_LIMIT_EXCEEDED' ||
        job.lastErrorCode === 'PDF_LIMIT_EXCEEDED_AFTER_OPTIMIZATION' ||
        latestSr?.errorCode === 'PDF_LIMIT_EXCEEDED' ||
        latestSr?.errorCode === 'PDF_LIMIT_EXCEEDED_AFTER_OPTIMIZATION' ||
        (latestSr?.reasonsJson?.includes('PDF_LIMIT_EXCEEDED') ?? false);

      if (isPdfLimit) {
        const hasConfirmedDerivative = Boolean(checkDerivativeStmt.get(projectId, job.recordId));
        if (!hasConfirmedDerivative) {
          skipped.push({
            jobId: job.jobId,
            recordId: job.recordId,
            recordTitle: job.recordTitle,
            previousStatus: job.status,
            isRetryable: false,
            skipReason: 'PDF_LIMIT_EXCEEDED_NO_DERIVATIVE',
          });
          continue;
        }
      }

      // 4. Eligible to retry
      retryable.push({
        jobId: job.jobId,
        recordId: job.recordId,
        recordTitle: job.recordTitle,
        previousStatus: job.status,
        isRetryable: true,
      });
    }

    return {
      runId,
      retryableJobs: retryable,
      skippedJobs: skipped,
      totalRetryable: retryable.length,
    };
  }

  requeueJobs(
    projectId: string,
    runId: string,
    jobIds: readonly string[],
    nowIso: string,
    newConcurrency?: number
  ): { readonly requeuedCount: number } {
    if (jobIds.length === 0) return { requeuedCount: 0 };

    const updateJob = this.sqlite.prepare(
      `UPDATE jobs SET status = 'QUEUED', attempts = 0, last_error = NULL, last_error_code = NULL, claimed_by = NULL, claimed_at = NULL, updated_at = ? WHERE project_id = ? AND id = ?`
    );

    const updateRun = this.sqlite.prepare(
      `UPDATE runs SET status = 'RUNNING', finished_at = NULL, concurrency = COALESCE(?, concurrency) WHERE project_id = ? AND id = ?`
    );

    const refreshCounters = this.sqlite.prepare(
      `UPDATE runs SET
         failed_jobs = (SELECT COUNT(*) FROM jobs WHERE project_id = ? AND run_id = ? AND status = 'FAILED'),
         completed_jobs = (SELECT COUNT(*) FROM jobs WHERE project_id = ? AND run_id = ? AND status = 'SUCCEEDED')
       WHERE project_id = ? AND id = ?`
    );

    const tx = this.sqlite.transaction(() => {
      for (const id of jobIds) {
        updateJob.run(nowIso, projectId, id);
      }
      updateRun.run(newConcurrency ?? null, projectId, runId);
      refreshCounters.run(projectId, runId, projectId, runId, projectId, runId);
    });

    tx();
    return { requeuedCount: jobIds.length };
  }

  retryRecoverableJobs(
    projectId: string,
    runId: string,
    nowIso: string,
    _includeTechnicalErrors = true
  ): { readonly totalRetried: number; readonly failedRetried: number; readonly completedRetried: number } {
    const report = this.findRetryCandidates(projectId, runId);
    if (report.totalRetryable === 0) {
      return { totalRetried: 0, failedRetried: 0, completedRetried: 0 };
    }
    const failedRetried = report.retryableJobs.filter((j) => j.previousStatus === 'FAILED').length;
    const completedRetried = report.retryableJobs.filter((j) => j.previousStatus === 'SUCCEEDED').length;
    this.requeueJobs(projectId, runId, report.retryableJobs.map((j) => j.jobId), nowIso);
    return { totalRetried: report.totalRetryable, failedRetried, completedRetried };
  }

  retryFailedJobs(projectId: string, runId: string, nowIso: string, includeTechnicalErrors = false): number {
    return this.retryRecoverableJobs(projectId, runId, nowIso, includeTechnicalErrors).totalRetried;
  }
}
