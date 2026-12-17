import type {
  BenchmarkRecallReport,
  BinaryAgreementReport,
  CodingCheckReport,
  ConfidenceInterval95,
  ExclusionAuditReport,
  IndependentCoreCheckState,
  SampleRecord,
  Stage2RepilotSummary,
  V1ComparisonReport,
} from '../validation/types';

export interface D23CompanionLinkSummary {
  readonly companionRecordId: string;
  readonly companionShortId: string;
  readonly companionTitle: string;
  readonly primaryStudyRecordId: string;
  readonly primaryShortId: string;
  readonly primaryTitle: string;
}

export interface ReportsValidationSummary {
  readonly benchmarkRecall: {
    readonly stage1Included: number;
    readonly totalBenchmarks: number;
    readonly databaseTotal: number;
    readonly databaseRecalled: number;
    readonly nonDatabaseTarget: number;
    readonly citationChasingRecovered: number;
    readonly citationChasingStage1Included: number;
    readonly stage1Recall: number;
    readonly stage1RecallCi95: ConfidenceInterval95;
    readonly ciMethod: 'Wilson 95% CI';
    readonly passTarget: boolean;
  } | null;
  readonly stage1Agreement: {
    readonly repeatRun: {
      readonly n: number;
      readonly percentAgreement: number;
      readonly percentAgreementCi95: ConfidenceInterval95;
      readonly ciMethod: 'Wilson 95% CI';
      readonly cohensKappa: number | null;
      readonly cohensKappaCi95: ConfidenceInterval95 | null;
      readonly kappaCiMethod: 'Bootstrap 95% CI';
      readonly seed: string | null;
    } | null;
    readonly aiVsHuman: {
      readonly n: number;
      readonly percentAgreement: number;
      readonly percentAgreementCi95: ConfidenceInterval95;
      readonly ciMethod: 'Wilson 95% CI';
      readonly cohensKappa: number | null;
    } | null;
  };
  readonly stage2Agreement: {
    readonly aiVsHuman: {
      readonly n: number;
      readonly percentAgreement: number;
      readonly percentAgreementCi95: ConfidenceInterval95;
      readonly ciMethod: 'Wilson 95% CI';
      readonly cohensKappa: number | null;
    } | null;
    readonly v1Pilot: {
      readonly n: number;
      readonly percentAgreement: number;
      readonly disagreementsCount: number;
    } | null;
    readonly repilot: {
      readonly protocolVersion: string;
      readonly adjudicationCutoffDateLocal: string;
      readonly atTheTime: {
        readonly n: number;
        readonly agreementCount: number;
        readonly disagreementCount: number;
        readonly percentAgreement: number;
        readonly cohensKappa: number | null;
      };
      readonly againstFinal: {
        readonly n: number;
        readonly agreementCount: number;
        readonly disagreementCount: number;
        readonly percentAgreement: number;
        readonly cohensKappa: number | null;
      };
    } | null;
  };
  readonly stage1ExclusionAudit: {
    readonly sampleId: string;
    readonly seed: string;
    readonly targetSize: number;
    readonly completedCount: number;
    readonly falseNegativeCount: number;
    readonly estimatedFnRate: number;
    readonly estimatedFnRateCi95: ConfidenceInterval95;
    readonly fnCiMethod: 'Wilson 95% CI';
    readonly exactUpper95: number;
    readonly upperBoundMethod: 'Clopper-Pearson 95% one-sided upper bound';
  } | null;
  readonly stage4Pilot: {
    readonly label: 'AI-assisted consistency (not κ)';
    readonly seed: string | null;
    readonly totalPapers: number;
    readonly agreedFieldInstances: number;
    readonly totalFieldInstances: number;
    readonly fieldInstanceAgreement: number;
    readonly totalCorrections: number;
    readonly percentFieldsCorrected: number;
  } | null;
  readonly d38IndependentCore: {
    readonly status: 'NOT_DRAWN' | 'BLIND_LOCKED' | 'COMPLETE' | 'PENDING_PAIRING';
    readonly seed: string | null;
    readonly poolScope: string | null;
    readonly pairedPapers: number;
    readonly totalSamplePapers: number;
    readonly atomicAgreedCount: number;
    readonly atomicTotalChecks: number;
    readonly atomicAgreementRate: number | null;
    readonly rmnPooledAgreed: number;
    readonly rmnPooledTotal: number;
    readonly rmnPooledRate: number | null;
    readonly supersededSamplesCount: number;
    readonly supersededExcludedNote: string | null;
  } | null;
  readonly d23CompanionLinks: {
    readonly count: number;
    readonly links: ReadonlyArray<D23CompanionLinkSummary>;
  };
}

export interface BuildReportsValidationSummaryInput {
  readonly samples: readonly SampleRecord[];
  readonly benchmarkRecall?: BenchmarkRecallReport | null;
  readonly aiVsHumanStage1?: BinaryAgreementReport | null;
  readonly aiVsHumanStage2?: BinaryAgreementReport | null;
  readonly repeatRunStage1?: BinaryAgreementReport | null;
  readonly repeatRunSeed?: string | null;
  readonly v1ComparisonStage2?: V1ComparisonReport | null;
  readonly stage2Repilot?: Stage2RepilotSummary | null;
  readonly stage1ExclusionAuditReport?: ExclusionAuditReport | null;
  readonly codingCheckReport?: CodingCheckReport | null;
  readonly independentCoreCheck?: IndependentCoreCheckState | null;
  readonly d23CompanionLinks?: readonly D23CompanionLinkSummary[];
}
