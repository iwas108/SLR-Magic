import type { JourneyDetailRawData } from '@/application/ports/journey-ports';
import {
  computeEffectiveScreeningStatus,
  isStage2IncludedFinal,
} from '@/domain/screening/effective-status';
import type { LoadedCodingPaperItem } from './coding-record-dataset';
import type { Stage4BlindLockState } from './independent-core-blindness';
import {
  computeDetailEffectiveRetrieval,
  computeRecordJourneySteps,
  extractPayloadQuotes,
  extractRmnDimensionStatuses,
  parseHumanQaScores,
  toDomainHumanDecisions,
} from './record-journey-detail-steps';
import { extractStage4AnatomySummary } from './twin-anatomy-provenance';
import type {
  JourneyStageQualityProof,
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

function mapQualityProof(raw: JourneyDetailRawData): JourneyStageQualityProof | null {
  if (raw.record.primaryStudyRecordId !== null) {
    return {
      status: 'COMPANION_D23',
      primaryStudyRecordId: raw.record.primaryStudyRecordId,
      qaTotal: null,
      qaBand: null,
      actor: 'UNSCREENED',
      items: [],
      humanRationale: null,
    };
  }
  const results = raw.stageResults.filter((r) => r.stage === 'STAGE_3');
  const humans = toDomainHumanDecisions(raw, 'STAGE_3');
  if (results.length === 0 && humans.length === 0) return null;

  const eff = computeEffectiveScreeningStatus({
    recordId: raw.record.id,
    stageResults: results,
    humanDecisions: humans,
  });
  const latestAi = eff.latestStageResult;
  const latestHuman = eff.latestHumanDecision;
  const qaBand = eff.effectiveQaBand ?? null;
  const qaTotal = eff.effectiveQaTotal ?? null;
  const humanScores = parseHumanQaScores(latestHuman?.qaScoresJson);
  const payloadObj = (latestAi?.payload ?? {}) as Record<string, unknown>;
  const rawItems = (payloadObj.items ?? {}) as Record<string, Record<string, unknown>>;

  if (!latestHuman && eff.source === 'AI' && eff.outcomeStatus === 'NOT_ASSESSED') {
    return {
      status: 'PENDING',
      primaryStudyRecordId: null,
      qaTotal: null,
      qaBand: null,
      actor: 'UNSCREENED',
      items: [],
      humanRationale: null,
    };
  }

  let actor: JourneyStageQualityProof['actor'] = 'AI_ONLY';
  if (latestHuman) {
    const aiAssessed = latestAi && latestAi.outcomeStatus !== 'NOT_ASSESSED';
    const aiTotal = aiAssessed ? latestAi.qaTotal : null;
    const aiBand = aiAssessed ? latestAi.qaBand : null;
    const itemDiff = Boolean(
      aiAssessed &&
        Object.entries(rawItems).some(([code, val]) => {
          const hVal = humanScores[code] ?? humanScores[code.replace('-', '')];
          const aVal = val?.score !== undefined && val?.score !== null ? Number(val.score) : Number.NaN;
          return hVal !== undefined && Number.isFinite(aVal) && hVal !== aVal;
        })
    );
    const totalDiff = aiTotal !== null && latestHuman.qaTotal !== null && aiTotal !== latestHuman.qaTotal;
    const bandDiff = aiBand !== null && latestHuman.qaBand !== null && aiBand !== latestHuman.qaBand;
    actor = totalDiff || bandDiff || itemDiff ? 'HUMAN_OVERRIDDEN' : 'HUMAN_CONFIRMED';
  }

  const itemKeys = Object.keys(rawItems).length > 0
    ? Object.keys(rawItems)
    : Object.keys(humanScores).filter((k) => !k.includes('-'));

  return {
    status: 'ASSESSED',
    primaryStudyRecordId: null,
    qaTotal,
    qaBand,
    actor,
    items: itemKeys.map((code) => {
      const val = rawItems[code];
      const quotes = extractPayloadQuotes(val);
      const firstQuote = quotes[0] ?? null;
      const humanVal = humanScores[code] ?? humanScores[code.replace('-', '')];
      return {
        code,
        score: humanVal !== undefined ? String(humanVal) : String(val?.score ?? 'NR'),
        reasoning: String(val?.reasoning ?? ''),
        quote: firstQuote ? firstQuote.text : null,
        page: firstQuote ? firstQuote.page : (typeof val?.page === 'number' ? val.page : null),
      };
    }),
    humanRationale: latestHuman?.rationale || null,
  };
}

export function buildRecordJourneyDetailDto(params: {
  readonly raw: JourneyDetailRawData;
  readonly codingItem: LoadedCodingPaperItem | undefined;
  readonly blindLockState: Stage4BlindLockState;
  readonly activeCodebookSha256: string | null;
  readonly supersessionCount: number;
}): RecordJourneyDetailDto {
  const { raw, codingItem, blindLockState, activeCodebookSha256, supersessionCount } = params;
  const isLocked = blindLockState.lockedRecordIds.has(raw.record.id);
  const isCompanion = raw.record.primaryStudyRecordId !== null;
  const primarySrc = raw.sources.find((s) => s.status === 'PRIMARY') ?? raw.sources[0];
  const firstArm: 'DATABASES' | 'OTHER_METHODS' =
    primarySrc?.prismaColumn === 'OTHER_METHODS' ? 'OTHER_METHODS' : 'DATABASES';

  const retEff = computeDetailEffectiveRetrieval(raw);

  const s2Eff = computeEffectiveScreeningStatus({
    recordId: raw.record.id,
    stageResults: raw.stageResults.filter((r) => r.stage === 'STAGE_2'),
    humanDecisions: toDomainHumanDecisions(raw, 'STAGE_2'),
  });

  let stage4: RecordJourneyDetailDto['stage4'];
  if (isCompanion) {
    stage4 = {
      status: 'COMPANION_D23', primaryStudyRecordId: raw.record.primaryStudyRecordId,
      coderType: null, codebookVersion: null, codebookSha256: null,
      rCount: null, mCount: null, nCount: null, rmnDimensions: null,
      validationFlags: [], supersessionCount: 0,
    };
  } else if (isLocked) {
    stage4 = {
      status: 'WITHHELD_D38', primaryStudyRecordId: null,
      coderType: null, codebookVersion: null, codebookSha256: null,
      rCount: null, mCount: null, nCount: null, rmnDimensions: null,
      validationFlags: [], supersessionCount: 0,
    };
  } else if (codingItem) {
    const dimStatuses = extractRmnDimensionStatuses(codingItem.codingRecord.derived);
    const vals = Object.values(dimStatuses);
    stage4 = {
      status: 'CODED',
      primaryStudyRecordId: null,
      coderType: codingItem.coderType,
      codebookVersion: codingItem.codingRecord.codebookVersion,
      codebookSha256: activeCodebookSha256,
      rCount: vals.filter((v) => v === 'R').length,
      mCount: vals.filter((v) => v === 'M').length,
      nCount: vals.filter((v) => v === 'N').length,
      rmnDimensions: dimStatuses,
      validationFlags: (codingItem.codingRecord.validation?.flags ?? []).map((f) =>
        f.fieldId ? `${f.fieldId}: ${f.message}` : f.message
      ),
      supersessionCount,
      humanNote: typeof codingItem.codingRecord.payload.notes === 'string' ? codingItem.codingRecord.payload.notes : null,
      ...extractStage4AnatomySummary(codingItem),
    };
  } else {
    stage4 = {
      status: isStage2IncludedFinal(s2Eff) ? 'PENDING' : 'NA',
      primaryStudyRecordId: null, coderType: null, codebookVersion: null, codebookSha256: null,
      rCount: null, mCount: null, nCount: null, rmnDimensions: null, validationFlags: [], supersessionCount: 0,
    };
  }

  return {
    recordId: raw.record.id,
    shortId: raw.record.id.slice(-8),
    title: raw.record.title,
    authors: raw.record.authors,
    year: raw.record.year,
    venue: raw.record.venue,
    doi: raw.record.doi,
    arm: firstArm,
    canonicalIntoId: raw.record.canonicalIntoId,
    primaryStudyRecordId: raw.record.primaryStudyRecordId,
    isBenchmark: raw.record.isBenchmark,
    steps: computeRecordJourneySteps(raw, stage4.status),
    stage0Sources: raw.sources,
    snowballLinks: raw.snowballLinks,
    dedupe: {
      canonicalTargetId: raw.record.canonicalIntoId,
      mergedChildren: raw.mergedChildren,
      companionRecords: raw.companionRecords,
      decisions: raw.dedupeDecisions,
    },
    stage1: mapScreeningProof(raw, 'STAGE_1'),
    retrieval: {
      effectiveStatus: retEff.status,
      notRetrievedReason: retEff.notRetrievedReason,
      files: raw.files,
      derivatives: raw.derivatives,
      events: raw.retrievalEvents,
    },
    stage2: mapScreeningProof(raw, 'STAGE_2'),
    stage3: mapQualityProof(raw),
    stage4,
    auditEvents: raw.auditEvents.map((ev) => ({
      id: ev.id,
      eventType: ev.eventType,
      createdAt: ev.createdAt,
      summary: ev.eventType,
    })),
  };
}
