import type { JourneyDetailRawData } from '@/application/ports/journey-ports';
import type { EnabledStagesConfig } from '@/domain/project/workflow-config';
import type { Codebook } from '@/domain/protocol/codebook-types';
import {
  computeEffectiveScreeningStatus,
  isStage1IncludedFinal,
  isStage2IncludedFinal,
} from '@/domain/screening/effective-status';
import type { LoadedCodingPaperItem } from './coding-record-dataset';
import type { Stage4BlindLockState } from './independent-core-blindness';
import {
  computeDetailEffectiveRetrieval,
  computeRecordJourneySteps,
  extractPayloadQuotes,
  extractRmnDimensionStatuses,
  toDomainHumanDecisions,
} from './record-journey-detail-steps';
import {
  extractStructuredStage4Fields,
  mapJourneyQualityProof,
} from './record-journey-stage4-fields';
import { extractStage4AnatomySummary } from './twin-anatomy-provenance';
import type {
  JourneyHitlProvenanceEntry,
  JourneyStageScreeningProof,
  RecordJourneyDetailDto,
} from '@/domain/journey/types';

function mapScreeningProof(
  raw: JourneyDetailRawData,
  stage: 'STAGE_1' | 'STAGE_2'
): JourneyStageScreeningProof | null {
  const results = raw.stageResults.filter((r) => r.stage === stage);
  const humans = toDomainHumanDecisions(raw, stage);
  if (results.length === 0 && humans.length === 0) return null;

  const eff = computeEffectiveScreeningStatus({
    recordId: raw.record.id,
    stageResults: results,
    humanDecisions: humans,
  });
  const latestAi = eff.latestStageResult;
  const latestHuman = eff.latestHumanDecision;
  const runMeta = latestAi ? raw.stageRunsById.get(latestAi.runId) ?? null : null;

  let actor: JourneyStageScreeningProof['actor'] = 'UNSCREENED';
  if (eff.source === 'HUMAN') {
    const aiDec = latestAi?.outcomeStatus !== 'NOT_ASSESSED' ? latestAi?.decision : null;
    actor = aiDec && latestHuman?.decision && latestHuman.decision !== aiDec
      ? 'HUMAN_OVERRIDDEN'
      : 'HUMAN_CONFIRMED';
  } else if (eff.source === 'AI') {
    actor = 'AI_ONLY';
  }

  const payloadObj = (latestAi?.payload ?? {}) as Record<string, unknown>;
  const rawCriteria = (payloadObj.criteria ?? {}) as Record<string, Record<string, unknown>>;
  const qcMap = new Map<string, Array<{ text: string; page: number | null; matchStatus: string }>>();
  for (const qc of latestAi?.quoteChecks ?? []) {
    const code = String(qc.criterionCode ?? '');
    const entry = {
      text: String(qc.quote ?? ''),
      page: typeof qc.page === 'number' ? qc.page : null,
      matchStatus: String(qc.matchType ?? 'UNVERIFIED'),
    };
    for (const key of [code, code.replace('-', '')]) {
      const list = qcMap.get(key) ?? [];
      list.push(entry);
      qcMap.set(key, list);
    }
  }

  const criteria = Object.entries(rawCriteria).map(([code, val]) => ({
    code,
    status: String(val?.status ?? 'NR'),
    reasoning: String(val?.reasoning ?? ''),
    quotes: qcMap.get(code) ?? qcMap.get(code.replace('-', '')) ?? extractPayloadQuotes(val),
  }));

  const v1Ref = raw.referenceDecisions.find((r) => r.stage === stage);

  return {
    effectiveDecision: eff.effectiveDecision ?? 'PENDING',
    actor,
    outcomeStatus: eff.outcomeStatus ?? 'NOT_ASSESSED',
    primaryReason: eff.effectivePrimaryCode,
    needsHuman: eff.needsHuman,
    aiRun: runMeta
      ? {
          runId: runMeta.id,
          protocolSemver: runMeta.protocolSemver,
          modelId: runMeta.modelId,
          thinkingLevel: runMeta.thinkingLevel,
          promptSha256: runMeta.promptSha256,
          createdAt: runMeta.createdAt,
        }
      : null,
    criteria,
    humanDecision: latestHuman && latestHuman.decision
      ? {
          decision: latestHuman.decision,
          primaryReason: latestHuman.primaryCode,
          rationale: latestHuman.rationale || null,
          createdAt: latestHuman.createdAt,
        }
      : null,
    v1Reference: v1Ref
      ? { decision: v1Ref.decision, reason: v1Ref.exclusionCode, notes: v1Ref.notes }
      : null,
  };
}

export function buildRecordJourneyDetailDto(params: {
  readonly raw: JourneyDetailRawData;
  readonly codingItem: LoadedCodingPaperItem | undefined;
  readonly blindLockState: Stage4BlindLockState;
  readonly activeCodebookSha256: string | null;
  readonly supersessionCount: number;
  readonly enabledStages?: EnabledStagesConfig;
  readonly qaMaxTotal?: number | null;
  readonly isEdgeDt?: boolean;
  readonly codebook?: Codebook | null;
  readonly hitlProvenance?: ReadonlyArray<JourneyHitlProvenanceEntry>;
}): RecordJourneyDetailDto {
  const { raw, codingItem, blindLockState, activeCodebookSha256, supersessionCount, enabledStages, qaMaxTotal, isEdgeDt, codebook, hitlProvenance } = params;
  const isLocked = blindLockState.lockedRecordIds.has(raw.record.id);
  const isCompanion = raw.record.primaryStudyRecordId !== null;
  const primarySrc = raw.sources.find((s) => s.status === 'PRIMARY') ?? raw.sources[0];
  const firstArm: 'DATABASES' | 'OTHER_METHODS' =
    primarySrc?.prismaColumn === 'OTHER_METHODS' ? 'OTHER_METHODS' : 'DATABASES';
  const retEff = computeDetailEffectiveRetrieval(raw);
  const s1Eff = computeEffectiveScreeningStatus({
    recordId: raw.record.id,
    stageResults: raw.stageResults.filter((r) => r.stage === 'STAGE_1'),
    humanDecisions: toDomainHumanDecisions(raw, 'STAGE_1'),
  });
  const s2Eff = computeEffectiveScreeningStatus({
    recordId: raw.record.id,
    stageResults: raw.stageResults.filter((r) => r.stage === 'STAGE_2'),
    humanDecisions: toDomainHumanDecisions(raw, 'STAGE_2'),
  });
  const includedForDownstream = enabledStages?.stage2 === false ? isStage1IncludedFinal(s1Eff) : isStage2IncludedFinal(s2Eff);

  let stage4: RecordJourneyDetailDto['stage4'];
  if (isCompanion) {
    stage4 = {
      status: 'COMPANION_D23', primaryStudyRecordId: raw.record.primaryStudyRecordId,
      coderType: null, codebookVersion: null, codebookSha256: null,
      rCount: null, mCount: null, nCount: null, rmnDimensions: null, validationFlags: [], supersessionCount: 0,
    };
  } else if (isLocked) {
    stage4 = {
      status: 'WITHHELD_D38', primaryStudyRecordId: null,
      coderType: null, codebookVersion: null, codebookSha256: null,
      rCount: null, mCount: null, nCount: null, rmnDimensions: null, validationFlags: [], supersessionCount: 0,
    };
  } else if (codingItem) {
    const dimStatuses = isEdgeDt ? extractRmnDimensionStatuses(codingItem.codingRecord.derived) : null;
    const vals = dimStatuses ? Object.values(dimStatuses) : [];
    stage4 = {
      status: 'CODED',
      primaryStudyRecordId: null,
      coderType: codingItem.coderType,
      codebookVersion: codingItem.codingRecord.codebookVersion,
      codebookSha256: activeCodebookSha256,
      rCount: dimStatuses ? vals.filter((v) => v === 'R').length : null,
      mCount: dimStatuses ? vals.filter((v) => v === 'M').length : null,
      nCount: dimStatuses ? vals.filter((v) => v === 'N').length : null,
      rmnDimensions: dimStatuses,
      validationFlags: (codingItem.codingRecord.validation?.flags ?? []).map((f) => f.fieldId ? `${f.fieldId}: ${f.message}` : f.message),
      supersessionCount,
      humanNote: typeof codingItem.codingRecord.payload.notes === 'string' ? codingItem.codingRecord.payload.notes : null,
      extractedFields: extractStructuredStage4Fields(codingItem, codebook),
      ...(isEdgeDt ? extractStage4AnatomySummary(codingItem) : {}),
    };
  } else {
    stage4 = {
      status: enabledStages?.stage4 === false ? 'NA' : includedForDownstream ? 'PENDING' : 'NA',
      primaryStudyRecordId: null, coderType: null, codebookVersion: null, codebookSha256: null,
      rCount: null, mCount: null, nCount: null, rmnDimensions: null, validationFlags: [], supersessionCount: 0,
    };
  }

  return {
    recordId: raw.record.id, shortId: raw.record.id.slice(-8), title: raw.record.title,
    authors: raw.record.authors, year: raw.record.year, venue: raw.record.venue, doi: raw.record.doi,
    arm: firstArm, canonicalIntoId: raw.record.canonicalIntoId, primaryStudyRecordId: raw.record.primaryStudyRecordId,
    isBenchmark: raw.record.isBenchmark,
    steps: computeRecordJourneySteps(raw, stage4.status, { enabledStages, qaMaxTotal }),
    stage0Sources: raw.sources,
    snowballLinks: raw.snowballLinks,
    snowballDescendants: raw.snowballDescendants ?? [],
    dedupe: {
      canonicalTargetId: raw.record.canonicalIntoId,
      mergedChildren: raw.mergedChildren,
      companionRecords: raw.companionRecords,
      decisions: raw.dedupeDecisions,
    },
    stage1: mapScreeningProof(raw, 'STAGE_1'),
    retrieval: {
      effectiveStatus: retEff.status, notRetrievedReason: retEff.notRetrievedReason,
      files: raw.files, derivatives: raw.derivatives, events: raw.retrievalEvents,
    },
    stage2: mapScreeningProof(raw, 'STAGE_2'),
    stage3: mapJourneyQualityProof(raw, qaMaxTotal),
    stage4,
    hitlProvenance: hitlProvenance ?? [],
    auditEvents: raw.auditEvents.map((ev) => {
      let payload: Record<string, unknown> | null = null;
      if (!isLocked && ev.payloadJson) {
        try {
          const parsed = JSON.parse(ev.payloadJson) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length > 0) {
            payload = parsed as Record<string, unknown>;
          }
        } catch { payload = null; }
      }
      return { id: ev.id, eventType: ev.eventType, createdAt: ev.createdAt, summary: ev.eventType, payload };
    }),
  };
}
