import {
  validateStudyCompanionLink,
  type StudyGroupingDetailDto,
} from '@/domain/identification/study-grouping';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AuditEventRepositoryPort,
  ClockPort,
  IdentificationRepositoryPort,
  ScreeningRepositoryPort,
  ValidationRepositoryPort,
} from '../ports';
import { loadStage3_4PilotSample } from './pilot-sample-use-cases';

export interface StudyGroupingDeps {
  readonly clock: ClockPort;
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly auditEvents?: AuditEventRepositoryPort;
  readonly validation?: ValidationRepositoryPort;
  readonly coding?: {
    listByRecord?(projectId: string, recordId: string): unknown[];
    listAll?(projectId: string): Array<{ recordId: string }>;
  };
}

export interface LinkCompanionInput {
  readonly recordId: string;
  readonly primaryStudyRecordId: string;
  readonly note: string;
  readonly confirmRemoveFromPilot?: boolean;
}

export type { StudyGroupingDetailDto };

function nextId(clock: ClockPort): string {
  return generateUlid(clock.nowMs(), clock.randomBytes(10));
}

export function linkCompanionStudyRecord(
  deps: StudyGroupingDeps,
  projectId: string,
  params: LinkCompanionInput
): Result<{ companionRecordId: string; primaryStudyRecordId: string }> {
  const trimmedNote = (params.note ?? '').trim();
  if (!trimmedNote) {
    return err('VALIDATION_ERROR', 'A rationale note is required to link a companion report.');
  }

  const companion = deps.identification.findRecordById(projectId, params.recordId);
  const primary = deps.identification.findRecordById(projectId, params.primaryStudyRecordId);
  if (!companion || !primary) {
    return err('VALIDATION_ERROR', 'Both companion and primary records must be provided.');
  }

  const s2Hds = deps.screening.listHumanDecisions(projectId, 'STAGE_2');
  const compHd = s2Hds
    .filter((h) => h.recordId === companion.id && h.mode === 'STANDARD' && h.decision !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const primHd = s2Hds
    .filter((h) => h.recordId === primary.id && h.mode === 'STANDARD' && h.decision !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

  const existingCompanionsOfComp = deps.identification.listCompanionRecords(projectId, companion.id);

  const pilot = deps.validation
    ? loadStage3_4PilotSample(
        { validation: deps.validation, screening: deps.screening },
        projectId
      )
    : null;
  const isCompanionInPilot = Boolean(pilot && pilot.recordIds.includes(companion.id));
  const isPilotLocked = Boolean(pilot?.isLocked);

  if (isCompanionInPilot && !isPilotLocked && !params.confirmRemoveFromPilot) {
    return err(
      'CONFLICT',
      'Record belongs to the active Stage 3 & 4 pilot sample. Linking as a companion will remove it from the pilot sample. Confirmation is required.'
    );
  }

  const validationRes = validateStudyCompanionLink({
    companionRecord: companion,
    primaryRecord: primary,
    companionHumanS2: compHd,
    primaryHumanS2: primHd,
    existingCompanionIdsOfRecord: existingCompanionsOfComp.map((c) => c.id),
    isPilotLocked,
    isCompanionInPilot,
  });

  if (!validationRes.ok) return validationRes;

  if (isCompanionInPilot && !isPilotLocked && pilot && deps.validation?.removeMemberFromSample) {
    deps.validation.removeMemberFromSample(projectId, pilot.sample.id, companion.id);
  }

  const nowIso = deps.clock.nowIso();
  deps.identification.updatePrimaryStudyRecordId(projectId, companion.id, primary.id, nowIso);

  if (deps.auditEvents) {
    deps.auditEvents.insertProjectScoped(projectId, {
      id: nextId(deps.clock),
      eventType: 'STUDY_COMPANION_LINKED',
      entityType: 'record',
      entityId: companion.id,
      payloadJson: JSON.stringify({
        recordId: companion.id,
        primaryStudyRecordId: primary.id,
        note: trimmedNote,
      }),
      createdAt: nowIso,
    });
  }

  return ok({ companionRecordId: companion.id, primaryStudyRecordId: primary.id });
}

export function unlinkCompanionStudyRecord(
  deps: StudyGroupingDeps,
  projectId: string,
  params: { recordId: string }
): Result<{ recordId: string }> {
  const record = deps.identification.findRecordById(projectId, params.recordId);
  if (!record) {
    return err('NOT_FOUND', 'Record not found.');
  }

  if (record.primaryStudyRecordId === null || record.primaryStudyRecordId === undefined) {
    return err('VALIDATION_ERROR', 'Record is not currently linked as a companion.');
  }

  const prevPrimaryId = record.primaryStudyRecordId;
  const nowIso = deps.clock.nowIso();
  deps.identification.updatePrimaryStudyRecordId(projectId, record.id, null, nowIso);

  if (deps.auditEvents) {
    deps.auditEvents.insertProjectScoped(projectId, {
      id: nextId(deps.clock),
      eventType: 'STUDY_COMPANION_UNLINKED',
      entityType: 'record',
      entityId: record.id,
      payloadJson: JSON.stringify({
        recordId: record.id,
        previousPrimaryStudyRecordId: prevPrimaryId,
      }),
      createdAt: nowIso,
    });
  }

  return ok({ recordId: record.id });
}

export function getStudyGroupingDetail(
  deps: StudyGroupingDeps,
  projectId: string,
  recordId: string
): Result<StudyGroupingDetailDto> {
  const record = deps.identification.findRecordById(projectId, recordId);
  if (!record) {
    return err('NOT_FOUND', 'Record not found.');
  }

  const isCompanion = Boolean(record.primaryStudyRecordId);
  const primaryRecord = record.primaryStudyRecordId
    ? deps.identification.findRecordById(projectId, record.primaryStudyRecordId)
    : null;
  const companionRecords = deps.identification.listCompanionRecords(projectId, record.id);

  // Check pre-existing Stage 3 and Stage 4 results on this record
  const s3Results = deps.screening.listAllStageResultsAcrossVersions(projectId, 'STAGE_3');
  const s3Human = deps.screening.listHumanDecisions(projectId, 'STAGE_3');
  const hasS3 = s3Results.some((r) => r.recordId === record.id) || s3Human.some((h) => h.recordId === record.id);
  const hasS4 = Boolean(
    deps.coding?.listByRecord
      ? deps.coding.listByRecord(projectId, record.id).length > 0
      : deps.coding?.listAll
      ? deps.coding.listAll(projectId).some((c) => c.recordId === record.id)
      : false
  );
  const hasPreExistingStage3Or4Results = hasS3 || hasS4;

  // Check pilot sample
  const pilot = deps.validation
    ? loadStage3_4PilotSample(
        { validation: deps.validation, screening: deps.screening },
        projectId
      )
    : null;
  const isInPilotSample = Boolean(pilot && pilot.recordIds.includes(record.id));
  const isPilotLocked = Boolean(pilot?.isLocked);

  // Candidate primary records: latest Stage 2 decision must be INCLUDE, canonical, not this record, not a companion
  const allRecords = deps.identification.listRecords(projectId);
  const s2Hds = deps.screening.listHumanDecisions(projectId, 'STAGE_2');
  const latestS2ByRecord = new Map<string, typeof s2Hds[number]>();
  for (const h of s2Hds) {
    if (h.mode !== 'STANDARD' || h.decision === null) continue;
    const prev = latestS2ByRecord.get(h.recordId);
    if (!prev || h.createdAt.localeCompare(prev.createdAt) > 0) {
      latestS2ByRecord.set(h.recordId, h);
    }
  }
  const s2IncludedIds = new Set(
    Array.from(latestS2ByRecord.values())
      .filter((h) => h.decision === 'INCLUDE')
      .map((h) => h.recordId)
  );

  const candidatePrimaryRecords = allRecords.filter((r) => {
    if (r.id === record.id) return false;
    if (r.canonicalIntoId !== null) return false;
    if (r.primaryStudyRecordId !== null && r.primaryStudyRecordId !== undefined) return false;
    return s2IncludedIds.has(r.id);
  });

  const pilotSet = new Set(pilot?.recordIds ?? []);
  const candidatePilotSampleIds = candidatePrimaryRecords
    .filter((r) => pilotSet.has(r.id))
    .map((r) => r.id);

  return ok({
    record,
    isCompanion,
    primaryRecord,
    companionRecords,
    candidatePrimaryRecords,
    hasPreExistingStage3Or4Results,
    isInPilotSample,
    isPilotLocked,
    candidatePilotSampleIds,
  });
}
