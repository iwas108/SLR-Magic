import {
  computeEffectiveScreeningStatus,
  extractStageCriteriaCodes,
  validateHumanStage1DecisionInput,
  validateHumanStage2DecisionInput,
  validateHumanStage3DecisionInput,
} from '@/domain/screening/effective-status';
import type {
  EffectiveScreeningStatus,
  HumanDecision,
} from '@/domain/screening/types';
import { extractStage3ValidationSpec } from '@/domain/screening/stage3-validator';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import { findReferenceDecisionForStage, normalizeDecision } from '@/domain/screening/review-reference-helper';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import { loadStage3_4PilotSample } from './pilot-sample-use-cases';
import { mirrorHumanScreeningToHitl } from './hitl-sync-bridge';
import {
  hasStage3QaScoreChange,
  isStage3PilotBlindPending,
} from './review-qa-helpers';
import type {
  RecordHumanStage1DecisionInput, RecordHumanStage3DecisionInput,
  ReviewQueueFilter, ReviewQueueSort, ScreeningUseCaseDeps, Stage1ReviewWorkbenchDto,
} from './screening-dto';

export { findReferenceDecisionForStage, normalizeDecision, isStage3PilotBlindPending };

function nextId(deps: ScreeningUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function getStage1ReviewWorkbench(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  options?: {
    readonly stage?: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
    readonly filter?: ReviewQueueFilter;
    readonly subFilter?: string;
    readonly query?: string;
    readonly sort?: ReviewQueueSort;
    readonly limit?: number;
    readonly cursor?: string;
    readonly targetRecordId?: string;
    readonly protocolVersionId?: string;
  }
): Result<Stage1ReviewWorkbenchDto> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }

  const allProtocols = deps.protocols.listByProject(projectId);
  const activeProtocol = selectActiveProtocolVersion(allProtocols, options?.protocolVersionId);
  const activeProtocolVersionId = activeProtocol?.id ?? '';
  const stage = options?.stage ?? 'STAGE_1';

  const s1SourcePvId = resolveStageSourceVersion(deps.protocols, projectId, activeProtocolVersionId, 'STAGE_1').sourceVersionId;
  const s2SourcePvId = resolveStageSourceVersion(deps.protocols, projectId, activeProtocolVersionId, 'STAGE_2').sourceVersionId;
  const s3SourcePvId = resolveStageSourceVersion(deps.protocols, projectId, activeProtocolVersionId, 'STAGE_3').sourceVersionId;

  const pilot = deps.validation ? loadStage3_4PilotSample(deps, projectId) : null;
  const isPilotFilter = options?.filter === 'PILOT_SAMPLE';

  const pageResult = deps.screening.getReviewQueuePage(projectId, {
    stage,
    protocolVersionId: activeProtocolVersionId,
    s1SourcePvId,
    s2SourcePvId,
    s3SourcePvId,
    filter: options?.filter ?? 'ALL_SCREENED',
    subFilter: options?.subFilter,
    query: options?.query,
    sort: options?.sort ?? 'NEEDS_HUMAN_FIRST',
    limit: isPilotFilter ? 500 : (options?.limit ?? 100),
    cursor: options?.cursor,
    targetRecordId: options?.targetRecordId,
    recordIds: isPilotFilter ? (pilot ? pilot.recordIds : []) : undefined,
  });

  const humanDecisions = deps.screening.listHumanDecisions(projectId, stage);
  const includeRepeatOverlay = options?.filter !== undefined;
  const pilotCount = pilot ? pilot.recordIds.length : 0;
  const counts = {
    ...(includeRepeatOverlay
      ? pageResult.counts
      : { ...pageResult.counts, repeatDisagreementCount: undefined }),
    pilotSampleCount: pilotCount,
  };
  let items = pageResult.items.map((it) => ({
    ...it,
    disagreesWithRepeat: includeRepeatOverlay ? it.disagreesWithRepeat : undefined,
    repeatDecision: includeRepeatOverlay ? it.repeatDecision : undefined,
    repeatPrimaryCode: includeRepeatOverlay ? it.repeatPrimaryCode : undefined,
    pilotBlindPending:
      stage === 'STAGE_3'
        ? isStage3PilotBlindPending(pilot, it.record.id, humanDecisions, activeProtocolVersionId)
        : false,
  }));

  let pageMeta = pageResult.page;
  if (options?.filter === 'PILOT_SAMPLE' && pilot) {
    const itemsByRecordId = new Map(items.map((it) => [it.record.id, it]));
    items = pilot.recordIds
      .map((id) => itemsByRecordId.get(id))
      .filter((it): it is (typeof items)[number] => Boolean(it));
    pageMeta = {
      ...pageMeta,
      totalFiltered: items.length,
      nextCursor: null,
      prevCursor: null,
    };
  }

  return ok({
    stage,
    counts,
    items,
    page: pageMeta,
    recentHumanDecisions: [...humanDecisions].reverse().slice(0, 20),
    activeProtocolVersionId,
    activeProtocolSemver: activeProtocol ? `v${activeProtocol.semver}` : undefined,
    availableProtocols: allProtocols.map((p) => ({
      id: p.id,
      semver: p.semver,
      versionNumber: p.versionNumber,
      status: p.status,
    })),
    pilotRecordIds: pilot ? pilot.recordIds : undefined,
  });
}

export function submitHumanStage1Decision(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  input: RecordHumanStage1DecisionInput
): Result<{ readonly humanDecision: HumanDecision; readonly effectiveStatus: EffectiveScreeningStatus }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const record = deps.identification.findRecordById(projectId, input.recordId);
  if (!record) return err('NOT_FOUND', `Record not found (id: ${input.recordId}).`);

  const stage = input.stage ?? 'STAGE_1';
  const activeProtocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), input.protocolVersionId);
  const allowedCodes = extractStageCriteriaCodes(activeProtocol?.criteria, stage);
  const params = {
    decision: input.decision,
    exclusionCodes: input.exclusionCodes,
    ...(allowedCodes ? { allowedCodes } : {}),
    mode: input.mode,
    rationale: input.rationale,
  };
  const validated = stage === 'STAGE_2'
    ? validateHumanStage2DecisionInput(params)
    : validateHumanStage1DecisionInput(params);
  if (!validated.ok) return validated;

  const nowIso = deps.clock.nowIso();
  const humanDecision: HumanDecision = {
    id: nextId(deps), projectId, recordId: record.id, stage,
    mode: validated.value.mode, sampleId: null,
    decision: validated.value.decision, primaryCode: validated.value.primaryCode,
    allCodes: validated.value.allCodes,
    qaScoresJson: null, qaTotal: null, qaBand: null,
    rationale: validated.value.rationale,
    protocolVersionId: input.protocolVersionId ?? null,
    createdAt: nowIso,
  };

  const activePvId = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), input.protocolVersionId)?.id ?? '';
  const stageSourcePvId = activePvId ? resolveStageSourceVersion(deps.protocols, projectId, activePvId, stage).sourceVersionId : '';
  const stageResults = stageSourcePvId
    ? deps.screening.listStageResults(projectId, stage, stageSourcePvId).filter((r) => r.recordId === record.id)
    : [];
  const latestStageResult = stageResults[stageResults.length - 1] ?? null;

  deps.screening.insertHumanDecision(projectId, humanDecision);
  mirrorHumanScreeningToHitl(deps, projectId, humanDecision, input.protocolVersionId, latestStageResult);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: 'HUMAN_SCREENING_DECISION_RECORDED',
    entityType: 'record',
    entityId: record.id,
    payloadJson: JSON.stringify({
      stage, mode: humanDecision.mode, decision: humanDecision.decision,
      primaryCode: humanDecision.primaryCode, allCodes: humanDecision.allCodes,
    }),
    createdAt: nowIso,
  });

  const humanDecisions = deps.screening
    .listHumanDecisions(projectId, stage)
    .filter((h) => h.recordId === record.id);
  return ok({
    humanDecision,
    effectiveStatus: computeEffectiveScreeningStatus({ recordId: record.id, stageResults, humanDecisions }),
  });
}

export function submitHumanStage3Decision(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  input: RecordHumanStage3DecisionInput
): Result<{ readonly humanDecision: HumanDecision; readonly effectiveStatus: EffectiveScreeningStatus }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const record = deps.identification.findRecordById(projectId, input.recordId);
  if (!record) return err('NOT_FOUND', `Record not found (id: ${input.recordId}).`);

  const selectedPvId = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), input.protocolVersionId)?.id ?? '';
  const s3SourcePvId = selectedPvId ? resolveStageSourceVersion(deps.protocols, projectId, selectedPvId, 'STAGE_3').sourceVersionId : '';
  const allStageResults = s3SourcePvId ? deps.screening.listStageResults(projectId, 'STAGE_3', s3SourcePvId) : [];
  const recordResults = allStageResults.filter((r) => r.recordId === record.id);
  const stageResult = recordResults[recordResults.length - 1];
  const run = stageResult ? deps.screening.findRunById(projectId, stageResult.runId) : null;
  const targetPvId = input.protocolVersionId ?? run?.protocolVersionId ?? selectedPvId;
  if (!stageResult && !targetPvId) {
    return err('NOT_FOUND', `Stage 3 result not found for record (id: ${record.id}).`);
  }
  const protocol = deps.protocols.findById(projectId, targetPvId);
  if (!protocol) return err('NOT_FOUND', `Protocol version not found (id: ${targetPvId}).`);
  const qaThresholds = protocol.qaThresholds;
  if (!qaThresholds) return err('NOT_FOUND', `QA thresholds missing from protocol version v${protocol.semver}.`);

  const { itemKeys, allowedScoresByKey } = extractStage3ValidationSpec(protocol.schemas.stage3);
  const validated = validateHumanStage3DecisionInput({
    qaScores: input.qaScores,
    qaThresholds,
    itemKeys,
    allowedScoresByKey,
    mode: input.mode,
    rationale: input.rationale,
  });
  if (!validated.ok) return validated;

  const hasScoreChange = hasStage3QaScoreChange(stageResult, itemKeys, validated.value.qaScores);

  const pilot = deps.validation ? loadStage3_4PilotSample(deps, projectId) : null;
  const inPilot = pilot?.recordIds.includes(record.id) ?? false;
  const pilotedPvId = targetPvId;
  const allStage3Human = deps.screening.listHumanDecisions(projectId, 'STAGE_3');
  const isBlind = isStage3PilotBlindPending(pilot, record.id, allStage3Human, pilotedPvId);
  const sampleId = inPilot && pilot ? pilot.sample.id : null;

  if (stageResult && !isBlind && hasScoreChange && validated.value.rationale.trim().length === 0) {
    return err(
      'VALIDATION_ERROR',
      'A rationale note is required when modifying quality appraisal scores.'
    );
  }

  const nowIso = deps.clock.nowIso();

  const humanDecision: HumanDecision = {
    id: nextId(deps), projectId, recordId: record.id, stage: 'STAGE_3',
    mode: validated.value.mode, sampleId, decision: null, primaryCode: null,
    allCodes: [], qaScoresJson: validated.value.qaScoresJson,
    qaTotal: validated.value.qaTotal, qaBand: validated.value.qaBand,
    rationale: validated.value.rationale,
    protocolVersionId: targetPvId || null,
    createdAt: nowIso,
  };

  deps.screening.insertHumanDecision(projectId, humanDecision);
  mirrorHumanScreeningToHitl(deps, projectId, humanDecision, targetPvId, stageResult ?? null);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps), eventType: 'HUMAN_QA_DECISION_RECORDED', entityType: 'record', entityId: record.id,
    payloadJson: JSON.stringify({ decisionId: humanDecision.id, stage: 'STAGE_3', mode: humanDecision.mode, qaTotal: humanDecision.qaTotal, qaBand: humanDecision.qaBand, blind: isBlind }),
    createdAt: nowIso,
  });

  const humanDecisions = deps.screening.listHumanDecisions(projectId, 'STAGE_3').filter((h) => h.recordId === record.id);
  return ok({
    humanDecision,
    effectiveStatus: computeEffectiveScreeningStatus({ recordId: record.id, stageResults: recordResults, humanDecisions }),
  });
}
