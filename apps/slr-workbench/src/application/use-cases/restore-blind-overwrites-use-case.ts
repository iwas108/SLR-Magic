import type {
  AuditEventRepositoryPort,
  ClockPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
} from '@/application/ports';
import type { CodingRepositoryPort } from '@/application/ports/coding-ports';
import {
  findBlindOverwrittenFullReviews,
  type BlindOverwriteRestoreCandidate,
} from '@/domain/coding/restore-blind-overwrites';
import type { CodingRecordEntity } from '@/domain/coding/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';

export interface RestoreBlindOverwritesDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly coding: CodingRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
}

export interface RestoreBlindOverwritesDryRunDto {
  readonly mode: 'dry_run';
  readonly candidateCount: number;
  readonly candidates: readonly BlindOverwriteRestoreCandidate[];
}

export interface RestoreBlindOverwritesAppliedItem {
  readonly recordId: string;
  readonly restoredFromCodingId: string;
  readonly blindCodingId: string;
  readonly newCodingId: string;
}

export interface RestoreBlindOverwritesApplyDto {
  readonly mode: 'apply';
  readonly restoredCount: number;
  readonly restored: readonly RestoreBlindOverwritesAppliedItem[];
}

function loadCandidates(
  deps: Pick<RestoreBlindOverwritesDeps, 'identification' | 'coding'>,
  projectId: string
): {
  readonly allCoding: readonly CodingRecordEntity[];
  readonly candidates: readonly BlindOverwriteRestoreCandidate[];
} {
  const records = deps.identification.listRecords(projectId);
  const titleById = new Map(records.map((r) => [r.id, r.title]));
  const allCoding = deps.coding.listAll(projectId);
  const candidates = findBlindOverwrittenFullReviews(allCoding, titleById);
  return { allCoding, candidates };
}

export function previewRestoreBlindOverwrittenReviews(
  deps: Pick<RestoreBlindOverwritesDeps, 'projects' | 'identification' | 'coding'>,
  projectId: string
): Result<RestoreBlindOverwritesDryRunDto> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project '${projectId}' was not found.`);
  }
  const { candidates } = loadCandidates(deps, projectId);
  return ok({
    mode: 'dry_run',
    candidateCount: candidates.length,
    candidates,
  });
}

export function applyRestoreBlindOverwrittenReviews(
  deps: RestoreBlindOverwritesDeps,
  projectId: string
): Result<RestoreBlindOverwritesApplyDto> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project '${projectId}' was not found.`);
  }
  const { allCoding, candidates } = loadCandidates(deps, projectId);
  const codingById = new Map(allCoding.map((c) => [c.id, c]));
  const nowIso = deps.clock.nowIso();
  const restored: RestoreBlindOverwritesAppliedItem[] = [];

  for (const candidate of candidates) {
    const sourceRow = codingById.get(candidate.fullCodingId);
    if (!sourceRow) continue;

    const existingFull = deps.coding.getCurrentByRecordId(
      projectId,
      candidate.recordId,
      'HUMAN',
      'FULL_REVIEW'
    );
    if (
      existingFull &&
      (existingFull.status === 'VALID' || existingFull.status === 'VALID_WITH_FLAGS')
    ) {
      continue;
    }

    const newId = generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
    const restoredRow: CodingRecordEntity = {
      ...sourceRow,
      id: newId,
      codingRole: 'FULL_REVIEW',
      studyStatus: sourceRow.studyStatus ?? 'VERIFIED',
      supersededBy: null,
      createdAt: nowIso,
    };

    if (existingFull) {
      deps.coding.supersedeRecord(projectId, existingFull.id, restoredRow);
    } else {
      deps.coding.insertCodingRecord(projectId, restoredRow);
    }

    deps.auditEvents.insertProjectScoped(projectId, {
      id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
      eventType: 'CODING_HUMAN_RESTORED_FROM_BLIND_OVERWRITE',
      entityType: 'CODING_RECORD',
      entityId: restoredRow.id,
      payloadJson: JSON.stringify({
        recordId: candidate.recordId,
        restoredFromCodingId: candidate.fullCodingId,
        restoredFromCreatedAt: candidate.fullCodingCreatedAt,
        blindCodingId: candidate.blindCodingId,
        newCodingId: restoredRow.id,
        status: restoredRow.status,
        codingRole: 'FULL_REVIEW',
        supersededIncompleteFullCodingId: existingFull?.id ?? null,
      }),
      createdAt: nowIso,
    });

    restored.push({
      recordId: candidate.recordId,
      restoredFromCodingId: candidate.fullCodingId,
      blindCodingId: candidate.blindCodingId,
      newCodingId: restoredRow.id,
    });
  }

  return ok({
    mode: 'apply',
    restoredCount: restored.length,
    restored,
  });
}
