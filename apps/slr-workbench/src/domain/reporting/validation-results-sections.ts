import { computeBenchmarkRecallSummary } from './benchmark-recall-summary';
import type {
  BenchmarkRecallReport,
  Stage2PilotV1ComparisonSummary,
  Stage2RepilotSnapshot,
  Stage2RepilotSummary,
  V1ComparisonReport,
} from '../validation/types';

export interface ValidationResultCsvRowParams {
  readonly category: string;
  readonly metric: string;
  readonly cohort: string;
  readonly n: number | string;
  readonly k: number | string;
  readonly estimate: number | string;
  readonly lower: number | string;
  readonly upper: number | string;
  readonly ciType: string;
  readonly clopperPearsonUpper95?: number | string;
  readonly notes: string;
}

export type ValidationResultAddRowFn = (params: ValidationResultCsvRowParams) => void;

function normRate(val: number): number {
  return val > 1 ? val / 100 : val;
}

export function appendBenchmarkRecallRows(
  bm: BenchmarkRecallReport | null | undefined,
  addRow: ValidationResultAddRowFn
): void {
  const s = computeBenchmarkRecallSummary(bm);
  if (!bm || !s) return;

  addRow({
    category: 'Benchmark Recall',
    metric: 'Databases Stage 1 Recall',
    cohort: `Database-indexed benchmarks (${s.dbTotal} of ${s.fullSetSize})`,
    n: s.dbTotal,
    k: s.dbMissed,
    estimate: s.dbRate.toFixed(4),
    lower: s.dbCi.lower.toFixed(4),
    upper: s.dbCi.upper.toFixed(4),
    ciType: 'Wilson 95%',
    notes: `${s.dbRecalled}/${s.dbTotal} database-indexed benchmarks passed Stage 1 (${s.nonDbTarget} of ${s.fullSetSize} not indexed in databases); pass: ${bm.stage1PassTarget}`,
  });

  addRow({
    category: 'Benchmark Recall',
    metric: 'Citation Chasing Recovery',
    cohort: `Non-database benchmarks (${s.nonDbTarget} of ${s.fullSetSize})`,
    n: s.nonDbTarget,
    k: Math.max(0, s.nonDbTarget - s.ccFound),
    estimate: s.nonDbTarget > 0 ? (s.ccFound / s.nonDbTarget).toFixed(4) : '',
    lower: s.ccCi ? s.ccCi.lower.toFixed(4) : '',
    upper: s.ccCi ? s.ccCi.upper.toFixed(4) : '',
    ciType: s.ccCi ? 'Wilson 95%' : 'Observed',
    notes: `${s.ccFound}/${s.nonDbTarget} recovered (${s.ccFoundByChasing} via citation chasing; ${s.ccStage1Inc} passed Stage 1); not found: ${Math.max(0, s.nonDbTarget - s.ccFound)}`,
  });

  for (const st of s.studies) {
    addRow({
      category: 'Benchmark Recall (Non-Database Study)',
      metric: `${st.shortLabel} (${st.key})`,
      cohort: st.recordId ?? 'NOT_FOUND',
      n: 1,
      k: st.found ? 0 : 1,
      estimate: st.found ? '1.0000' : '0.0000',
      lower: '',
      upper: '',
      ciType: 'Observed',
      notes: `Status: ${st.found ? 'FOUND' : 'NOT_FOUND'}; Source: ${st.foundVia ?? 'NONE'}; Record_ID: ${st.recordId ?? 'NONE'}; Stage1: ${st.stage1Decision}; Stage2: ${st.stage2Decision}; DOI: ${st.doi}; Title: ${st.title}`,
    });
  }

  addRow({
    category: 'Benchmark Recall',
    metric: 'Total Benchmark Recall (Full Set)',
    cohort: `Full benchmark set (${s.fullSetSize})`,
    n: s.fullSetSize,
    k: Math.max(0, s.fullSetSize - s.totalRecalled),
    estimate: s.fullSetSize > 0 ? s.totalRate.toFixed(4) : '',
    lower: s.totalCi ? s.totalCi.lower.toFixed(4) : '',
    upper: s.totalCi ? s.totalCi.upper.toFixed(4) : '',
    ciType: s.totalCi ? 'Wilson 95%' : 'Observed',
    notes: `${s.totalRecalled}/${s.fullSetSize} recalled at Stage 1 (${s.dbRecalled}/${s.dbTotal} database-indexed + ${s.ccStage1Inc}/${s.nonDbTarget} non-database Stage 1 included; ${s.dbTotal + s.ccFound}/${s.fullSetSize} identified overall). Stage 2 exclusions are eligibility decisions, not Stage 1 benchmark false negatives.`,
  });
}

export function appendStage2PilotRows(
  params: {
    readonly stage2PilotV1Comparison?: Stage2PilotV1ComparisonSummary | null;
    readonly v1ComparisonStage2?: V1ComparisonReport | null;
    readonly stage2Repilot?: Stage2RepilotSummary | null;
  },
  addRow: ValidationResultAddRowFn
): void {
  const s2Comp = params.stage2PilotV1Comparison?.comparison ?? params.v1ComparisonStage2;
  if (s2Comp && s2Comp.agreement.matrix.total > 0) {
    const n = s2Comp.agreement.matrix.total;
    const s2Disagreements = s2Comp.items.filter((i) => !i.isAgreement).length;
    const agreed = n - s2Disagreements;
    const cohortLabel = params.stage2PilotV1Comparison
      ? params.stage2PilotV1Comparison.protocolVersion
        ? `Stage 2 Pilot (v${params.stage2PilotV1Comparison.protocolVersion}, ${n} records)`
        : `Stage 2 Pilot (${n} records)`
      : `Stage 2 v1 Comparison (${n} records)`;
    const counts = s2Comp.disagreementCounts;
    const breakdown = counts
      ? ` (prompt_error=${counts.PROMPT_ERROR}, intended_d1_d5=${counts.INTENDED_D1_D5}, v1_error=${counts.V1_ERROR}, unclassified=${counts.UNCLASSIFIED})`
      : ' (labeled prompt error / intended change)';

    addRow({
      category: 'Stage 2 Pilot Agreement',
      metric: 'v1 Reference Decision Concordance',
      cohort: cohortLabel,
      n,
      k: s2Disagreements,
      estimate: normRate(s2Comp.agreement.percentAgreement).toFixed(4),
      lower: normRate(s2Comp.agreement.percentAgreementCi95.lower).toFixed(4),
      upper: normRate(s2Comp.agreement.percentAgreementCi95.upper).toFixed(4),
      ciType: 'Wilson 95%',
      notes: `Agreed: ${agreed}/${n}; Disagreements: ${s2Disagreements}${breakdown}`,
    });

    addRow({
      category: 'Stage 2 Pilot Agreement',
      metric: "v1 Reference Cohen's Kappa",
      cohort: cohortLabel,
      n,
      k: s2Disagreements,
      estimate: s2Comp.agreement.cohensKappa !== null ? s2Comp.agreement.cohensKappa.toFixed(4) : '',
      lower: s2Comp.agreement.cohensKappaCi95 ? s2Comp.agreement.cohensKappaCi95.lower.toFixed(4) : '',
      upper: s2Comp.agreement.cohensKappaCi95 ? s2Comp.agreement.cohensKappaCi95.upper.toFixed(4) : '',
      ciType: 'Bootstrap 95% (1000 resamples)',
      notes: `Cohen Kappa for ${cohortLabel}`,
    });

    for (const item of s2Comp.items.filter((i) => !i.isAgreement)) {
      const notePrefix = item.disagreementLabel ? 'Note' : 'Reference_Notes';
      addRow({
        category: 'Stage 2 Pilot Disagreement',
        metric: item.disagreementLabel ?? 'UNCLASSIFIED',
        cohort: item.recordId,
        n: 1,
        k: 1,
        estimate: '',
        lower: '',
        upper: '',
        ciType: 'Disagreement Item',
        notes: `Classification: ${item.disagreementLabel ?? 'UNCLASSIFIED'}; ${notePrefix}: ${item.notes || 'None'}; v1: ${item.v1Decision}${item.v1ExclusionCode ? ` (${item.v1ExclusionCode})` : ''}; v2: ${item.v2Decision}${item.v2PrimaryCode ? ` (${item.v2PrimaryCode})` : ''}; Title: ${item.title}`,
      });
    }
  }

  if (params.stage2Repilot) {
    const rp = params.stage2Repilot;
    appendStage2RepilotSnapshotRows(
      rp,
      rp.atTheTime,
      `At the time (human decisions up to ${rp.adjudicationCutoffDateLocal})`,
      `cutoff ${rp.adjudicationCutoffUtcIso} (Europe/Amsterdam end-of-day ${rp.adjudicationCutoffDateLocal})`,
      addRow
    );
    appendStage2RepilotSnapshotRows(
      rp,
      rp.againstFinal,
      'Against final human decisions',
      'includes all Stage 2 human decisions',
      addRow
    );
  }
}

function appendStage2RepilotSnapshotRows(
  rp: Stage2RepilotSummary,
  snap: Stage2RepilotSnapshot,
  label: string,
  extraNote: string,
  addRow: ValidationResultAddRowFn
): void {
  if (snap.evaluatedCount <= 0) return;
  const rpCohort = `Stage 2 Re-Pilot (v${rp.protocolVersion}, ${snap.evaluatedCount} adjudicated records) — ${label}`;
  const diffShortIds = snap.disagreementRecords
    .map((d) => `${d.shortId} (AI ${d.modelDecision} vs Human ${d.humanDecision})`)
    .join(', ');
  addRow({
    category: 'Stage 2 Re-Pilot Agreement',
    metric: `Model vs Human Concordance (${label})`,
    cohort: rpCohort,
    n: snap.evaluatedCount,
    k: snap.disagreementCount,
    estimate: normRate(snap.percentAgreement).toFixed(4),
    lower: normRate(snap.percentAgreementCi95.lower).toFixed(4),
    upper: normRate(snap.percentAgreementCi95.upper).toFixed(4),
    ciType: 'Wilson 95%',
    notes: `Run ${rp.runId}; ${snap.agreementCount}/${snap.evaluatedCount} agreement; post-run adjudications: ${snap.postRunAdjudicatedShortIds.length}${snap.postRunAdjudicatedShortIds.length > 0 ? ` (${snap.postRunAdjudicatedShortIds.join(', ')})` : ''}${diffShortIds ? `; disagreements: ${diffShortIds}` : ''}; ${extraNote}; total records in run: ${rp.totalRecordsInRun}`,
  });

  addRow({
    category: 'Stage 2 Re-Pilot Agreement',
    metric: `Model vs Human Cohen's Kappa (${label})`,
    cohort: rpCohort,
    n: snap.evaluatedCount,
    k: snap.disagreementCount,
    estimate: snap.cohensKappa !== null ? snap.cohensKappa.toFixed(4) : '',
    lower: snap.cohensKappaCi95 ? snap.cohensKappaCi95.lower.toFixed(4) : '',
    upper: snap.cohensKappaCi95 ? snap.cohensKappaCi95.upper.toFixed(4) : '',
    ciType: 'Bootstrap 95% (1000 resamples)',
    notes: `Run ${rp.runId} (v${rp.protocolVersion}) model-vs-human Cohen Kappa (${label})`,
  });
}
