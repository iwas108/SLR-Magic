import {
  extractStageCriteriaCodes,
  validateHumanStage1DecisionInput,
  validateHumanStage2DecisionInput,
} from '@/domain/screening/effective-status';
import { mirrorHumanScreeningToHitl } from './hitl-sync-bridge';
import type { HumanDecision, HumanDecisionMode } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import {
  drawSeededRandomSample,
  filterPopulationForSample,
  resolveSampleDefaultStage,
} from '@/domain/validation/sampling';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import type {
  SampleMemberRecord,
  SampleRecord,
} from '@/domain/validation/types';
import type {
  ClassifyV1DisagreementInput,
  DrawAuditSampleInput,
  PromoteAuditIncludeInput,
  SubmitSampleBlindDecisionInput,
  ValidationUseCaseDeps,
} from './validation-dto';
import { buildStageStatusMaps } from './validation-workbench-helper';

function generateId(deps: ValidationUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function drawAuditSample(
  deps: ValidationUseCaseDeps,
  input: DrawAuditSampleInput
): Result<{
  readonly sample: SampleRecord;
  readonly members: readonly SampleMemberRecord[];
}> {
  if (!deps.projects.findById(input.projectId)) {
    return err('NOT_FOUND', `Project '${input.projectId}' was not found.`);
  }
  const stage = input.stage ?? resolveSampleDefaultStage(input.sampleType);
  const activePvId = selectActiveProtocolVersion(deps.protocols.listByProject(input.projectId))?.id ?? '';
  const statusMaps = buildStageStatusMaps({
    records: deps.identification.listRecords(input.projectId),
    stage1Results: deps.screening.listStageResults(input.projectId, 'STAGE_1', activePvId),
    stage2Results: deps.screening.listStageResults(input.projectId, 'STAGE_2', activePvId),
    stage1Human: deps.screening.listHumanDecisions(input.projectId, 'STAGE_1'),
    stage2Human: deps.screening.listHumanDecisions(input.projectId, 'STAGE_2'),
  });

  const populationRecordIds = filterPopulationForSample(
    input.sampleType,
    stage,
    statusMaps.candidates
  );

  const drawn = drawSeededRandomSample({
    populationRecordIds,
    targetSize: input.targetSize,
    seed: input.seed,
  });
  if (!drawn.ok) return drawn;

  const nowIso = deps.clock.nowIso();
  const sampleId = generateId(deps);
  const sample: SampleRecord = {
    id: sampleId,
    projectId: input.projectId,
    sampleType: input.sampleType,
    stage,
    seed: drawn.value.seed,
    targetSize: drawn.value.targetSize,
    populationSize: drawn.value.populationSize,
    createdAt: nowIso,
  };

  const members: SampleMemberRecord[] = drawn.value.selectedRecordIds.map(
    (recordId, idx) => ({
      id: generateId(deps),
      projectId: input.projectId,
      sampleId,
      recordId,
      sampleOrder: idx + 1,
      createdAt: nowIso,
    })
  );

  deps.validation.insertSampleWithMembers(input.projectId, sample, members);
  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: generateId(deps),
    eventType: 'SAMPLE_DRAWN',
    entityType: 'sample',
    entityId: sample.id,
    payloadJson: JSON.stringify({
      sampleType: sample.sampleType,
      stage: sample.stage,
      seed: sample.seed,
      targetSize: sample.targetSize,
      populationSize: sample.populationSize,
    }),
    createdAt: nowIso,
  });

  return ok({ sample, members });
}

export function submitSampleBlindDecision(
  deps: ValidationUseCaseDeps,
  input: SubmitSampleBlindDecisionInput
): Result<HumanDecision> {
  const sample = deps.validation.findSampleById(
    input.projectId,
    input.sampleId
  );
  if (!sample) {
    return err('NOT_FOUND', `Sample '${input.sampleId}' was not found.`);
  }
  const members = deps.validation.listSampleMembers(
    input.projectId,
    sample.id
  );
  if (!members.some((m) => m.recordId === input.recordId)) {
    return err(
      'VALIDATION_ERROR',
      `Record '${input.recordId}' is not a member of sample '${sample.id}'.`
    );
  }

  const mode: HumanDecisionMode = sample.sampleType === 'INTRA_RATER' ? 'INTRA_RATER' : 'BLIND_AUDIT';
  const stage: 'STAGE_1' | 'STAGE_2' = sample.stage === 'STAGE_2' ? 'STAGE_2' : 'STAGE_1';
  const activePv = selectActiveProtocolVersion(deps.protocols.listByProject(input.projectId));
  const activePvId = activePv?.id ?? null;
  const allowedCodes = extractStageCriteriaCodes(activePv?.criteria, stage);

  const validated = stage === 'STAGE_2'
    ? validateHumanStage2DecisionInput({ decision: input.decision, exclusionCodes: input.exclusionCodes ?? [], allowedCodes, mode, rationale: input.rationale })
    : validateHumanStage1DecisionInput({ decision: input.decision, exclusionCodes: input.exclusionCodes ?? [], allowedCodes, mode, rationale: input.rationale });
  if (!validated.ok) return validated;

  const nowIso = deps.clock.nowIso();
  const decisionRow: HumanDecision = {
    id: generateId(deps),
    projectId: input.projectId,
    recordId: input.recordId,
    stage,
    mode: validated.value.mode,
    sampleId: sample.id,
    decision: validated.value.decision,
    primaryCode: validated.value.primaryCode,
    allCodes: validated.value.allCodes,
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: validated.value.rationale,
    protocolVersionId: activePvId || null,
    createdAt: nowIso,
  };

  deps.screening.insertHumanDecision(input.projectId, decisionRow);
  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: generateId(deps),
    eventType: 'SAMPLE_BLIND_DECISION_RECORDED',
    entityType: 'human_decision',
    entityId: decisionRow.id,
    payloadJson: JSON.stringify({
      sampleId: sample.id,
      recordId: input.recordId,
      stage,
      mode,
      decision: decisionRow.decision,
      primaryCode: decisionRow.primaryCode,
    }),
    createdAt: nowIso,
  });

  return ok(decisionRow);
}

export function classifyV1Disagreement(
  deps: ValidationUseCaseDeps,
  input: ClassifyV1DisagreementInput
): Result<{ readonly id: string }> {
  const existing = deps.identification
    .listReferenceDecisionsByRecordId(input.projectId, input.recordId)
    .find((r) => r.stage === input.stage);
  if (!existing) {
    return err(
      'NOT_FOUND',
      `Reference decision for record '${input.recordId}' at '${input.stage}' was not found.`
    );
  }

  const nowIso = deps.clock.nowIso();
  const newId = generateId(deps);
  const disagreementLabel =
    input.disagreementLabel !== undefined
      ? input.disagreementLabel
      : (existing.disagreementLabel ?? null);
  const notes =
    input.notes !== undefined ? input.notes.trim() : existing.notes;

  deps.identification.insertReferenceDecisions(input.projectId, [
    {
      id: newId,
      projectId: input.projectId,
      recordId: input.recordId,
      sourceLabel: existing.sourceLabel,
      stage: existing.stage,
      decision: existing.decision,
      exclusionCode: existing.exclusionCode,
      disagreementLabel,
      notes,
      createdAt: nowIso,
    },
  ]);

  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: generateId(deps),
    eventType: 'V1_DISAGREEMENT_CLASSIFIED',
    entityType: 'reference_decision',
    entityId: newId,
    payloadJson: JSON.stringify({
      recordId: input.recordId,
      stage: input.stage,
      disagreementLabel,
      notes,
    }),
    createdAt: nowIso,
  });

  return ok({ id: newId });
}

export function promoteAuditIncludeToHumanOverride(
  deps: ValidationUseCaseDeps,
  input: PromoteAuditIncludeInput
): Result<HumanDecision> {
  const project = deps.projects.findById(input.projectId);
  if (!project) return err('NOT_FOUND', `Project '${input.projectId}' was not found.`);
  const record = deps.identification.findRecordById(input.projectId, input.recordId);
  if (!record) return err('NOT_FOUND', `Record '${input.recordId}' was not found.`);

  const stage = input.stage ?? 'STAGE_1';
  const existing = deps.screening
    .listHumanDecisions(input.projectId, stage)
    .find(
      (h) =>
        h.recordId === input.recordId &&
        h.mode === 'STANDARD' &&
        h.decision === 'INCLUDE' &&
        (!input.sampleId || h.sampleId === null || h.sampleId === input.sampleId)
    );
  if (existing) {
    return ok(existing);
  }

  const validated = stage === 'STAGE_2'
    ? validateHumanStage2DecisionInput({
        decision: 'INCLUDE', exclusionCodes: [], mode: 'STANDARD',
        rationale: input.rationale ?? 'Promoted from exclusion audit sample (discovered false negative)',
      })
    : validateHumanStage1DecisionInput({
        decision: 'INCLUDE', exclusionCodes: [], mode: 'STANDARD',
        rationale: input.rationale ?? 'Promoted from exclusion audit sample (discovered false negative)',
      });
  if (!validated.ok) return validated;

  const nowIso = deps.clock.nowIso();
  const activePv = selectActiveProtocolVersion(deps.protocols.listByProject(input.projectId));
  const humanDecision: HumanDecision = {
    id: generateId(deps), projectId: input.projectId, recordId: input.recordId, stage,
    mode: 'STANDARD', sampleId: null, decision: 'INCLUDE', primaryCode: null, allCodes: [],
    qaScoresJson: null, qaTotal: null, qaBand: null, rationale: validated.value.rationale,
    protocolVersionId: activePv?.id ?? null, createdAt: nowIso,
  };

  deps.screening.insertHumanDecision(input.projectId, humanDecision);
  mirrorHumanScreeningToHitl(deps, input.projectId, humanDecision, activePv?.id ?? null);
  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: generateId(deps), eventType: 'HUMAN_SCREENING_DECISION_RECORDED',
    entityType: 'record', entityId: input.recordId,
    payloadJson: JSON.stringify({ stage, mode: 'STANDARD', decision: humanDecision.decision, promotedFromAudit: true, sampleId: input.sampleId ?? null }),
    createdAt: nowIso,
  });

  return ok(humanDecision);
}
