import type { MethodsLogIndependentCoreAudit, MethodsLogIndependentCoreSampleAudit } from './validation-results-independent-core';
import type { MethodsLogPrismaSummary } from './prisma-not-retrieved';

export interface StageTierMethodsLogSummary {
  readonly tier: string;
  readonly numberOfCalls: number;
  readonly firstCallDate: string;
  readonly lastCallDate: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly thinkingTokens: number;
  readonly totalCostUsd: number;
}

export interface StageProtocolVersionSummary {
  readonly version: string;
  readonly sha256: string;
  readonly numberOfCalls: number;
  readonly totalCostUsd: number;
  readonly firstCallDate: string;
  readonly lastCallDate: string;
}

export type SingleOrList<T> = T | readonly T[];

export interface StageMethodsLogSummary {
  readonly stage: string; readonly modelId: SingleOrList<string>;
  readonly tiersUsed: readonly string[];
  readonly tiers: readonly StageTierMethodsLogSummary[];
  readonly thinkingLevel: SingleOrList<string>;
  readonly temperature: SingleOrList<number | null>; readonly maxOutputTokens: SingleOrList<number | null>;
  readonly protocolVersions: readonly StageProtocolVersionSummary[];
  readonly codebookVersion: SingleOrList<string>;
  readonly firstCallDate: string; readonly lastCallDate: string; readonly numberOfCalls: number;
  readonly inputTokens: number; readonly outputTokens: number; readonly thinkingTokens: number;
  readonly totalCostUsd: number; readonly priceListDate: SingleOrList<string>;
}

export interface MethodsLogEntry {
  readonly stage: string;
  readonly runId: string;
  readonly runKind?: string;
  readonly protocolVersion: string;
  readonly promptHash: string;
  readonly modelId: string;
  readonly tier?: string;
  readonly callCount?: number;
  readonly tiersUsed?: readonly StageTierMethodsLogSummary[];
  readonly thinkingLevel: string;
  readonly temperature?: number | null;
  readonly maxOutputTokens?: number | null;
  readonly protocolSha256?: string;
  readonly codebookVersion?: string;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly recordsProcessed: number;
  readonly totalCostUsd: number;
  readonly promptTokensTotal: number;
  readonly candidateTokensTotal: number;
  readonly thinkingTokensTotal?: number;
  readonly priceListDate?: string;
  readonly notAssessedByReason?: Readonly<Record<string, number>>;
}

export interface MethodsLogPdfOptimizationEntry {
  readonly recordId: string;
  readonly originalFileId: string;
  readonly derivativeId: string;
  readonly originalSha256: string;
  readonly derivedSha256: string | null;
  readonly originalSizeBytes: number;
  readonly derivedSizeBytes: number | null;
  readonly pageCount: number;
  readonly method: string;
  readonly ladderRung: string | null;
  readonly status: string;
  readonly toolVersions: Record<string, unknown>;
  readonly validation: Record<string, unknown>;
  readonly confirmedBy: string | null;
  readonly confirmedAt: string | null;
  readonly usedInRunIds: readonly string[];
  readonly quoteVerificationSource: 'ORIGINAL_EXTRACTED_TEXT';
}

export type { MethodsLogIndependentCoreAudit, MethodsLogIndependentCoreSampleAudit, MethodsLogPrismaSummary };

export interface MethodsLogPayload {
  readonly stages: ReadonlyArray<StageMethodsLogSummary>;
  readonly methodsLog: ReadonlyArray<MethodsLogEntry>;
  readonly technicalErrorRemediation?: ReadonlyArray<Record<string, unknown>>;
  readonly pdfOptimizations?: ReadonlyArray<MethodsLogPdfOptimizationEntry>;
  readonly independentCoreCheckAudit?: MethodsLogIndependentCoreAudit;
  readonly prismaFlow?: MethodsLogPrismaSummary;
}

export interface ReplicationManifestCounts {
  readonly canonicalRecords: number;
  readonly stage1ScreenedRecords: number;
  readonly fulltextReportsAssessed: number;
  readonly studiesIncluded: number;
  readonly reportsOfIncludedStudies: number;
  readonly codingRecordsOfRecord: number;
  readonly otherMethodsRecordsIdentified: number;
}

export interface ReplicationManifest {
  readonly manifestVersion: '1.0';
  readonly archiveFormat?: 'zip' | 'json';
  readonly projectId: string;
  readonly projectName: string;
  readonly exportTimestamp: string;
  readonly protocolVersion: string;
  readonly protocolSha256: string;
  readonly stageProtocolVersions?: {
    readonly stage1?: string;
    readonly stage2?: string;
    readonly stage3?: string;
    readonly stage4?: string;
  };
  readonly blindLock?: {
    readonly active: boolean;
    readonly withheldRecordCount: number;
  };
  readonly counts: ReplicationManifestCounts;
  readonly files: ReadonlyArray<{
    readonly path: string;
    readonly sha256: string;
    readonly sizeBytes: number;
    readonly count?: number;
    readonly unit?: 'rows' | 'reports' | 'file';
  }>;
}
