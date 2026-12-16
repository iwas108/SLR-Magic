import { err, ok, type Result } from '@/domain/shared/result';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import type { StageResult } from '@/domain/screening/types';
import type { ValidationUseCaseDeps, ValidationWorkbenchDto } from './validation-dto';
import { computeBothAuditReports } from './validation-audit-report-helper';
import {
  buildSelectedSampleDetails,
  buildStageStatusMaps,
  buildV1ComparisonForStage,
  computeAiVsHumanAgreement,
  computeIntraRaterAgreement,
  computeRepeatRunAgreement,
} from './validation-workbench-helper';
import {
  buildBenchmarkRecallForWorkbench,
  buildStage2PilotAndRepilotReports,
} from './validation-pilot-and-benchmark-helper';
import { computeCodingCheckReport, type CodingCheckPairInput } from '@/domain/validation/coding-check';
import type { CodingCheckReport, SampleRecord } from '@/domain/validation/types';
import { isBlindCoreCodingRole, type CodingRecordEntity } from '@/domain/coding/types';
import { isEdgeDtCodebook } from '@/domain/coding/generic-consistency-dsl';
import type { CodebookDef } from '@/domain/coding/validate';

export {
  drawAuditSample,
  submitSampleBlindDecision,
  classifyV1Disagreement,
  promoteAuditIncludeToHumanOverride,
} from './validation-actions-use-cases';
import { drawStage2Pilot, getStage2PilotEligibility } from './stage2-pilot-helper';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
export { drawStage2Pilot, getStage2PilotEligibility };
export { getModelVsHumanReport, generateModelVsHumanCsv } from './validation-model-vs-human-use-cases';
import { computeStage3PilotAgreement } from './stage3-agreement-use-cases';
import { loadStage3_4PilotSample } from './pilot-sample-use-cases';
import { computeStage34PilotProgress } from './stage34-pilot-progress-helper';
import {
  drawIndependentCoreSample,
  exportIndependentCoreAgreementCsv,
  loadIndependentCoreCheckState,
} from './independent-core-use-cases';
import { replaceIneligibleIndependentCoreDraws } from './independent-core-replacement-use-case';
import { supersedeIndependentCoreSample } from './independent-core-supersession';
export {
  drawIndependentCoreSample,
  exportIndependentCoreAgreementCsv,
  replaceIneligibleIndependentCoreDraws,
  supersedeIndependentCoreSample,
};

export function getValidationWorkbench(
  deps: ValidationUseCaseDeps,
  projectId: string,
  selectedSampleId?: string | null
): Result<ValidationWorkbenchDto> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project '${projectId}' was not found.`);
  }

  const listMeta = (deps.identification.listRecordMetadata ?? deps.identification.listRecords).bind(deps.identification);
  const records = listMeta(projectId);
  const protocols = deps.protocols.listByProject(projectId);
  const activeProto = selectActiveProtocolVersion(protocols);
  const activePvId = activeProto?.id ?? '';
  const s1SourceId = resolveStageSourceVersion(deps.protocols, projectId, activePvId, 'STAGE_1').sourceVersionId;
  const s2SourceId = resolveStageSourceVersion(deps.protocols, projectId, activePvId, 'STAGE_2').sourceVersionId;
  const listSummary = deps.screening.listStageResultsSummary ?? deps.screening.listStageResults;
  const stage1Results = listSummary.call(deps.screening, projectId, 'STAGE_1', s1SourceId);
  const stage2Results = listSummary.call(deps.screening, projectId, 'STAGE_2', s2SourceId);
  const stage1Human = deps.screening.listHumanDecisions(projectId, 'STAGE_1');
  const stage2Human = deps.screening.listHumanDecisions(projectId, 'STAGE_2');

  const statusMaps = buildStageStatusMaps({
    records,
    stage1Results,
    stage2Results,
    stage1Human,
    stage2Human,
  });

  const samples = deps.validation.listSamples(projectId);
  const selectedSample =
    (selectedSampleId
      ? samples.find((s) => s.id === selectedSampleId)
      : samples[0]) ?? null;

  const referenceDecisions =
    deps.identification.listReferenceDecisions(projectId);
  const recordsById = new Map(records.map((r) => [r.id, r]));

  const sampleMembers = selectedSample
    ? deps.validation.listSampleMembers(projectId, selectedSample.id)
    : [];
  const sampleRecordsById =
    selectedSample && sampleMembers.length > 0 && deps.identification.listFullRecordsByIds
      ? new Map(
          deps.identification
            .listFullRecordsByIds(projectId, sampleMembers.map((m) => m.recordId))
            .map((r) => [r.id, r])
        )
      : recordsById;

  const sampleDetails = selectedSample
    ? buildSelectedSampleDetails({
        selectedSample,
        members: sampleMembers,
        recordsById: sampleRecordsById,
        allHumanDecisions:
          selectedSample.stage === 'STAGE_2' ? stage2Human : stage1Human,
        aiByRecordId:
          selectedSample.stage === 'STAGE_2'
            ? statusMaps.stage2AiByRecordId
            : statusMaps.stage1AiByRecordId,
      })
    : null;

  const allTags = deps.identification.listRecordTags(projectId);
  const benchmarkRecall = buildBenchmarkRecallForWorkbench({
    deps,
    projectId,
    records,
    allTags,
    stage1EffectiveByRecordId: statusMaps.stage1EffectiveByRecordId,
    stage2EffectiveByRecordId: statusMaps.stage2EffectiveByRecordId,
    enableEdgeDtMissingBenchmarks: isEdgeDtCodebook(activeProto?.codebook as CodebookDef | undefined),
  });

  const runs = deps.screening.listRuns(projectId);
  const stage1RepeatRuns = runs.filter(
    (r) =>
      r.stage === 'STAGE_1' &&
      r.runKind === 'REPEAT_SAMPLE' &&
      (!activePvId || r.protocolVersionId === activePvId)
  );
  const latestRepeatRun =
    stage1RepeatRuns[0] ??
    runs.find((r) => r.stage === 'STAGE_1' && r.runKind === 'REPEAT_SAMPLE') ??
    null;

  let primaryResultsForRepeat: StageResult[] = stage1Results;
  let repeatResultsStage1: StageResult[] = [];

  if (latestRepeatRun) {
    repeatResultsStage1 = deps.screening.listStageResultsByRun(projectId, latestRepeatRun.id);
    if (latestRepeatRun.primaryRunId) {
      primaryResultsForRepeat = deps.screening.listStageResultsByRun(projectId, latestRepeatRun.primaryRunId);
    }
  } else {
    repeatResultsStage1 = deps.screening.listRepeatRunStageResults(
      projectId,
      'STAGE_1'
    );
  }

  const repeatRunStage1Report = computeRepeatRunAgreement(
    primaryResultsForRepeat,
    repeatResultsStage1
  );

  const s3AgreementRes = computeStage3PilotAgreement(deps, projectId);
  const pilot = loadStage3_4PilotSample(deps, projectId);
  const stage3_4PilotProgress = computeStage34PilotProgress(deps, projectId, pilot);

  const { stage1ExclusionAuditReport, stage2ExclusionAuditReport } = computeBothAuditReports({
    samples, selectedSampleId: selectedSample?.id, selectedReport: sampleDetails?.exclusionAuditReport ?? null,
    listMembers: (sid) => deps.validation.listSampleMembers(projectId, sid),
    recordsById,
    stage1Human, stage2Human, stage1Ai: statusMaps.stage1AiByRecordId, stage2Ai: statusMaps.stage2AiByRecordId,
  });

  const { stage2PilotV1Comparison, stage2Repilot } = buildStage2PilotAndRepilotReports({
    deps,
    projectId,
    protocols,
    runs,
    samples,
    recordsById,
    referenceDecisions,
    stage2Human,
    stage2EffectiveByRecordId: statusMaps.stage2EffectiveByRecordId,
  });

  return ok({
    samples,
    selectedSample,
    selectedSampleItems: sampleDetails?.selectedSampleItems ?? [],
    exclusionAuditReport: sampleDetails?.exclusionAuditReport ?? null,
    stage1ExclusionAuditReport,
    stage2ExclusionAuditReport,
    sampleAgreementReport: sampleDetails?.sampleAgreementReport ?? null,
    benchmarkRecall,
    aiVsHumanStage1: computeAiVsHumanAgreement(
      statusMaps.stage1AiByRecordId,
      stage1Human
    ),
    aiVsHumanStage2: computeAiVsHumanAgreement(
      statusMaps.stage2AiByRecordId,
      stage2Human
    ),
    intraRaterStage1: computeIntraRaterAgreement(stage1Human),
    repeatRunStage1: repeatRunStage1Report.agreement,
    repeatRunCriteriaStage1: repeatRunStage1Report.criteriaStats,
    v1ComparisonStage1: buildV1ComparisonForStage({
      stage: 'STAGE_1',
      referenceDecisions,
      recordsById,
      v2DecisionsByRecordId: statusMaps.stage1EffectiveByRecordId,
    }),
    v1ComparisonStage2: buildV1ComparisonForStage({
      stage: 'STAGE_2',
      referenceDecisions,
      recordsById,
      v2DecisionsByRecordId: statusMaps.stage2EffectiveByRecordId,
    }),
    stage2PilotV1Comparison,
    stage2Repilot,
    populationCounts: statusMaps.populationCounts,
    codingCheckReport: buildCodingCheckReport(deps, projectId, samples),
    independentCoreCheck: loadIndependentCoreCheckState(deps, projectId, {
      records,
      recordsById,
      stage4EligibleRecordIds: statusMaps.stage4EligibleRecordIds,
    }),
    stage3PilotAgreement: s3AgreementRes.ok ? s3AgreementRes.value : null,
    stage3_4PilotInfo: pilot,
    stage3_4PilotProgress,
    repeatRunSeed: latestRepeatRun?.sampleSeed ?? null,
    duplicatePromotionsCount: deps.validation.countDuplicatePromotions
      ? deps.validation.countDuplicatePromotions(projectId, selectedSample?.id ?? null)
      : 0,
    stage2PilotEligibility: deps.fulltexts
      ? getStage2PilotEligibility(
          {
            clock: deps.clock,
            identification: deps.identification,
            fulltexts: deps.fulltexts,
            auditEvents: deps.auditEvents,
            validation: deps.validation,
          },
          projectId,
          {
            canonicalRecords: records.filter((r) => r.canonicalIntoId === null),
            referenceDecisions,
            samples,
          }
        )
      : null,
    availableRuns: runs.map((r) => ({
      id: r.id,
      stage: r.stage,
      modelId: r.modelId,
      runKind: r.runKind ?? null,
      sampleId: r.sampleId ?? null,
      sourceRunId: r.sourceRunId ?? null,
      createdAt: r.createdAt,
    })),
  });
}

export function buildCodingCheckReport(
  deps: ValidationUseCaseDeps,
  projectId: string,
  samples: readonly SampleRecord[]
): CodingCheckReport | null {
  const blindSample =
    samples.find((s) => s.sampleType === 'STAGE3_4_PILOT') ??
    samples.find((s) => s.sampleType === 'BLIND_CODING');
  if (!blindSample) return null;

  const members = deps.validation.listSampleMembers(projectId, blindSample.id);
  const memberSet = new Set(members.map((m) => m.recordId));

  const protocols = deps.protocols.listByProject(projectId);
  const activeProtocol = selectActiveProtocolVersion(protocols);
  const codebookFields = activeProtocol?.codebook?.fields ?? [];

  const allCoding = deps.coding.listAll(projectId);
  const codingByRecord = new Map<string, { ai?: CodingRecordEntity; human?: CodingRecordEntity }>();
  for (const rec of allCoding) {
    if (!memberSet.has(rec.recordId) || rec.supersededBy !== null || isBlindCoreCodingRole(rec.codingRole)) continue;
    if (activeProtocol && rec.protocolVersionId && rec.protocolVersionId !== activeProtocol.id) continue;
    if (rec.status === 'INCOMPLETE') continue;
    const current = codingByRecord.get(rec.recordId) ?? {};
    if (rec.coderType === 'AI' && (!current.ai || rec.createdAt > current.ai.createdAt)) current.ai = rec;
    else if (rec.coderType === 'HUMAN' && (!current.human || rec.createdAt > current.human.createdAt)) current.human = rec;
    codingByRecord.set(rec.recordId, current);
  }

  const pairs: CodingCheckPairInput[] = [];
  for (const [recId, entry] of codingByRecord.entries()) {
    if (entry.ai && entry.human) {
      pairs.push({ recordId: recId, aiPayload: entry.ai.payload, humanPayload: entry.human.payload });
    }
  }

  if (codebookFields.length === 0) return null;
  const report = computeCodingCheckReport(codebookFields, pairs);
  return { ...report, sampleSeed: blindSample.seed };
}
