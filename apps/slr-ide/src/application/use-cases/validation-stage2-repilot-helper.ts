import type { CanonicalRecord } from '@/domain/identification/types';
import type { HumanDecision, RunRecord, StageResult } from '@/domain/screening/types';
import { computeKappaBootstrapCi95, computeWilsonCi95 } from '@/domain/validation/agreement-intervals';
import { computeModelVsHumanComparison } from '@/domain/validation/model-vs-human';
import type {
  Stage2RepilotDisagreementRecord,
  Stage2RepilotSnapshot,
  Stage2RepilotSummary,
} from '@/domain/validation/types';

export const REPILOT_ADJUDICATION_CUTOFF_DATE_LOCAL = '2026-11-01';

/**
 * Converts a YYYY-MM-DD local date in Europe/Amsterdam to its exact end-of-day
 * UTC ISO-8601 timestamp (accounting for CET +01:00 vs CEST +02:00).
 */
export function computeEuropeAmsterdamEndOfDayUtc(dateIso: string): string {
  const parts = dateIso.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((p) => !Number.isFinite(p))) {
    throw new Error(`Invalid ISO date for Europe/Amsterdam cutoff: ${dateIso}`);
  }
  const [y, m, d] = parts as [number, number, number];
  const probe = new Date(Date.UTC(y, m - 1, d, 23, 0, 0, 0));
  const tzName =
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Amsterdam',
      timeZoneName: 'shortOffset',
    })
      .formatToParts(probe)
      .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+1';
  const match = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(tzName);
  let offsetMinutes = 60;
  if (match) {
    const sign = match[1] === '-' ? -1 : 1;
    const hrs = Number.parseInt(match[2]!, 10);
    const mins = match[3] ? Number.parseInt(match[3], 10) : 0;
    offsetMinutes = sign * (hrs * 60 + mins);
  }
  const endOfDayUtcMs = Date.UTC(y, m - 1, d, 23, 59, 59, 999) - offsetMinutes * 60_000;
  return new Date(endOfDayUtcMs).toISOString();
}

function computeSnapshot(params: {
  readonly run: RunRecord;
  readonly deduped: readonly StageResult[];
  readonly humanDecisions: readonly HumanDecision[];
  readonly recordsById: ReadonlyMap<string, CanonicalRecord>;
  readonly protocolVersionsById: ReadonlyMap<string, string>;
}): Stage2RepilotSnapshot {
  const latestHuman = new Map<string, HumanDecision>();
  for (const hd of [...params.humanDecisions].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    latestHuman.set(hd.recordId, hd);
  }

  const report = computeModelVsHumanComparison({
    runId: params.run.id,
    stage: 'STAGE_2',
    stageResults: params.deduped,
    humanDecisions: params.humanDecisions,
    recordsById: params.recordsById,
    protocolVersionsById: params.protocolVersionsById,
  });

  const evalPairs = report.items
    .filter((it) => !it.isNoModelDecision && it.hasHumanDecision && it.modelDecision && it.humanDecision)
    .map((it) => ({
      recordId: it.recordId,
      referenceDecision: it.humanDecision!,
      testDecision: it.modelDecision!,
    }));

  const postRunAdjudicatedShortIds = report.items
    .filter((it) => {
      if (it.isNoModelDecision || !it.hasHumanDecision) return false;
      const hd = latestHuman.get(it.recordId);
      return Boolean(hd && hd.createdAt >= params.run.createdAt);
    })
    .map((it) => it.recordId.slice(-8))
    .sort();

  const disagreementRecords: Stage2RepilotDisagreementRecord[] = report.items
    .filter(
      (it) =>
        !it.isNoModelDecision &&
        it.hasHumanDecision &&
        !it.isAgreement &&
        it.modelDecision &&
        it.humanDecision
    )
    .map((it) => ({
      shortId: it.recordId.slice(-8),
      recordId: it.recordId,
      modelDecision: it.modelDecision!,
      humanDecision: it.humanDecision!,
      humanCreatedAt: latestHuman.get(it.recordId)?.createdAt ?? null,
    }))
    .sort((a, b) => a.shortId.localeCompare(b.shortId));

  return {
    evaluatedCount: report.evaluatedCount,
    agreementCount: report.agreementCount,
    disagreementCount: report.disagreementCount,
    percentAgreement: report.percentAgreement,
    percentAgreementCi95: computeWilsonCi95(report.agreementCount, report.evaluatedCount),
    cohensKappa: report.cohensKappa,
    cohensKappaCi95: evalPairs.length > 0 ? computeKappaBootstrapCi95(evalPairs) : null,
    postRunAdjudicatedShortIds,
    disagreementRecords,
  };
}

export function buildStage2RepilotSummary(params: {
  readonly run: RunRecord;
  readonly protocolSemver: string;
  readonly deduped: readonly StageResult[];
  readonly stage2Human: readonly HumanDecision[];
  readonly recordsById: ReadonlyMap<string, CanonicalRecord>;
  readonly protocolVersionsById: ReadonlyMap<string, string>;
  readonly cutoffDateLocal?: string;
}): Stage2RepilotSummary {
  const cutoffDateLocal = params.cutoffDateLocal ?? REPILOT_ADJUDICATION_CUTOFF_DATE_LOCAL;
  const cutoffUtcIso = computeEuropeAmsterdamEndOfDayUtc(cutoffDateLocal);
  const cutoffMs = Date.parse(cutoffUtcIso);

  const finalHuman = params.stage2Human.filter((hd) => hd.mode === 'STANDARD' && Boolean(hd.decision));
  const atTheTimeHuman = finalHuman.filter((hd) => {
    const ts = Date.parse(hd.createdAt);
    return Number.isFinite(ts) && ts <= cutoffMs;
  });

  const atTheTime = computeSnapshot({
    run: params.run,
    deduped: params.deduped,
    humanDecisions: atTheTimeHuman,
    recordsById: params.recordsById,
    protocolVersionsById: params.protocolVersionsById,
  });

  const againstFinal = computeSnapshot({
    run: params.run,
    deduped: params.deduped,
    humanDecisions: finalHuman,
    recordsById: params.recordsById,
    protocolVersionsById: params.protocolVersionsById,
  });

  return {
    runId: params.run.id,
    protocolVersion: params.protocolSemver,
    totalRecordsInRun: params.deduped.length,
    adjudicationCutoffDateLocal: cutoffDateLocal,
    adjudicationCutoffUtcIso: cutoffUtcIso,
    atTheTime,
    againstFinal,
  };
}
