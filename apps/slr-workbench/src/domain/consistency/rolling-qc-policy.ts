import type { GroundTruthBinaryLabel, GroundTruthStage } from '@/domain/prompt-lab/ground-truth-types';
import { err, ok, type Result } from '@/domain/shared/result';
import {
  computeBinaryAgreement,
  computeClopperPearsonExactUpper95,
  computeWilsonCi95,
  round4,
} from '@/domain/validation/agreement-stats';
import type { BinaryDecisionPair } from '@/domain/validation/types';

export type RollingQcAlertStatus = 'PENDING' | 'HEALTHY' | 'WARNING' | 'DRIFT_ALERT';

export interface RollingQcConfig {
  readonly sampleRatePct: number;
  readonly minBatchSize: number;
  readonly minAgreementThreshold: number;
  readonly maxFalseNegativeRate: number;
}

export interface RollingQcItem {
  readonly recordId: string;
  readonly title: string;
  readonly abstract: string;
  readonly aiDecision: GroundTruthBinaryLabel;
  readonly humanDecision: GroundTruthBinaryLabel | null;
  readonly humanRationale?: string;
  readonly reviewedAt?: string | null;
}

export interface RollingQcBatchSummary {
  readonly totalCount: number;
  readonly reviewedCount: number;
  readonly agreementRate: number;
  readonly agreementCi95: { readonly lower: number; readonly upper: number };
  readonly falseNegatives: number;
  readonly falsePositives: number;
  readonly fnRate: number;
  readonly fnRateUpper95: number;
  readonly cohensKappa: number | null;
  readonly alertStatus: RollingQcAlertStatus;
  readonly alertMessage: string;
}

export interface RollingQcBatch {
  readonly id: string;
  readonly projectId: string;
  readonly stage: GroundTruthStage;
  readonly seed: string;
  readonly status: 'OPEN' | 'COMPLETED';
  readonly createdAt: string;
  readonly items: readonly RollingQcItem[];
  readonly summary: RollingQcBatchSummary;
}

export interface RollingQcTrend {
  readonly overallStatus: RollingQcAlertStatus;
  readonly totalBatches: number;
  readonly totalReviewed: number;
  readonly cumulativeAgreement: number;
  readonly cumulativeFnRate: number;
  readonly cumulativeFnUpper95: number;
  readonly driftDetected: boolean;
}

export const DEFAULT_ROLLING_QC_CONFIG: RollingQcConfig = {
  sampleRatePct: 10,
  minBatchSize: 5,
  minAgreementThreshold: 0.85,
  maxFalseNegativeRate: 0.05,
};

export function formatRollingQcAlertLabel(status: RollingQcAlertStatus): string {
  switch (status) {
    case 'PENDING': return 'Pending review';
    case 'HEALTHY': return 'Healthy';
    case 'WARNING': return 'Watch (minor disagreement)';
    case 'DRIFT_ALERT': return 'Drift alert';
  }
}

export function normalizeRollingQcConfig(raw: unknown): Result<RollingQcConfig> {
  if (raw === undefined || raw === null) return ok(DEFAULT_ROLLING_QC_CONFIG);
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return err('VALIDATION_ERROR', 'Rolling QC configuration must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  const sampleRatePct = typeof obj.sampleRatePct === 'number' && Number.isFinite(obj.sampleRatePct)
    ? obj.sampleRatePct : DEFAULT_ROLLING_QC_CONFIG.sampleRatePct;
  const minBatchSize = typeof obj.minBatchSize === 'number' && Number.isFinite(obj.minBatchSize)
    ? Math.trunc(obj.minBatchSize) : DEFAULT_ROLLING_QC_CONFIG.minBatchSize;
  const minAgreementThreshold = typeof obj.minAgreementThreshold === 'number' && Number.isFinite(obj.minAgreementThreshold)
    ? obj.minAgreementThreshold : DEFAULT_ROLLING_QC_CONFIG.minAgreementThreshold;
  const maxFalseNegativeRate = typeof obj.maxFalseNegativeRate === 'number' && Number.isFinite(obj.maxFalseNegativeRate)
    ? obj.maxFalseNegativeRate : DEFAULT_ROLLING_QC_CONFIG.maxFalseNegativeRate;
  if (sampleRatePct < 1 || sampleRatePct > 100 || minBatchSize < 1 || minBatchSize > 200) {
    return err('VALIDATION_ERROR', 'Sample rate must be 1–100% and minBatchSize 1–200.');
  }
  if (minAgreementThreshold < 0 || minAgreementThreshold > 1 || maxFalseNegativeRate < 0 || maxFalseNegativeRate > 1) {
    return err('VALIDATION_ERROR', 'Rolling QC thresholds must be between 0 and 1.');
  }
  return ok({ sampleRatePct, minBatchSize, minAgreementThreshold, maxFalseNegativeRate });
}

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function drawDeterministicRollingQcSample<T>(
  pool: readonly T[],
  sampleSize: number,
  seed: string
): T[] {
  if (pool.length === 0 || sampleSize <= 0) return [];
  const arr = [...pool];
  let state = hashSeed(seed || 'rolling-qc-default');
  for (let i = arr.length - 1; i > 0; i--) {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const rand = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    const j = Math.floor(rand * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr.slice(0, Math.min(sampleSize, arr.length));
}

export function evaluateRollingQcBatch(
  items: readonly RollingQcItem[],
  config: RollingQcConfig
): RollingQcBatchSummary {
  const reviewed = items.filter((i): i is RollingQcItem & { readonly humanDecision: GroundTruthBinaryLabel } => i.humanDecision !== null);
  if (reviewed.length === 0) {
    return {
      totalCount: items.length,
      reviewedCount: 0,
      agreementRate: 0,
      agreementCi95: { lower: 0, upper: 0 },
      falseNegatives: 0,
      falsePositives: 0,
      fnRate: 0,
      fnRateUpper95: 0,
      cohensKappa: null,
      alertStatus: 'PENDING',
      alertMessage: 'Awaiting human spot-check reviews.',
    };
  }
  const pairs: BinaryDecisionPair[] = reviewed.map((r) => ({
    recordId: r.recordId,
    referenceDecision: r.humanDecision,
    testDecision: r.aiDecision,
  }));
  const report = computeBinaryAgreement(pairs);
  const { tp, fp, fn } = report.matrix;
  const humanPos = tp + fn;
  const fnRate = humanPos > 0 ? round4(fn / humanPos) : 0;
  const fnRateUpper95 = humanPos > 0 ? computeClopperPearsonExactUpper95(fn, humanPos) : 0;

  const agreementCi95 = computeWilsonCi95(report.matrix.tp + report.matrix.tn, reviewed.length);
  const effectiveMinSample = Math.min(config.minBatchSize, items.length);
  const sampleSufficient = reviewed.length >= effectiveMinSample;
  const fnBreached = fnRate > config.maxFalseNegativeRate && (!sampleSufficient || fnRateUpper95 > config.maxFalseNegativeRate);
  const agreeBreached = report.percentAgreement < config.minAgreementThreshold && (agreementCi95.upper < config.minAgreementThreshold || sampleSufficient);

  let alertStatus: RollingQcAlertStatus = 'HEALTHY';
  let alertMessage = 'AI screening aligns with human spot-checks within thresholds.';
  if (fnBreached || agreeBreached) {
    if (sampleSufficient) {
      alertStatus = 'DRIFT_ALERT';
      alertMessage = `Drift detected: agreement ${(report.percentAgreement * 100).toFixed(1)}%, FN rate ${(fnRate * 100).toFixed(1)}%.`;
    } else {
      alertStatus = 'WARNING';
      alertMessage = `Early warning (${reviewed.length}/${effectiveMinSample} min batch): agreement ${(report.percentAgreement * 100).toFixed(1)}%, FN rate ${(fnRate * 100).toFixed(1)}%.`;
    }
  } else if (fn > 0 || report.percentAgreement < Math.min(1, config.minAgreementThreshold + 0.05)) {
    alertStatus = 'WARNING';
    alertMessage = `Minor disagreement (${fn} false negatives, ${fp} false positives).`;
  }

  return {
    totalCount: items.length,
    reviewedCount: reviewed.length,
    agreementRate: report.percentAgreement,
    agreementCi95,
    falseNegatives: fn,
    falsePositives: fp,
    fnRate,
    fnRateUpper95,
    cohensKappa: report.cohensKappa,
    alertStatus,
    alertMessage,
  };
}

export function evaluateRollingQcTrend(
  batches: readonly RollingQcBatch[],
  config: RollingQcConfig
): RollingQcTrend {
  const allItems = batches.flatMap((b) => b.items);
  const cumulative = evaluateRollingQcBatch(allItems, config);
  return {
    overallStatus: cumulative.alertStatus,
    totalBatches: batches.length,
    totalReviewed: cumulative.reviewedCount,
    cumulativeAgreement: cumulative.agreementRate,
    cumulativeFnRate: cumulative.fnRate,
    cumulativeFnUpper95: cumulative.fnRateUpper95,
    driftDetected: cumulative.alertStatus === 'DRIFT_ALERT',
  };
}
