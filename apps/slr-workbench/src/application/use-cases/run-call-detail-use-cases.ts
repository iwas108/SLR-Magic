import type { RunCallDetailRecord } from '@/domain/screening/run-call-detail';
import { err, ok, type Result } from '@/domain/shared/result';
import {
  redactStage4CallDetailForBlindLock,
  resolveStage4BlindLockState,
  type BlindLockDeps,
} from './independent-core-blindness';
import type { RunCallDetailDto, ScreeningUseCaseDeps } from './screening-dto';

function resolveRunCallDetail(
  deps: ScreeningUseCaseDeps & Partial<BlindLockDeps>,
  projectId: string,
  runId: string,
  fetchDetail: () => RunCallDetailRecord | null,
  notFoundMessage: string
): Result<RunCallDetailDto> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const run = deps.screening.findRunById(projectId, runId);
  if (!run) {
    return err('NOT_FOUND', `Run not found (id: ${runId}).`);
  }
  const rawDetail = fetchDetail();
  if (!rawDetail) {
    return err('NOT_FOUND', notFoundMessage);
  }
  const lockedIds =
    run.stage === 'STAGE_4'
      ? resolveStage4BlindLockState(deps, projectId).lockedRecordIds
      : new Set<string>();
  const detail = redactStage4CallDetailForBlindLock(rawDetail, lockedIds);
  const attempts = deps.screening.listRunCallAttemptsForRecord?.(projectId, runId, detail.recordId) ?? [];
  return ok({
    ...detail,
    attempts,
  });
}

export function getRunCallDetail(
  deps: ScreeningUseCaseDeps & Partial<BlindLockDeps>,
  projectId: string,
  runId: string,
  callId: string
): Result<RunCallDetailDto> {
  return resolveRunCallDetail(
    deps,
    projectId,
    runId,
    () => deps.screening.getRunCallDetailById?.(projectId, runId, callId) ?? null,
    `LLM call not found (id: ${callId}).`
  );
}

export function getLatestRunCallDetailForRecord(
  deps: ScreeningUseCaseDeps & Partial<BlindLockDeps>,
  projectId: string,
  runId: string,
  recordId: string
): Result<RunCallDetailDto> {
  return resolveRunCallDetail(
    deps,
    projectId,
    runId,
    () => deps.screening.getLatestRunCallDetailByRecord?.(projectId, runId, recordId) ?? null,
    `No LLM call recorded for record ${recordId} in run ${runId}.`
  );
}

