import type { QuoteCheckResult } from '@/domain/screening/types';

export interface QuoteVerificationRecord {
  readonly id: string;
  readonly projectId: string;
  readonly stageResultId: string;
  readonly criterionCode: string;
  readonly quoteIndex: number;
  readonly verifierVersion: number;
  readonly extractorVersion: number;
  readonly matchType: string;
  readonly quoteVerified: boolean;
  readonly similarityScore: number;
  readonly page: number | null;
  readonly matchStart: number | null;
  readonly matchEnd: number | null;
  readonly createdAt: string;
}

export interface QuoteVerificationRepositoryPort {
  saveVerifications(
    projectId: string,
    verifications: readonly Omit<QuoteVerificationRecord, 'id' | 'createdAt'>[]
  ): void;

  findLatestForStageResult(
    projectId: string,
    stageResultId: string
  ): readonly QuoteVerificationRecord[];

  findVerificationsForStageResult(
    projectId: string,
    stageResultId: string,
    verifierVersion?: number
  ): readonly QuoteVerificationRecord[];

  findLatestForRun(
    projectId: string,
    runId: string
  ): readonly QuoteVerificationRecord[];

  findVerificationsForRun(
    projectId: string,
    runId: string,
    verifierVersion?: number
  ): readonly QuoteVerificationRecord[];

  appendStageResultForReverification(
    projectId: string,
    params: {
      readonly newId: string;
      readonly previousRow: RawStageResultForReverify;
      readonly needsHuman: boolean;
      readonly needsHumanReasons: readonly string[];
      readonly quoteChecks: readonly QuoteCheckResult[];
      readonly derivedJson: string;
      readonly createdAt: string;
    }
  ): void;

  listStage2ResultsForRun(
    projectId: string,
    runId: string
  ): readonly RawStageResultForReverify[];

  countAlreadyReverifiedStageResults(
    projectId: string,
    runId: string,
    verifierVersion: number,
    currentExtractorVersion?: number,
    v2FileIds?: ReadonlySet<string>
  ): number;

  findSupersededRecordIdsInRun?(
    projectId: string,
    runId: string
  ): ReadonlySet<string>;
}

export interface RawStageResultForReverify {
  readonly id: string;
  readonly projectId: string;
  readonly runId: string;
  readonly llmCallId: string;
  readonly recordId: string;
  readonly stage: string;
  readonly payloadJson: string;
  readonly derivedJson: string;
  readonly decision: string | null;
  readonly primaryCode: string | null;
  readonly allCodesJson: string;
  readonly qaTotal: number | null;
  readonly qaBand: string | null;
  readonly needsHuman: number;
  readonly needsHumanReasonsJson: string;
  readonly quoteChecksJson: string;
  readonly outcomeStatus: string | null;
  readonly errorCode: string | null;
  readonly createdAt: string;
}
