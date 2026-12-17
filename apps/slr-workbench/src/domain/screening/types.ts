export type ScreeningStage = 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4';
export type RunKind = 'PRODUCTION' | 'PILOT' | 'REPEAT_SAMPLE' | 'CONNECTION_TEST';
export type LlmProviderName = 'GEMINI' | 'OLLAMA' | 'LOCAL_OPENAI' | 'OPENAI' | 'ANTHROPIC' | 'OPENROUTER' | 'MOCK';
export type RunThinkingLevel = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
export type ServiceTier = 'standard' | 'flex' | 'batch';
import type { BatchFallbackTier } from './batch-types';
export * from './batch-types';
export type RunStatus = 'QUEUED' | 'RUNNING' | 'PAUSING' | 'PAUSED' | 'PAUSED_CALIBRATION' | 'COMPLETED' | 'STOPPED_BUDGET' | 'FAILED' | 'CANCELLED';
export type JobStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
export type Stage1CriterionKey = string;
export type Stage2CriterionKey = string;
export type Stage3ItemKey = string;
export type ExclusionCode = string;
export type QaItemCode = string;
export type QuoteCriterionCode = ExclusionCode | QaItemCode;
export type CriterionViolationStatus = 'VIOLATED' | 'NOT_VIOLATED';
export type TwinLabel = 'DT_SELF' | 'DT_FUNCTIONAL_CANDIDATE' | 'UNCLEAR';
export type Stage2TwinLabel = 'DT_SELF' | 'DT_FUNCTIONAL' | 'NO_TWIN';
export type QaScoreString = string;
export type QaBand = 'HIGH' | 'MODERATE' | 'LOW';
export type ScreeningConfidence = 'HIGH' | 'LOW';
export type ScreeningDecision = 'INCLUDE' | 'EXCLUDE';
export type QuoteMatchType = 'EXACT' | 'FUZZY' | 'ELLIPSIS' | 'NORMALISED' | 'UNVERIFIED' | 'NOT_REQUIRED' | 'CHECK_IN_PDF_VISUAL' | 'TABLE_CELLS';
import type {
  QuoteLengthWarning,
  TechnicalErrorCode,
  TechnicalOutcomeStatus,
} from './technical-outcome-types';

export * from './technical-outcome-types';
export type NeedsHumanReason =
  | 'UNVERIFIED_QUOTE' | 'LOW_CONFIDENCE_EXCLUDE' | 'ABSTRACT_MISSING_EXCLUDE'
  | 'CRITERION_NEEDS_HUMAN' | 'GARBLED_FULLTEXT' | 'SCHEMA_REPAIR_EXHAUSTED'
  | 'INCOMPLETE_RESPONSE' | 'PDF_LIMIT_EXCEEDED' | 'VISUAL_QUOTE_CHECK'
  | 'MISSING_EVIDENCE' | 'OUTPUT_TOKEN_CUTOFF' | 'PDF_REMOVED_AFTER_SCREENING'
  | TechnicalErrorCode;

export * from './model-types';
export * from './stage-settings-types';

export interface StageQuoteLocationItem {
  readonly quote: string;
  readonly location: string;
}

export interface Stage1CriterionAssessment {
  readonly reasoning: string;
  readonly status: CriterionViolationStatus;
  readonly quote: string;
}

export interface Stage1Payload {
  readonly criteria: Readonly<Record<string, Stage1CriterionAssessment>>;
  readonly twin_label?: TwinLabel; readonly abstract_missing?: boolean; readonly confidence?: ScreeningConfidence;
}
export interface Stage2CriterionAssessment { readonly reasoning: string; readonly status: CriterionViolationStatus; readonly quotes: readonly StageQuoteLocationItem[]; readonly needs_human: boolean; }
export interface Stage2Payload {
  readonly criteria: Readonly<Record<string, Stage2CriterionAssessment>>;
  readonly twin_label?: Stage2TwinLabel; readonly hil?: boolean;
}
export interface Stage3ItemAssessment { readonly reasoning: string; readonly score: QaScoreString; readonly quotes: readonly StageQuoteLocationItem[]; }
export interface Stage3Payload { readonly items: Readonly<Record<string, Stage3ItemAssessment>>; }

export interface QuoteCheckResult {
  readonly criterionCode: QuoteCriterionCode;
  readonly quote: string;
  readonly location?: string;
  readonly quoteVerified: boolean;
  readonly matchType: QuoteMatchType;
  readonly similarityScore: number;
  readonly page: number | null;
  readonly matchStart?: number | null;
  readonly matchEnd?: number | null;
}

export interface AbsentPayload {
  readonly absent: true;
  readonly outcome?: TechnicalOutcomeStatus;
  readonly reason: 'OUTPUT_TOKEN_CUTOFF' | TechnicalErrorCode;
  readonly errorCode?: TechnicalErrorCode | string | null;
  readonly detail?: string | null;
  readonly remediatedFromStageResultId?: string;
  readonly previousDecision?: ScreeningDecision | null;
  readonly previousPrimaryCode?: ExclusionCode | null;
  readonly previousQaTotal?: number | null;
  readonly previousQaBand?: QaBand | null;
}

export type StagePayload =
  | Stage1Payload
  | Stage2Payload
  | Stage3Payload
  | AbsentPayload
  | Record<string, unknown>;

export interface Stage1DerivedResult {
  readonly decision: ScreeningDecision | null;
  readonly primaryCode: ExclusionCode | null;
  readonly allCodes: readonly ExclusionCode[];
  readonly needsHuman: boolean;
  readonly needsHumanReasons: readonly NeedsHumanReason[];
  readonly quoteChecks: readonly QuoteCheckResult[];
  readonly quoteLengthWarnings?: readonly QuoteLengthWarning[];
}

export type Stage2DerivedResult = Stage1DerivedResult;

export interface Stage3DerivedResult {
  readonly qaTotal: number | null;
  readonly qaBand: QaBand | null;
  readonly numericScores: Readonly<Record<Stage3ItemKey, number>>;
  readonly thresholdsUsed: { readonly highMin: number; readonly moderateMin: number };
  readonly needsHuman: boolean;
  readonly needsHumanReasons: readonly NeedsHumanReason[];
  readonly quoteChecks: readonly QuoteCheckResult[];
  readonly quoteLengthWarnings?: readonly QuoteLengthWarning[];
}

export interface RunRecord {
  readonly id: string;
  readonly projectId: string;
  readonly protocolVersionId: string;
  readonly stage: ScreeningStage;
  readonly runKind: RunKind;
  readonly provider: LlmProviderName;
  readonly providerLabel?: string;
  readonly modelId: string;
  readonly thinkingLevel: RunThinkingLevel;
  readonly temperature: number | null;
  readonly serviceTier: ServiceTier | null;
  readonly batchFallbackTier?: BatchFallbackTier | null;
  readonly maxOutputTokens: number | null;
  readonly stream?: boolean;
  readonly concurrency: number;
  readonly minDelayMs: number;
  readonly budgetCapUsd: number;
  readonly spentUsd: number;
  readonly status: RunStatus;
  readonly totalJobs: number;
  readonly completedJobs: number;
  readonly failedJobs: number;
  readonly promptSha256: string;
  readonly schemaSha256: string;
  readonly modelDataSha256: string | null;
  readonly pdfTokensPerPage: number | null;
  readonly countedInputTokens?: number | null;
  readonly modelSpecVersion?: number | null;
  readonly projectStageSettingsVersion?: number | null;
  readonly departureReason?: string | null;
  readonly missingUsageCount?: number;
  readonly sampleSeed?: string | null;
  readonly primaryRunId?: string | null;
  readonly sampleId?: string | null;
  readonly sourceRunId?: string | null;
  readonly extractorVersion?: number | null;
  readonly extractorV1FilesCount?: number | null;
  readonly extractorV2FilesCount?: number | null;
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
}

export interface JobRecord {
  readonly id: string;
  readonly projectId: string;
  readonly runId: string;
  readonly recordId: string;
  readonly status: JobStatus;
  readonly attempts: number;
  readonly lastError: string | null;
  readonly lastErrorCode?: string | null;
  readonly claimedBy?: string | null;
  readonly claimedAt?: string | null;
  readonly fallbackMode?: 'LIVE_STREAMING' | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface LlmCallRecord {
  readonly id: string;
  readonly projectId: string;
  readonly runId: string;
  readonly jobId: string;
  readonly recordId: string;
  readonly attemptNumber: number;
  readonly provider: LlmProviderName;
  readonly providerLabel?: string;
  readonly modelId: string;
  readonly thinkingLevel: RunThinkingLevel;
  readonly status: 'completed' | 'incomplete' | 'error' | 'not_sent';
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly interactionId: string | null;
  readonly serviceTier: ServiceTier | null;
  readonly temperature: number | null;
  readonly maxOutputTokens: number | null;
  readonly inputMethod: 'inline' | 'files' | 'text_only' | null;
  readonly pdfSha256: string | null;
  readonly derivativeId?: string | null;
  readonly originalFileSha256?: string | null;
  readonly uploadedFileSha256?: string | null;
  readonly fileUri: string | null;
  readonly requestHash: string;
  readonly rawResponseText: string;
  readonly rawRequestJson: string | null;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly thinkingTokens: number;
  readonly cachedTokens: number;
  readonly usageJson: string | null;
  readonly warning?: string | null;
  readonly costUsd: number;
  readonly durationMs: number;
  readonly streamed?: boolean;
  readonly segments?: number;
  readonly sdkVersion: string | null;
  readonly batchJobId?: string | null;
  readonly createdAt: string;
}

export interface StageResult {
  readonly id: string;
  readonly projectId: string;
  readonly runId: string;
  readonly llmCallId: string;
  readonly recordId: string;
  readonly stage: ScreeningStage;
  readonly payload: StagePayload;
  readonly derived: Stage1DerivedResult | Stage2DerivedResult | Stage3DerivedResult | Record<string, unknown>;
  readonly decision: ScreeningDecision | null;
  readonly primaryCode: ExclusionCode | null;
  readonly allCodes: readonly ExclusionCode[];
  readonly qaTotal: number | null;
  readonly qaBand: QaBand | null;
  readonly needsHuman: boolean;
  readonly needsHumanReasons: readonly NeedsHumanReason[];
  readonly quoteChecks: readonly QuoteCheckResult[];
  readonly outcomeStatus?: TechnicalOutcomeStatus;
  readonly errorCode?: string | null;
  readonly createdAt: string;
}

export type HumanDecisionMode = 'STANDARD' | 'BLIND_AUDIT' | 'INTRA_RATER';

export interface HumanDecision {
  readonly id: string;
  readonly projectId: string;
  readonly recordId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  readonly mode: HumanDecisionMode;
  readonly sampleId: string | null;
  readonly decision: ScreeningDecision | null;
  readonly primaryCode: ExclusionCode | null;
  readonly allCodes: readonly ExclusionCode[];
  readonly qaScoresJson: string | null;
  readonly qaTotal: number | null;
  readonly qaBand: QaBand | null;
  readonly rationale: string;
  readonly protocolVersionId?: string | null;
  readonly createdAt: string;
}

export interface EffectiveScreeningStatus {
  readonly recordId: string;
  readonly source: 'HUMAN' | 'AI' | 'UNSCREENED';
  readonly effectiveDecision: ScreeningDecision | null;
  readonly effectivePrimaryCode: ExclusionCode | null;
  readonly effectiveAllCodes: readonly ExclusionCode[];
  readonly effectiveQaTotal?: number | null;
  readonly effectiveQaBand?: QaBand | null;
  readonly needsHuman: boolean;
  readonly outcomeStatus?: TechnicalOutcomeStatus;
  readonly errorCode?: string | null;
  readonly latestStageResult: StageResult | null;
  readonly latestHumanDecision: HumanDecision | null;
}

export interface TokenCountRecord {
  readonly id: string;
  readonly projectId: string;
  readonly modelId: string;
  readonly stage: ScreeningStage;
  readonly recordId: string;
  readonly promptSha256: string;
  readonly inputTokens: number;
  readonly countedAt: string;
}

function formatKeyWithHyphen(key: string): string {
  const t = key.trim();
  if (!t || t.includes('-')) return t;
  const m = /^([A-Z]+?)(\d+)$/i.exec(t);
  return m ? `${m[1]}-${m[2]}` : t;
}
export const mapStage1KeyToExclusionCode = (k: Stage1CriterionKey): ExclusionCode => formatKeyWithHyphen(k);
export const mapStage2KeyToExclusionCode = (k: Stage2CriterionKey): ExclusionCode => formatKeyWithHyphen(k);
export const mapStage3KeyToQaCode = (k: Stage3ItemKey): QaItemCode => formatKeyWithHyphen(k);
export const mapCriterionKeyToExclusionCode = (k: Stage1CriterionKey | Stage2CriterionKey): ExclusionCode => formatKeyWithHyphen(k);
