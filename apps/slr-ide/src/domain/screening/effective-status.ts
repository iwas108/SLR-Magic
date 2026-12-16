import type { QaThresholds } from '../protocol/protocol-version';
import { err, ok, type Result } from '../shared/result';
import { computeQaBand } from './stage3-deriver';
import { STAGE3_ITEM_KEYS } from './stage3-validator';
import type {
  EffectiveScreeningStatus,
  ExclusionCode,
  HumanDecision,
  HumanDecisionMode,
  QaBand,
  ScreeningDecision,
  Stage3ItemKey,
  StageResult,
} from './types';

const ALLOWED_STAGE1_CODES: readonly ExclusionCode[] = [
  'EC-1',
  'EC-2',
  'EC-3',
];

const ALLOWED_STAGE2_CODES: readonly ExclusionCode[] = [
  'EC-1',
  'EC-4',
  'EC-5',
  'EC-6',
  'EC-7',
  'EC-8',
  'EC-9',
];

export function isTechnicalNotAssessedResult(
  sr: Pick<StageResult, 'outcomeStatus'> | null | undefined
): boolean {
  return Boolean(sr && sr.outcomeStatus === 'NOT_ASSESSED');
}

export function isAwaitingHumanDecision(
  status: Pick<EffectiveScreeningStatus, 'source' | 'needsHuman' | 'outcomeStatus'>
): boolean {
  return (
    status.source !== 'HUMAN' &&
    (status.needsHuman === true ||
      (status.source === 'AI' && status.outcomeStatus === 'NOT_ASSESSED'))
  );
}

export function isStage1IncludedFinal(
  status: Pick<EffectiveScreeningStatus, 'source' | 'needsHuman' | 'effectiveDecision' | 'outcomeStatus'>
): boolean {
  return status.effectiveDecision === 'INCLUDE' && !isAwaitingHumanDecision(status);
}

export function isStage1ExcludedFinal(
  status: Pick<EffectiveScreeningStatus, 'source' | 'needsHuman' | 'effectiveDecision' | 'outcomeStatus'>
): boolean {
  return status.effectiveDecision === 'EXCLUDE' && !isAwaitingHumanDecision(status);
}

export function isStage2IncludedFinal(
  status: Pick<EffectiveScreeningStatus, 'source' | 'needsHuman' | 'effectiveDecision' | 'outcomeStatus'>
): boolean {
  return (
    status.source === 'HUMAN' &&
    status.effectiveDecision === 'INCLUDE' &&
    status.outcomeStatus !== 'NOT_ASSESSED'
  );
}

export function isStage2ExcludedFinal(
  status: Pick<EffectiveScreeningStatus, 'source' | 'needsHuman' | 'effectiveDecision' | 'outcomeStatus'>
): boolean {
  return status.effectiveDecision === 'EXCLUDE' && !isAwaitingHumanDecision(status);
}

function buildHumanEffectiveStatus(
  recordId: string,
  latestHumanDecision: HumanDecision,
  latestStageResult: StageResult | null
): EffectiveScreeningStatus {
  return {
    recordId, source: 'HUMAN',
    effectiveDecision: latestHumanDecision.decision,
    effectivePrimaryCode: latestHumanDecision.decision !== null ? (latestHumanDecision.primaryCode ?? 'NONE') : null,
    effectiveAllCodes: latestHumanDecision.allCodes,
    effectiveQaTotal: latestHumanDecision.qaTotal, effectiveQaBand: latestHumanDecision.qaBand,
    needsHuman: false, outcomeStatus: 'ASSESSED', errorCode: null,
    latestStageResult, latestHumanDecision,
  };
}

function buildAiEffectiveStatus(
  recordId: string,
  latestStageResult: StageResult
): EffectiveScreeningStatus {
  if (isTechnicalNotAssessedResult(latestStageResult)) {
    return {
      recordId, source: 'AI', effectiveDecision: null, effectivePrimaryCode: null,
      effectiveAllCodes: [], effectiveQaTotal: null, effectiveQaBand: null,
      needsHuman: true, outcomeStatus: 'NOT_ASSESSED',
      errorCode: latestStageResult.errorCode ?? null, latestStageResult, latestHumanDecision: null,
    };
  }
  const isStage2ModelInclude =
    latestStageResult.stage === 'STAGE_2' && latestStageResult.decision === 'INCLUDE';
  return {
    recordId, source: 'AI', effectiveDecision: latestStageResult.decision,
    effectivePrimaryCode: latestStageResult.decision !== null ? (latestStageResult.primaryCode ?? 'NONE') : null,
    effectiveAllCodes: latestStageResult.allCodes,
    effectiveQaTotal: latestStageResult.qaTotal, effectiveQaBand: latestStageResult.qaBand,
    needsHuman: latestStageResult.needsHuman || isStage2ModelInclude || latestStageResult.stage === 'STAGE_3',
    outcomeStatus: 'ASSESSED', errorCode: null, latestStageResult, latestHumanDecision: null,
  };
}

export function computeEffectiveScreeningStatus(params: {
  readonly recordId: string;
  readonly stageResults: readonly StageResult[];
  readonly humanDecisions: readonly HumanDecision[];
}): EffectiveScreeningStatus {
  const recStageResults = params.stageResults.filter((r) => r.recordId === params.recordId);
  const latestStageResult = recStageResults.length > 0 ? recStageResults[recStageResults.length - 1]! : null;
  const standardHuman = params.humanDecisions.filter((h) => h.recordId === params.recordId && h.mode === 'STANDARD');
  const latestHumanDecision = standardHuman.length > 0 ? standardHuman[standardHuman.length - 1]! : null;

  if (latestHumanDecision && (latestHumanDecision.decision !== null || latestHumanDecision.qaTotal !== null)) {
    return buildHumanEffectiveStatus(params.recordId, latestHumanDecision, latestStageResult);
  }
  if (latestStageResult) {
    return buildAiEffectiveStatus(params.recordId, latestStageResult);
  }
  return {
    recordId: params.recordId, source: 'UNSCREENED', effectiveDecision: null,
    effectivePrimaryCode: null, effectiveAllCodes: [], effectiveQaTotal: null,
    effectiveQaBand: null, needsHuman: false, outcomeStatus: 'NOT_ASSESSED',
    errorCode: null, latestStageResult: null, latestHumanDecision: null,
  };
}

function validateHumanScreeningInput(
  input: { readonly decision: ScreeningDecision; readonly exclusionCodes: readonly ExclusionCode[]; readonly mode?: HumanDecisionMode; readonly rationale?: string },
  allowedCodes: readonly ExclusionCode[],
  emptyErrorMsg: string
): Result<{ readonly decision: ScreeningDecision; readonly primaryCode: ExclusionCode; readonly allCodes: readonly ExclusionCode[]; readonly mode: HumanDecisionMode; readonly rationale: string }> {
  const mode: HumanDecisionMode = input.mode ?? 'STANDARD';
  const rationale = (input.rationale ?? '').trim();
  if (input.decision === 'INCLUDE') {
    return ok({ decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], mode, rationale });
  }
  const orderedCodes = allowedCodes.filter((code) => input.exclusionCodes.includes(code));
  if (orderedCodes.length === 0) return err('VALIDATION_ERROR', emptyErrorMsg);
  return ok({ decision: 'EXCLUDE', primaryCode: orderedCodes[0]!, allCodes: orderedCodes, mode, rationale });
}

export function extractStageCriteriaCodes(
  criteria: ReadonlyArray<{ readonly code: string; readonly stage: string }> | undefined,
  stage: 'STAGE_1' | 'STAGE_2'
): readonly ExclusionCode[] | undefined {
  if (!criteria || criteria.length === 0) return undefined;
  const codes = criteria
    .filter((c) =>
      stage === 'STAGE_2'
        ? c.stage === 'STAGE_2_FT' || c.stage === 'STAGE_1_2_BOTH'
        : c.stage === 'STAGE_1_TA' || c.stage === 'STAGE_1_2_BOTH'
    )
    .map((c) => c.code);
  return codes.length > 0 ? codes : undefined;
}

export function validateHumanStage1DecisionInput(input: {
  readonly decision: ScreeningDecision; readonly exclusionCodes: readonly ExclusionCode[];
  readonly allowedCodes?: readonly ExclusionCode[];
  readonly mode?: HumanDecisionMode; readonly rationale?: string;
}): Result<{ readonly decision: ScreeningDecision; readonly primaryCode: ExclusionCode; readonly allCodes: readonly ExclusionCode[]; readonly mode: HumanDecisionMode; readonly rationale: string }> {
  const allowed = input.allowedCodes && input.allowedCodes.length > 0 ? input.allowedCodes : ALLOWED_STAGE1_CODES;
  return validateHumanScreeningInput(input, allowed, `Excluding a record at Stage 1 requires at least one exclusion criterion (${allowed.join(', ')}).`);
}

export function validateHumanStage2DecisionInput(input: {
  readonly decision: ScreeningDecision; readonly exclusionCodes: readonly ExclusionCode[];
  readonly allowedCodes?: readonly ExclusionCode[];
  readonly mode?: HumanDecisionMode; readonly rationale?: string;
}): Result<{ readonly decision: ScreeningDecision; readonly primaryCode: ExclusionCode; readonly allCodes: readonly ExclusionCode[]; readonly mode: HumanDecisionMode; readonly rationale: string }> {
  const allowed = input.allowedCodes && input.allowedCodes.length > 0 ? input.allowedCodes : ALLOWED_STAGE2_CODES;
  return validateHumanScreeningInput(input, allowed, `Excluding a record at Stage 2 requires at least one exclusion criterion (${allowed.join(', ')}).`);
}

export function validateHumanStage3DecisionInput(input: {
  readonly qaScores: Readonly<Partial<Record<Stage3ItemKey, number>>>;
  readonly qaThresholds: QaThresholds;
  readonly itemKeys?: readonly Stage3ItemKey[];
  readonly allowedScoresByKey?: Readonly<Record<string, readonly number[]>>;
  readonly mode?: HumanDecisionMode;
  readonly rationale?: string;
}): Result<{
  readonly qaScores: Readonly<Record<Stage3ItemKey, number>>;
  readonly qaScoresJson: string;
  readonly qaTotal: number;
  readonly qaBand: QaBand;
  readonly mode: HumanDecisionMode;
  readonly rationale: string;
}> {
  const mode: HumanDecisionMode = input.mode ?? 'STANDARD';
  const rationale = (input.rationale ?? '').trim();
  const keys = input.itemKeys && input.itemKeys.length > 0 ? input.itemKeys : STAGE3_ITEM_KEYS;
  const validatedScores = {} as Record<Stage3ItemKey, number>;
  let sum = 0;

  for (const key of keys) {
    const val = input.qaScores[key];
    const allowed = input.allowedScoresByKey?.[key] ?? [0, 0.5, 1];
    if (typeof val !== 'number' || !Number.isFinite(val) || !allowed.includes(val)) {
      return err(
        'VALIDATION_ERROR',
        `Stage 3 quality item ${key} must have a score of ${allowed.join(', ')}.`
      );
    }
    validatedScores[key] = val;
    sum += val;
  }

  const qaTotal = Math.round(sum * 100) / 100;
  const qaBand = computeQaBand(qaTotal, input.qaThresholds);

  return ok({
    qaScores: validatedScores,
    qaScoresJson: JSON.stringify(validatedScores),
    qaTotal,
    qaBand,
    mode,
    rationale,
  });
}
