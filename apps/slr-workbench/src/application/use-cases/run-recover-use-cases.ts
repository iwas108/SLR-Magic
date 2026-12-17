import type { JobRecord, LlmCallRecord, RunRecord, ScreeningStage } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import { resolveCallTechnicalError } from './run-rederive-use-cases';
import { getStagePromptAndSchemaConfig, validateAndBuildStageResult } from './run-stage-helper';
import { saveStage4CodingEntityIfApplicable } from './run-stage4-executor-helper';
import type { RecoverNotAssessedSummaryDto, ScreeningUseCaseDeps } from './screening-dto';

function nextId(deps: ScreeningUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

function collectRecoveryCandidates(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  runId: string,
  stage: ScreeningStage
): {
  readonly candidateRecordIds: readonly string[];
  readonly jobByRecord: ReadonlyMap<string, JobRecord>;
  readonly skippedHumanDecidedCount: number;
} {
  const stageResults = deps.screening.listStageResultsByRun(projectId, runId);
  const latestSrByRecord = new Map<string, (typeof stageResults)[number]>();
  for (const sr of stageResults) {
    latestSrByRecord.set(sr.recordId, sr);
  }

  const jobs = deps.screening.listJobsByRun(projectId, runId);
  const jobByRecord = new Map<string, JobRecord>();
  for (const j of jobs) {
    jobByRecord.set(j.recordId, j);
  }

  const rawCandidates: string[] = [];
  const seen = new Set<string>();
  for (const [recordId, sr] of latestSrByRecord.entries()) {
    if (sr.outcomeStatus === 'NOT_ASSESSED' && !seen.has(recordId)) {
      seen.add(recordId);
      rawCandidates.push(recordId);
    }
  }
  for (const j of jobs) {
    if (j.status === 'FAILED' && !latestSrByRecord.has(j.recordId) && !seen.has(j.recordId)) {
      seen.add(j.recordId);
      rawCandidates.push(j.recordId);
    }
  }

  const humanDecidedIds = new Set(
    stage === 'STAGE_4'
      ? []
      : deps.screening
          .listHumanDecisions(projectId, stage)
          .filter((h) => h.mode === 'STANDARD')
          .map((h) => h.recordId)
  );

  let skippedHumanDecidedCount = 0;
  const candidateRecordIds: string[] = [];
  for (const recordId of rawCandidates) {
    if (humanDecidedIds.has(recordId)) {
      skippedHumanDecidedCount += 1;
      continue;
    }
    candidateRecordIds.push(recordId);
  }
  return { candidateRecordIds, jobByRecord, skippedHumanDecidedCount };
}

function reconcileRecoveredRun(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  run: RunRecord
): { readonly completedJobs: number; readonly failedJobs: number } {
  const refreshedJobs = deps.screening.listJobsByRun(projectId, run.id);
  const completedJobs = refreshedJobs.filter((j) => j.status === 'SUCCEEDED').length;
  const failedJobs = refreshedJobs.filter((j) => j.status === 'FAILED').length;
  const activeJobs = refreshedJobs.filter((j) => j.status === 'QUEUED' || j.status === 'RUNNING').length;
  const spentUsd = deps.screening.sumLlmCallsCostByRun(projectId, run.id);
  const nextStatus = run.status === 'FAILED' && completedJobs > 0 && activeJobs === 0 ? 'COMPLETED' : run.status;

  deps.screening.reconcileRunCounters(projectId, run.id, {
    completedJobs,
    failedJobs,
    spentUsd,
    status: nextStatus,
    finishedAt: run.finishedAt,
  });
  return { completedJobs, failedJobs };
}

/**
 * Append-only recovery of NOT_ASSESSED / failed records from stored completed LLM responses.
 * Never alters already-ASSESSED stage_results or human_decisions, and never invokes paid APIs.
 */
export function recoverNotAssessedFromStoredResponses(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  runId: string
): Result<RecoverNotAssessedSummaryDto> {
  const run = deps.screening.findRunById(projectId, runId);
  if (!run) return err('NOT_FOUND', `Run not found (id: ${runId}).`);
  if (run.status === 'RUNNING' || run.status === 'PAUSING') {
    return err('CONFLICT', `Cannot recover not-assessed records while run is ${run.status}.`);
  }
  const protocol = deps.protocols.findById(projectId, run.protocolVersionId);
  if (!protocol) return err('NOT_FOUND', `Protocol version not found (id: ${run.protocolVersionId}).`);

  const stage: ScreeningStage = run.stage;
  const stageCfg = getStagePromptAndSchemaConfig(protocol, stage);
  const { candidateRecordIds, jobByRecord, skippedHumanDecidedCount } = collectRecoveryCandidates(
    deps, projectId, runId, stage
  );

  const calls = deps.screening.listLlmCallsByRun(projectId, runId);
  const latestCallByRecord = new Map<string, LlmCallRecord>();
  const latestRecoverableCallByRecord = new Map<string, LlmCallRecord>();
  for (const call of calls) {
    latestCallByRecord.set(call.recordId, call);
    if (
      call.status === 'completed' &&
      call.rawResponseText.trim().length > 0 &&
      resolveCallTechnicalError(call, run.maxOutputTokens) === null
    ) {
      latestRecoverableCallByRecord.set(call.recordId, call);
    }
  }

  const nowIso = deps.clock.nowIso();
  const recoveredRecordIds: string[] = [];
  let stillNotAssessedCount = 0;

  for (const recordId of candidateRecordIds) {
    const call = latestRecoverableCallByRecord.get(recordId) ?? latestCallByRecord.get(recordId);
    const record = deps.identification.findRecordById(projectId, recordId);
    if (
      !call || !record || call.status !== 'completed' || !call.rawResponseText.trim() ||
      resolveCallTechnicalError(call, run.maxOutputTokens) !== null
    ) {
      stillNotAssessedCount += 1;
      continue;
    }

    const built = validateAndBuildStageResult({
      deps, id: nextId(deps), projectId, runId: run.id, llmCallId: call.id,
      stage, protocol, record, rawResponseText: call.rawResponseText, createdAt: nowIso,
    });
    if (!built.ok) {
      stillNotAssessedCount += 1;
      continue;
    }

    deps.screening.insertStageResult(projectId, built.value);
    if (stage === 'STAGE_4') {
      saveStage4CodingEntityIfApplicable({
        deps, projectId, run, protocol, record, builtStageResult: built.value,
        activeCallRecordId: call.id, promptSha256: stageCfg.promptSha256,
      });
    }
    const job = jobByRecord.get(recordId);
    if (job && (job.status === 'FAILED' || job.lastError !== null || job.lastErrorCode !== null)) {
      deps.screening.updateJobStatus(projectId, job.id, {
        status: 'SUCCEEDED', lastError: null, lastErrorCode: null, updatedAt: nowIso,
      });
    }
    recoveredRecordIds.push(recordId);
  }

  const { completedJobs, failedJobs } = reconcileRecoveredRun(deps, projectId, run);
  const checkedCount = candidateRecordIds.length;
  const recoveredCount = recoveredRecordIds.length;

  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: 'RUN_NOT_ASSESSED_RECOVERED',
    entityType: 'run',
    entityId: runId,
    payloadJson: JSON.stringify({
      stage, checkedCount, recoveredCount, stillNotAssessedCount,
      skippedHumanDecidedCount, recoveredRecordIds, completedJobs, failedJobs,
    }),
    createdAt: nowIso,
  });

  return ok({
    runId, checkedCount, recoveredCount, stillNotAssessedCount,
    skippedHumanDecidedCount, reconciledCompletedJobs: completedJobs, reconciledFailedJobs: failedJobs,
  });
}
