import type {
  BenchmarkRecallReport, BinaryAgreementReport, CodingCheckReport, ExclusionAuditReport,
  IndependentCoreCheckState, RepeatRunCriterionStat, SampleRecord,
  Stage2PilotV1ComparisonSummary, Stage2RepilotSummary, V1ComparisonReport,
} from '../validation/types';
import { computeClopperPearsonExactUpper95, computeWilsonCi95 } from '../validation/agreement-intervals';
import { appendIndependentCoreValidationRows } from './validation-results-independent-core';
import {
  appendBenchmarkRecallRows,
  appendStage2PilotRows,
  type ValidationResultCsvRowParams,
} from './validation-results-sections';

export const VALIDATION_RESULTS_CSV_HEADER =
  'Category,Metric,Cohort,N,K,Estimate,CI_Lower,CI_Upper,CI_Type,Clopper_Pearson_Upper_95,Notes';

export interface ValidationResultsExportInput {
  readonly samples: readonly SampleRecord[];
  readonly selectedSample?: SampleRecord | null;
  readonly exclusionAuditReport?: ExclusionAuditReport | null;
  readonly stage1ExclusionAuditReport?: ExclusionAuditReport | null;
  readonly stage2ExclusionAuditReport?: ExclusionAuditReport | null;
  readonly benchmarkRecall?: BenchmarkRecallReport | null;
  readonly aiVsHumanStage1?: BinaryAgreementReport | null;
  readonly aiVsHumanStage2?: BinaryAgreementReport | null;
  readonly intraRaterStage1?: BinaryAgreementReport | null;
  readonly repeatRunStage1?: BinaryAgreementReport | null;
  readonly repeatRunCriteriaStage1?: readonly RepeatRunCriterionStat[];
  readonly v1ComparisonStage1?: V1ComparisonReport | null;
  readonly v1ComparisonStage2?: V1ComparisonReport | null;
  readonly stage2PilotV1Comparison?: Stage2PilotV1ComparisonSummary | null;
  readonly stage2Repilot?: Stage2RepilotSummary | null;
  readonly codingCheckReport?: CodingCheckReport | null;
  readonly independentCoreCheck?: IndependentCoreCheckState | null;
}

function escapeCsv(val: string | number): string {
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function normRate(val: number): number {
  return val > 1 ? val / 100 : val;
}

export function generateValidationResultsCsv(wb: ValidationResultsExportInput): string {
  const lines: string[] = [];

  function addRow(params: ValidationResultCsvRowParams): void {
    lines.push(
      [
        escapeCsv(params.category),
        escapeCsv(params.metric),
        escapeCsv(params.cohort),
        escapeCsv(params.n),
        escapeCsv(params.k),
        escapeCsv(params.estimate),
        escapeCsv(params.lower),
        escapeCsv(params.upper),
        escapeCsv(params.ciType),
        escapeCsv(params.clopperPearsonUpper95 ?? ''),
        escapeCsv(params.notes),
      ].join(',')
    );
  }

  // 1. Benchmark Recall
  appendBenchmarkRecallRows(wb.benchmarkRecall, addRow);

  // 2. Stage 1 Exclusion Audit
  const isSelectedS2 = wb.selectedSample?.sampleType === 'STAGE2_EXCLUSION_AUDIT' || wb.selectedSample?.stage === 'STAGE_2';
  const s1AuditSample = wb.samples.find((s) => s.sampleType === 'STAGE1_EXCLUSION_AUDIT');
  const s1AuditRep = wb.stage1ExclusionAuditReport ?? (!isSelectedS2 && wb.exclusionAuditReport ? wb.exclusionAuditReport : null);
  if (s1AuditRep) {
    addRow({
      category: 'Stage 1 Exclusion Audit',
      metric: 'False Negative Rate (Exclusion Audit)',
      cohort: `Excluded records (n=${s1AuditRep.targetSize})`,
      n: s1AuditRep.targetSize,
      k: s1AuditRep.falseNegativeCount,
      estimate: s1AuditRep.estimatedFnRate.toFixed(4),
      lower: s1AuditRep.estimatedFnRateCi95.lower.toFixed(4),
      upper: s1AuditRep.estimatedFnRateCi95.upper.toFixed(4),
      ciType: 'Wilson 95% (two-sided)',
      clopperPearsonUpper95: s1AuditRep.exactUpper95.toFixed(4),
      notes: `Seed: ${s1AuditRep.seed}; completed ${s1AuditRep.completedCount}/${s1AuditRep.targetSize}; k=${s1AuditRep.falseNegativeCount} false negatives; Clopper_Pearson_Upper_95 is exact one-sided 95% upper bound`,
    });
  } else if (s1AuditSample) {
    const wilson = computeWilsonCi95(0, s1AuditSample.targetSize);
    const upper95 = computeClopperPearsonExactUpper95(0, s1AuditSample.targetSize);
    addRow({
      category: 'Stage 1 Exclusion Audit',
      metric: 'False Negative Rate (Exclusion Audit)',
      cohort: `Excluded records (n=${s1AuditSample.targetSize})`,
      n: s1AuditSample.targetSize,
      k: 0,
      estimate: '0.0000',
      lower: wilson.lower.toFixed(4),
      upper: wilson.upper.toFixed(4),
      ciType: 'Wilson 95% (two-sided)',
      clopperPearsonUpper95: upper95.toFixed(4),
      notes: `Seed: ${s1AuditSample.seed}; audit sample kind: STAGE1_EXCLUSION_AUDIT; Clopper_Pearson_Upper_95 is exact one-sided 95% upper bound`,
    });
  }

  // 3. Repeat-Run Agreement & Kappa
  if (wb.repeatRunStage1) {
    const rep = wb.repeatRunStage1;
    addRow({
      category: 'Repeat Run Agreement',
      metric: 'Stage 1 Overall Percent Agreement',
      cohort: '5% repeat sample',
      n: rep.matrix.total,
      k: rep.matrix.fp + rep.matrix.fn,
      estimate: normRate(rep.percentAgreement).toFixed(4),
      lower: normRate(rep.percentAgreementCi95.lower).toFixed(4),
      upper: normRate(rep.percentAgreementCi95.upper).toFixed(4),
      ciType: 'Wilson 95%',
      notes: `${rep.matrix.tp + rep.matrix.tn}/${rep.matrix.total} concordant decisions`,
    });

    addRow({
      category: 'Repeat Run Agreement',
      metric: "Stage 1 Cohen's Kappa",
      cohort: '5% repeat sample',
      n: rep.matrix.total,
      k: rep.matrix.fp + rep.matrix.fn,
      estimate: rep.cohensKappa !== null ? rep.cohensKappa.toFixed(4) : '',
      lower: rep.cohensKappaCi95 ? rep.cohensKappaCi95.lower.toFixed(4) : '',
      upper: rep.cohensKappaCi95 ? rep.cohensKappaCi95.upper.toFixed(4) : '',
      ciType: 'Bootstrap 95% (1000 resamples)',
      notes: 'Bootstrap seed stored; agreement metric: Cohen Kappa',
    });

    for (const crit of wb.repeatRunCriteriaStage1 ?? []) {
      addRow({
        category: 'Repeat Run Criteria Agreement',
        metric: `Stage 1 ${crit.criterion} Percent Agreement`,
        cohort: '5% repeat sample',
        n: crit.agreement.matrix.total,
        k: crit.agreement.matrix.fp + crit.agreement.matrix.fn,
        estimate: normRate(crit.agreement.percentAgreement).toFixed(4),
        lower: normRate(crit.agreement.percentAgreementCi95.lower).toFixed(4),
        upper: normRate(crit.agreement.percentAgreementCi95.upper).toFixed(4),
        ciType: 'Wilson 95%',
        notes: `EC criterion: ${crit.criterion}`,
      });
    }
  }

  // 4. Stage 2 Pilot & Re-Pilot Agreement
  appendStage2PilotRows(
    {
      stage2PilotV1Comparison: wb.stage2PilotV1Comparison,
      v1ComparisonStage2: wb.v1ComparisonStage2,
      stage2Repilot: wb.stage2Repilot,
    },
    addRow
  );

  // 5. Stage 2 Exclusion Audit
  const s2Audit = wb.samples.find((s) => s.sampleType === 'STAGE2_EXCLUSION_AUDIT');
  const s2AuditRep = wb.stage2ExclusionAuditReport ?? (isSelectedS2 && wb.exclusionAuditReport ? wb.exclusionAuditReport : null);
  if (s2AuditRep) {
    addRow({
      category: 'Stage 2 Exclusion Audit',
      metric: 'False Negative Rate (Exclusion Audit)',
      cohort: `Stage 2 exclusions (n=${s2AuditRep.targetSize})`,
      n: s2AuditRep.targetSize,
      k: s2AuditRep.falseNegativeCount,
      estimate: s2AuditRep.estimatedFnRate.toFixed(4),
      lower: s2AuditRep.estimatedFnRateCi95.lower.toFixed(4),
      upper: s2AuditRep.estimatedFnRateCi95.upper.toFixed(4),
      ciType: 'Wilson 95% (two-sided)',
      clopperPearsonUpper95: s2AuditRep.exactUpper95.toFixed(4),
      notes: `Seed: ${s2AuditRep.seed}; completed ${s2AuditRep.completedCount}/${s2AuditRep.targetSize}; k=${s2AuditRep.falseNegativeCount} false negatives; Clopper_Pearson_Upper_95 is exact one-sided 95% upper bound`,
    });
  } else if (s2Audit) {
    const wilson = computeWilsonCi95(0, s2Audit.targetSize);
    const upper95 = computeClopperPearsonExactUpper95(0, s2Audit.targetSize);
    addRow({
      category: 'Stage 2 Exclusion Audit',
      metric: 'False Negative Rate (Exclusion Audit)',
      cohort: `Stage 2 exclusions (n=${s2Audit.targetSize})`,
      n: s2Audit.targetSize,
      k: 0,
      estimate: '0.0000',
      lower: wilson.lower.toFixed(4),
      upper: wilson.upper.toFixed(4),
      ciType: 'Wilson 95% (two-sided)',
      clopperPearsonUpper95: upper95.toFixed(4),
      notes: `Seed: ${s2Audit.seed}; audit sample kind: STAGE2_EXCLUSION_AUDIT; Clopper_Pearson_Upper_95 is exact one-sided 95% upper bound`,
    });
  }

  // 6. Blind Coding Check per Field
  if (wb.codingCheckReport?.items) {
    for (const item of wb.codingCheckReport.items) {
      addRow({
        category: 'Blind Coding Check',
        metric: `Field: ${item.fieldId} (${item.fieldLabel})`,
        cohort: `${item.doubleCodedCount} double-coded studies`,
        n: item.doubleCodedCount,
        k: Math.max(0, item.doubleCodedCount - item.agreedCount),
        estimate: normRate(item.agreementRate).toFixed(4),
        lower: '',
        upper: '',
        ciType: 'AI-assisted consistency (not kappa)',
        notes: `Agreed = ${item.agreedCount}/${item.doubleCodedCount}; corrections = ${item.correctionsCount}; type = ${item.fieldType}`,
      });
    }
  }

  appendIndependentCoreValidationRows(wb.independentCoreCheck, addRow);

  return [VALIDATION_RESULTS_CSV_HEADER, ...lines].join('\r\n');
}
