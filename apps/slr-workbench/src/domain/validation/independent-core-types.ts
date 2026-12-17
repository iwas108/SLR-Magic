export type SamplePoolScope = 'ALL_STAGE2_INCLUDES' | 'OTHER_METHODS_ONLY';

export interface ExclusionCandidateRecord {
  readonly id: string;
  readonly shortId: string;
  readonly title: string;
  readonly authors: string;
  readonly year: number | null;
  readonly venue: string;
  readonly doi?: string | null;
}

export interface IndependentCoreExcludedRecord {
  readonly recordId: string;
  readonly shortId: string;
  readonly title: string;
  readonly authors: string;
  readonly year: number | null;
  readonly reason: 'PILOT_SAMPLE' | 'MANUAL_EXCLUSION';
}

export type ReplacementPopulationSource =
  | 'STORED'
  | 'RECONSTRUCTED_VERIFIED'
  | 'FALLBACK';

export interface IndependentCoreMemberStatus {
  readonly sampleOrder: number;
  readonly recordId: string;
  readonly shortId: string;
  readonly title: string;
  readonly authors: string;
  readonly year: number | null;
  readonly hasBlindHumanCoding: boolean;
  readonly humanStatus: string | null;
  readonly hasAiCoding: boolean;
  readonly drawStatus: 'ACTIVE' | 'WITHDRAWN_INELIGIBLE';
  readonly isCurrentStage2Include: boolean;
  readonly drawnAt: string;
  readonly withdrawnReason: string | null;
  readonly withdrawnAt: string | null;
  readonly replacesSampleOrder: number | null;
  readonly replacesRecordId: string | null;
  readonly replacementReason: string | null;
  readonly replacementPopulationSource: ReplacementPopulationSource | null;
}

export interface IndependentCoreMetricRow {
  readonly metricId: string;
  readonly metricLabel: string;
  readonly category: 'RMN_OVERALL' | 'RMN_DIMENSION' | 'SINGLE_CHOICE' | 'HARDWARE_HOST';
  readonly n: number;
  readonly agreedCount: number;
  readonly agreementRate: number;
  readonly cohensKappa: number | null;
  readonly disagreementsCount: number;
  readonly status: 'VERIFIED' | 'NEEDS_REVIEW';
}

export interface IndependentCoreDisagreement {
  readonly recordId: string;
  readonly shortId: string;
  readonly recordTitle: string;
  readonly metricId: string;
  readonly metricLabel: string;
  readonly humanValue: string;
  readonly aiValue: string;
}

export interface IndependentCoreAgreementReport {
  readonly totalSamplePapers: number;
  readonly pairedPapers: number;
  readonly pendingBlindPapers: number;
  readonly isBlindComplete?: boolean;
  readonly metrics: readonly IndependentCoreMetricRow[];
  readonly disagreements: readonly IndependentCoreDisagreement[];
}

export interface IndependentCorePoolReadiness {
  readonly poolScope: SamplePoolScope;
  readonly totalOtherMethodsCanonical: number;
  readonly eligiblePoolCount: number;
  readonly awaitingStage1Count: number;
  readonly awaitingRetrievalCount: number;
  readonly awaitingStage2Count: number;
  readonly notAssessedStage2Count: number;
  readonly includesWithoutEligiblePdfCount: number;
  readonly includesWithoutAiStage4Count: number;
  readonly excludedExposedBeforeCutoffCount: number;
  readonly excludedSupersededMemberCount: number;
  readonly excludedPilotCount: number;
  readonly excludedOutOfScopeIdCount: number;
  readonly totalAwaitingCount: number;
  readonly hasAwaitingWork: boolean;
  readonly isReadyToFreeze: boolean;
}

export interface SupersededIndependentCoreSampleSummary {
  readonly id: string;
  readonly seed: string;
  readonly targetSize: number;
  readonly populationSize: number;
  readonly poolScope: SamplePoolScope | null;
  readonly createdAt: string;
  readonly supersededAt: string;
  readonly supersededByDecision: string | null;
  readonly supersededReason: string | null;
  readonly activeCount: number;
  readonly withdrawnCount: number;
  readonly pairedPapers: number;
  readonly members: readonly IndependentCoreMemberStatus[];
}
