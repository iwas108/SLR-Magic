import type { BinaryAgreementReport, IndependentCoreCheckState } from '../validation/types';
import { computeBenchmarkRecallSummary } from './benchmark-recall-summary';
import type {
  BuildReportsValidationSummaryInput,
  D23CompanionLinkSummary,
  ReportsValidationSummary,
} from './validation-summary-types';

export type {
  BuildReportsValidationSummaryInput,
  D23CompanionLinkSummary,
  ReportsValidationSummary,
};

function buildD38Summary(
  check: IndependentCoreCheckState | null | undefined
): ReportsValidationSummary['d38IndependentCore'] {
  if (!check) return null;
  const superseded = check.supersededSamples ?? [];
  const supersededSamplesCount = superseded.length;
  const supersededExcludedNote =
    supersededSamplesCount > 0
      ? `${supersededSamplesCount} superseded sample${supersededSamplesCount === 1 ? '' : 's'} excluded from D38 statistics`
      : null;

  if (!check.sample) {
    return {
      status: check.preDrawBlindLockActive ? 'BLIND_LOCKED' : 'NOT_DRAWN',
      seed: null,
      poolScope: check.poolScope ?? null,
      pairedPapers: 0,
      totalSamplePapers: 0,
      atomicAgreedCount: 0,
      atomicTotalChecks: 0,
      atomicAgreementRate: null,
      rmnPooledAgreed: 0,
      rmnPooledTotal: 0,
      rmnPooledRate: null,
      supersededSamplesCount,
      supersededExcludedNote,
    };
  }

  if (check.isBlindComplete === false) {
    return {
      status: 'BLIND_LOCKED',
      seed: check.sample.seed,
      poolScope: check.sample.poolScope ?? check.poolScope ?? null,
      pairedPapers: 0,
      totalSamplePapers: check.activeCount,
      atomicAgreedCount: 0,
      atomicTotalChecks: 0,
      atomicAgreementRate: null,
      rmnPooledAgreed: 0,
      rmnPooledTotal: 0,
      rmnPooledRate: null,
      supersededSamplesCount,
      supersededExcludedNote,
    };
  }

  const report = check.report;
  if (!report || report.pairedPapers === 0) {
    return {
      status: 'PENDING_PAIRING',
      seed: check.sample.seed,
      poolScope: check.sample.poolScope ?? check.poolScope ?? null,
      pairedPapers: 0,
      totalSamplePapers: check.activeCount,
      atomicAgreedCount: 0,
      atomicTotalChecks: 0,
      atomicAgreementRate: null,
      rmnPooledAgreed: 0,
      rmnPooledTotal: 0,
      rmnPooledRate: null,
      supersededSamplesCount,
      supersededExcludedNote,
    };
  }

  const atomicRows = report.metrics.filter((m) => m.category !== 'RMN_OVERALL');
  const atomicAgreedCount = atomicRows.reduce((sum, m) => sum + m.agreedCount, 0);
  const atomicTotalChecks = atomicRows.reduce((sum, m) => sum + m.n, 0);
  const rmnRow = report.metrics.find((m) => m.category === 'RMN_OVERALL');
  const rmnPooledAgreed = rmnRow ? rmnRow.agreedCount : 0;
  const rmnPooledTotal = rmnRow ? rmnRow.n : 0;

  return {
    status: 'COMPLETE',
    seed: check.sample.seed,
    poolScope: check.sample.poolScope ?? check.poolScope ?? null,
    pairedPapers: report.pairedPapers,
    totalSamplePapers: check.activeCount,
    atomicAgreedCount,
    atomicTotalChecks,
    atomicAgreementRate: atomicTotalChecks > 0 ? atomicAgreedCount / atomicTotalChecks : null,
    rmnPooledAgreed,
    rmnPooledTotal,
    rmnPooledRate: rmnPooledTotal > 0 ? rmnPooledAgreed / rmnPooledTotal : null,
    supersededSamplesCount,
    supersededExcludedNote,
  };
}

function mapAgreementSummary(rep: BinaryAgreementReport | null | undefined) {
  if (!rep || rep.matrix.total === 0) return null;
  return {
    n: rep.matrix.total,
    percentAgreement: rep.percentAgreement,
    percentAgreementCi95: rep.percentAgreementCi95,
    ciMethod: 'Wilson 95% CI' as const,
    cohensKappa: rep.cohensKappa,
  };
}

export function buildReportsValidationSummary(
  input: BuildReportsValidationSummaryInput
): ReportsValidationSummary {
  const bm = input.benchmarkRecall;
  const bmSummary = computeBenchmarkRecallSummary(bm);
  const benchmarkRecall =
    bm && bmSummary && bmSummary.fullSetSize > 0
      ? {
          stage1Included: bmSummary.totalRecalled,
          totalBenchmarks: bmSummary.fullSetSize,
          databaseTotal: bmSummary.dbTotal,
          databaseRecalled: bmSummary.dbRecalled,
          nonDatabaseTarget: bmSummary.nonDbTarget,
          citationChasingRecovered: bmSummary.ccFound,
          citationChasingStage1Included: bmSummary.ccStage1Inc,
          stage1Recall: bmSummary.totalRate,
          stage1RecallCi95: bmSummary.totalCi ?? bm.stage1RecallCi95,
          ciMethod: 'Wilson 95% CI' as const,
          passTarget: bm.stage1PassTarget,
        }
      : null;

  const rep = input.repeatRunStage1;
  const repeatRun =
    rep && rep.matrix.total > 0
      ? {
          n: rep.matrix.total,
          percentAgreement: rep.percentAgreement,
          percentAgreementCi95: rep.percentAgreementCi95,
          ciMethod: 'Wilson 95% CI' as const,
          cohensKappa: rep.cohensKappa,
          cohensKappaCi95: rep.cohensKappaCi95 ?? null,
          kappaCiMethod: 'Bootstrap 95% CI' as const,
          seed: input.repeatRunSeed ?? null,
        }
      : null;

  const v1S2 = input.v1ComparisonStage2;
  const v1Pilot =
    v1S2 && v1S2.agreement.matrix.total > 0
      ? {
          n: v1S2.agreement.matrix.total,
          percentAgreement: v1S2.agreement.percentAgreement,
          disagreementsCount: v1S2.items.filter((i) => !i.isAgreement).length,
        }
      : null;

  const s1Audit = input.stage1ExclusionAuditReport;
  const stage1ExclusionAudit = s1Audit
    ? {
        sampleId: s1Audit.sampleId,
        seed: s1Audit.seed,
        targetSize: s1Audit.targetSize,
        completedCount: s1Audit.completedCount,
        falseNegativeCount: s1Audit.falseNegativeCount,
        estimatedFnRate: s1Audit.estimatedFnRate,
        estimatedFnRateCi95: s1Audit.estimatedFnRateCi95,
        fnCiMethod: 'Wilson 95% CI' as const,
        exactUpper95: s1Audit.exactUpper95,
        upperBoundMethod: 'Clopper-Pearson 95% one-sided upper bound' as const,
      }
    : null;

  const ccr = input.codingCheckReport;
  const stage4Pilot =
    ccr && ccr.totalPapers > 0
      ? {
          label: 'AI-assisted consistency (not κ)' as const,
          seed: ccr.sampleSeed ?? null,
          totalPapers: ccr.totalPapers,
          agreedFieldInstances: ccr.totalFieldInstances - ccr.totalCorrections,
          totalFieldInstances: ccr.totalFieldInstances,
          fieldInstanceAgreement: ccr.fieldInstanceAgreement,
          totalCorrections: ccr.totalCorrections,
          percentFieldsCorrected: ccr.percentFieldsCorrected,
        }
      : null;

  const links = input.d23CompanionLinks ?? [];
  return {
    benchmarkRecall,
    stage1Agreement: {
      repeatRun,
      aiVsHuman: mapAgreementSummary(input.aiVsHumanStage1),
    },
    stage2Agreement: {
      aiVsHuman: mapAgreementSummary(input.aiVsHumanStage2),
      v1Pilot,
      repilot: input.stage2Repilot
        ? {
            protocolVersion: input.stage2Repilot.protocolVersion,
            adjudicationCutoffDateLocal: input.stage2Repilot.adjudicationCutoffDateLocal,
            atTheTime: {
              n: input.stage2Repilot.atTheTime.evaluatedCount,
              agreementCount: input.stage2Repilot.atTheTime.agreementCount,
              disagreementCount: input.stage2Repilot.atTheTime.disagreementCount,
              percentAgreement: input.stage2Repilot.atTheTime.percentAgreement,
              cohensKappa: input.stage2Repilot.atTheTime.cohensKappa,
            },
            againstFinal: {
              n: input.stage2Repilot.againstFinal.evaluatedCount,
              agreementCount: input.stage2Repilot.againstFinal.agreementCount,
              disagreementCount: input.stage2Repilot.againstFinal.disagreementCount,
              percentAgreement: input.stage2Repilot.againstFinal.percentAgreement,
              cohensKappa: input.stage2Repilot.againstFinal.cohensKappa,
            },
          }
        : null,
    },
    stage1ExclusionAudit,
    stage4Pilot,
    d38IndependentCore: buildD38Summary(input.independentCoreCheck),
    d23CompanionLinks: { count: links.length, links },
  };
}
