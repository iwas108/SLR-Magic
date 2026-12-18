import type { JourneyDetailRawData } from '@/application/ports/journey-ports';
import type { CodingDerivedVariables } from '@/domain/coding/types';
import {
  computeEffectiveRetrievalState,
  type RetrievalEvent,
  type StoredFile,
} from '@/domain/fulltext/fulltext-rules';
import type { FileCheckDecisionRecord } from '@/domain/fulltext/pdf-checks';
import type { EnabledStagesConfig } from '@/domain/project/workflow-config';
import type { JourneyStepBadge } from '@/domain/journey/types';
import {
  computeEffectiveScreeningStatus,
  isStage1ExcludedFinal,
  isStage1IncludedFinal,
  isStage2ExcludedFinal,
  isStage2IncludedFinal,
} from '@/domain/screening/effective-status';
import type { ExclusionCode, HumanDecision, QaBand, ScreeningDecision } from '@/domain/screening/types';

export function extractPayloadQuotes(
  val: Record<string, unknown> | undefined
): Array<{ text: string; page: number | null; matchStatus: string }> {
  if (!val) return [];
  if (Array.isArray(val.quotes)) {
    const out: Array<{ text: string; page: number | null; matchStatus: string }> = [];
    for (const q of val.quotes) {
      if (q && typeof q === 'object') {
        const rec = q as Record<string, unknown>;
        const txt = typeof rec.quote === 'string' ? rec.quote.trim() : '';
        if (txt) {
          out.push({
            text: txt,
            page: typeof rec.page === 'number' ? rec.page : null,
            matchStatus: 'UNVERIFIED',
          });
        }
      }
    }
    if (out.length > 0) return out;
  }
  if (typeof val.quote === 'string' && val.quote.trim()) {
    return [{
      text: val.quote.trim(),
      page: typeof val.page === 'number' ? val.page : null,
      matchStatus: 'UNVERIFIED',
    }];
  }
  return [];
}

export function parseHumanQaScores(rawJson: string | null | undefined): Record<string, number> {
  if (!rawJson) return {};
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const num = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN;
      if (Number.isFinite(num)) {
        out[k] = num;
        out[k.replace('-', '')] = num;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function extractRmnDimensionStatuses(
  derived: CodingDerivedVariables
): Record<string, string> {
  return {
    LATENCY: derived.status_LATENCY,
    MEMORY: derived.status_MEMORY,
    ENERGY: derived.status_ENERGY,
    THERMAL: derived.status_THERMAL,
    NETWORK: derived.status_NETWORK,
    COMPUTE_UTIL: derived.status_COMPUTE_UTIL,
    SIZE_MASS: derived.status_SIZE_MASS,
  };
}

export function toDomainHumanDecisions(
  raw: JourneyDetailRawData,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3'
): HumanDecision[] {
  return raw.humanDecisions
    .filter((h) => h.stage === stage)
    .map((h) => {
      let parsedCodes: ExclusionCode[] = [];
      if (h.allCodesJson) {
        try {
          parsedCodes = JSON.parse(h.allCodesJson) as ExclusionCode[];
        } catch {
          parsedCodes = [];
        }
      }
      return {
        id: h.id,
        projectId: '',
        protocolVersionId: '',
        recordId: raw.record.id,
        stage,
        mode: 'STANDARD',
        sampleId: null,
        decision: (h.decision as ScreeningDecision | null) ?? null,
        primaryCode: (h.primaryReason as ExclusionCode | null) ?? null,
        allCodes: parsedCodes,
        qaScoresJson: h.qaScoresJson ?? null,
        rationale: h.rationale ?? '',
        qaBand: (h.qaBand as QaBand | null) ?? null,
        qaTotal: h.qaTotal,
        createdAt: h.createdAt,
      };
    });
}

export function computeDetailEffectiveRetrieval(raw: JourneyDetailRawData): {
  readonly status: 'SOUGHT' | 'RETRIEVED' | 'NOT_RETRIEVED';
  readonly notRetrievedReason: string | null;
} {
  const files: StoredFile[] = raw.files.map((f) => ({
    id: f.id,
    projectId: '',
    recordId: raw.record.id,
    relativePath: f.fileName,
    fileName: f.fileName,
    fileSha256: f.fileSha256,
    sizeBytes: f.sizeBytes,
    pageCount: f.pageCount,
    matchedBy: f.matchedBy as StoredFile['matchedBy'],
    createdAt: '',
    deletedAt: null,
  }));
  const events: RetrievalEvent[] = raw.retrievalEvents.map((e) => ({
    id: e.id,
    projectId: '',
    recordId: raw.record.id,
    status: e.status as RetrievalEvent['status'],
    source: e.source as RetrievalEvent['source'],
    notRetrievedReason: (e.notRetrievedReason as RetrievalEvent['notRetrievedReason']) ?? null,
    fileId: null,
    detailJson: '{}',
    createdAt: e.createdAt,
  }));
  const lastFile = raw.files[raw.files.length - 1];
  const latestFileDecision: FileCheckDecisionRecord | null = lastFile?.latestDecision
    ? {
        id: `${lastFile.id}-dec`,
        projectId: '',
        fileId: lastFile.id,
        action: lastFile.latestDecision as FileCheckDecisionRecord['action'],
        note: lastFile.latestDecisionNote ?? '',
        actor: 'HUMAN',
        createdAt: '',
      }
    : null;
  const ret = computeEffectiveRetrievalState({
    recordId: raw.record.id,
    events,
    files,
    pages: [],
    latestFileDecision,
  });
  const notRetEv = [...raw.retrievalEvents].reverse().find((e) => e.status === 'NOT_RETRIEVED');
  return {
    status: ret.status,
    notRetrievedReason: ret.status === 'NOT_RETRIEVED' ? (notRetEv?.notRetrievedReason ?? null) : null,
  };
}

export function computeRecordJourneySteps(
  raw: JourneyDetailRawData,
  stage4Status: 'CODED' | 'PENDING' | 'WITHHELD_D38' | 'COMPANION_D23' | 'NA',
  opts?: { readonly enabledStages?: EnabledStagesConfig; readonly qaMaxTotal?: number | null }
): JourneyStepBadge[] {
  const primarySrc = raw.sources.find((s) => s.status === 'PRIMARY') ?? raw.sources[0];
  const srcLabel = primarySrc?.sourceDb ?? 'Import';
  if (raw.record.canonicalIntoId) {
    return [
      { stage: 'IN', status: 'PASSED', summary: srcLabel },
      { stage: 'DEDUP', status: 'MERGED', summary: `Merged → ${raw.record.canonicalIntoId.slice(-8)}` },
      { stage: 'S1', status: 'SKIPPED', summary: 'Merged' },
      { stage: 'RET', status: 'SKIPPED', summary: 'Merged' },
      { stage: 'S2', status: 'SKIPPED', summary: 'Merged' },
      { stage: 'S3', status: 'SKIPPED', summary: 'Merged' },
      { stage: 'S4', status: 'SKIPPED', summary: 'Merged' },
    ];
  }

  const s1 = computeEffectiveScreeningStatus({
    recordId: raw.record.id,
    stageResults: raw.stageResults.filter((r) => r.stage === 'STAGE_1'),
    humanDecisions: toDomainHumanDecisions(raw, 'STAGE_1'),
  });
  const s1Included = isStage1IncludedFinal(s1);
  const s1Excluded = isStage1ExcludedFinal(s1);
  const s1Step: JourneyStepBadge = s1Included
    ? { stage: 'S1', status: 'PASSED', summary: 'Included' }
    : s1Excluded
      ? { stage: 'S1', status: 'EXCLUDED', summary: String(s1.effectivePrimaryCode ?? 'Excluded') }
      : s1.source === 'AI' && s1.outcomeStatus === 'NOT_ASSESSED'
        ? { stage: 'S1', status: 'NOT_ASSESSED', summary: s1.errorCode ?? 'Not assessed' }
        : { stage: 'S1', status: 'PENDING', summary: s1.needsHuman ? 'Awaiting human' : 'Awaiting Stage 1' };

  const s2Disabled = opts?.enabledStages?.stage2 === false;
  const s3Disabled = opts?.enabledStages?.stage3 === false;
  const s4Disabled = opts?.enabledStages?.stage4 === false;
  const ret = computeDetailEffectiveRetrieval(raw);
  const s2Results = raw.stageResults.filter((r) => r.stage === 'STAGE_2');
  const s2Humans = toDomainHumanDecisions(raw, 'STAGE_2');
  const hasS2 = s2Results.length > 0 || s2Humans.length > 0;
  const isRetrieved = hasS2 || ret.status === 'RETRIEVED';
  const retStep: JourneyStepBadge = !s1Included
    ? { stage: 'RET', status: 'SKIPPED', summary: 'Stopped at Stage 1' }
    : s2Disabled && !isRetrieved
      ? { stage: 'RET', status: 'SKIPPED', summary: 'Not required' }
      : isRetrieved
        ? { stage: 'RET', status: 'PASSED', summary: 'Retrieved' }
        : ret.status === 'NOT_RETRIEVED'
          ? { stage: 'RET', status: 'NOT_RETRIEVED', summary: ret.notRetrievedReason ?? 'Not retrieved' }
          : { stage: 'RET', status: 'PENDING', summary: 'Awaiting retrieval' };

  const s2 = computeEffectiveScreeningStatus({
    recordId: raw.record.id,
    stageResults: s2Results,
    humanDecisions: s2Humans,
  });
  const s2Included = s2Disabled ? s1Included : isStage2IncludedFinal(s2);
  const s2Excluded = !s2Disabled && isStage2ExcludedFinal(s2);
  const isCompanion = raw.record.primaryStudyRecordId !== null;
  const s2Step: JourneyStepBadge = s2Disabled
    ? { stage: 'S2', status: 'SKIPPED', summary: 'Stage 2 disabled' }
    : !s1Included || !isRetrieved
      ? { stage: 'S2', status: 'SKIPPED', summary: !s1Included ? 'Stopped at Stage 1' : 'No full text' }
      : s2Included
        ? { stage: 'S2', status: isCompanion ? 'COMPANION' : 'PASSED', summary: isCompanion ? 'Companion' : 'Included' }
        : s2Excluded
          ? { stage: 'S2', status: 'EXCLUDED', summary: String(s2.effectivePrimaryCode ?? 'Excluded') }
          : s2.source === 'AI' && s2.outcomeStatus === 'NOT_ASSESSED'
            ? { stage: 'S2', status: 'NOT_ASSESSED', summary: s2.errorCode ?? 'Not assessed' }
            : { stage: 'S2', status: 'PENDING', summary: s2.needsHuman ? 'Awaiting human' : 'Awaiting Stage 2' };

  const s3 = computeEffectiveScreeningStatus({
    recordId: raw.record.id,
    stageResults: raw.stageResults.filter((r) => r.stage === 'STAGE_3'),
    humanDecisions: toDomainHumanDecisions(raw, 'STAGE_3'),
  });
  const qaBand = s3.effectiveQaBand ?? null;
  const qaTotal = s3.effectiveQaTotal ?? null;
  const qaMax = opts?.qaMaxTotal;
  const qaSummary = qaTotal !== null
    ? (qaMax && qaMax > 0 ? `QA: ${qaTotal}/${qaMax} (${qaBand})` : `QA: ${qaTotal} (${qaBand})`)
    : `QA: ${qaBand}`;
  const s3Step: JourneyStepBadge = !s2Included
    ? { stage: 'S3', status: 'SKIPPED', summary: s2Disabled ? 'Stopped at Stage 1' : 'Stopped at Stage 2' }
    : isCompanion
      ? { stage: 'S3', status: 'COMPANION', summary: 'Companion (D23)' }
      : s3Disabled
        ? { stage: 'S3', status: 'SKIPPED', summary: 'Stage 3 disabled' }
        : qaBand
          ? { stage: 'S3', status: 'PASSED', summary: qaSummary }
          : { stage: 'S3', status: 'PENDING', summary: 'Awaiting QA' };

  const s4Step: JourneyStepBadge = !s2Included
    ? { stage: 'S4', status: 'SKIPPED', summary: s2Disabled ? 'Stopped at Stage 1' : 'Stopped at Stage 2' }
    : s4Disabled
      ? { stage: 'S4', status: 'SKIPPED', summary: 'Stage 4 disabled' }
      : stage4Status === 'CODED'
        ? { stage: 'S4', status: 'PASSED', summary: 'Coded' }
        : stage4Status === 'WITHHELD_D38'
          ? { stage: 'S4', status: 'WITHHELD', summary: 'Blind locked (D38)' }
          : stage4Status === 'COMPANION_D23'
            ? { stage: 'S4', status: 'COMPANION', summary: 'Companion (D23)' }
            : { stage: 'S4', status: 'PENDING', summary: 'Pending coding' };

  return [
    { stage: 'IN', status: 'PASSED', summary: srcLabel },
    { stage: 'DEDUP', status: 'PASSED', summary: 'Canonical' },
    s1Step,
    retStep,
    s2Step,
    s3Step,
    s4Step,
  ];
}
