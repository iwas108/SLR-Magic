import type { CanonicalRecord } from './types';
import type { HumanDecision } from '../screening/types';
import { err, ok, type Result } from '../shared/result';

export interface ValidateStudyCompanionLinkInput {
  readonly companionRecord: Pick<
    CanonicalRecord,
    'id' | 'projectId' | 'canonicalIntoId' | 'primaryStudyRecordId'
  > | null | undefined;
  readonly primaryRecord: Pick<
    CanonicalRecord,
    'id' | 'projectId' | 'canonicalIntoId' | 'primaryStudyRecordId'
  > | null | undefined;
  readonly companionHumanS2?: Pick<HumanDecision, 'decision'> | null;
  readonly primaryHumanS2?: Pick<HumanDecision, 'decision'> | null;
  readonly existingCompanionIdsOfRecord?: readonly string[];
  readonly isPilotLocked?: boolean;
  readonly isCompanionInPilot?: boolean;
}

export function validateStudyCompanionLink(
  input: ValidateStudyCompanionLinkInput
): Result<void> {
  const { companionRecord, primaryRecord } = input;
  if (!companionRecord || !primaryRecord) {
    return err('VALIDATION_ERROR', 'Both companion and primary records must be provided.');
  }

  if (companionRecord.id === primaryRecord.id) {
    return err('VALIDATION_ERROR', 'Cannot link a study to itself.');
  }

  if (companionRecord.projectId !== primaryRecord.projectId) {
    return err('VALIDATION_ERROR', 'Both records must belong to the same project.');
  }

  if (companionRecord.canonicalIntoId !== null || primaryRecord.canonicalIntoId !== null) {
    return err('VALIDATION_ERROR', 'Only canonical records can be grouped.');
  }

  if (
    primaryRecord.primaryStudyRecordId !== null &&
    primaryRecord.primaryStudyRecordId !== undefined
  ) {
    return err(
      'VALIDATION_ERROR',
      'Target primary record is itself a companion report. Chaining is not permitted.'
    );
  }

  if (
    input.existingCompanionIdsOfRecord &&
    input.existingCompanionIdsOfRecord.length > 0
  ) {
    return err(
      'VALIDATION_ERROR',
      'Record already has companion reports linked to it. It cannot be linked as a companion.'
    );
  }

  if (input.companionHumanS2?.decision !== 'INCLUDE') {
    return err(
      'VALIDATION_ERROR',
      'Companion report must have a confirmed human Stage 2 INCLUDE decision.'
    );
  }

  if (input.primaryHumanS2?.decision !== 'INCLUDE') {
    return err(
      'VALIDATION_ERROR',
      'Primary study report must have a confirmed human Stage 2 INCLUDE decision.'
    );
  }

  if (input.isPilotLocked && input.isCompanionInPilot) {
    return err(
      'CONFLICT',
      'Cannot link companion report: record belongs to a locked Stage 3/4 pilot sample.'
    );
  }

  return ok(undefined);
}

export function isPrimaryStudyReport(
  record: Pick<CanonicalRecord, 'primaryStudyRecordId'>
): boolean {
  return record.primaryStudyRecordId === null || record.primaryStudyRecordId === undefined;
}

export interface StudyGroupingDetailDto {
  readonly record: CanonicalRecord;
  readonly isCompanion: boolean;
  readonly primaryRecord: CanonicalRecord | null;
  readonly companionRecords: readonly CanonicalRecord[];
  readonly candidatePrimaryRecords: readonly CanonicalRecord[];
  readonly hasPreExistingStage3Or4Results: boolean;
  readonly isInPilotSample: boolean;
  readonly isPilotLocked: boolean;
  readonly candidatePilotSampleIds?: readonly string[];
}
