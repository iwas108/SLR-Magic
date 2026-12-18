import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import type {
  JourneyHitlProvenanceEntry,
  JourneySnowballDescendant,
  JourneyStage4ExtractedField,
} from './detail-types';

export type {
  JourneyHitlProvenanceEntry,
  JourneySnowballDescendant,
  JourneyStage4ExtractedField,
};

export type JourneyArm = 'ALL' | 'DATABASES' | 'OTHER_METHODS';
export type JourneyScope = 'canonical' | 'all_with_dupes' | 'sources';

export type JourneyStepStatus =
  | 'PASSED'
  | 'EXCLUDED'
  | 'MERGED'
  | 'INVALID'
  | 'NOT_RETRIEVED'
  | 'PENDING'
  | 'NOT_ASSESSED'
  | 'COMPANION'
  | 'WITHHELD'
  | 'SKIPPED';

export type JourneyBucketId =
  | 'ALL'
  | 'db_identified'
  | 'db_removed_pre'
  | 'db_screened'
  | 'db_excluded_s1'
  | 'db_sought'
  | 'db_not_retrieved'
  | 'db_assessed'
  | 'db_excluded_s2'
  | 'db_included'
  | 'other_identified'
  | 'other_sought'
  | 'other_assessed'
  | 'other_included'
  | 'total_included'
  | 's3_appraised'
  | 's4_coded'
  | 's4_pending'
  | 's4_withheld'
  | 'post_import_merged';

export interface JourneyStepBadge {
  readonly stage: 'IN' | 'DEDUP' | 'S1' | 'RET' | 'S2' | 'S3' | 'S4';
  readonly status: JourneyStepStatus;
  readonly summary: string;
}

export interface JourneyRecordRowDto {
  readonly recordId: string;
  readonly shortId: string;
  readonly title: string;
  readonly authors: string;
  readonly year: number | null;
  readonly doi: string | null;
  readonly arm: 'DATABASES' | 'OTHER_METHODS';
  readonly sourceDb: string;
  readonly canonicalIntoId: string | null;
  readonly primaryStudyRecordId: string | null;
  readonly isBenchmark: boolean;
  readonly terminalBucket: JourneyBucketId;
  readonly terminalLabel: string;
  readonly primaryReason: string | null;
  readonly decisionActor: 'AI_ONLY' | 'HUMAN_CONFIRMED' | 'HUMAN_OVERRIDDEN' | 'UNSCREENED';
  readonly qaBand: string | null;
  readonly qaTotal?: number | null;
  readonly codingStatus: 'CODED' | 'PENDING' | 'WITHHELD_D38' | 'COMPANION_D23' | 'NA';
  readonly rCount: number | null;
  readonly buckets: readonly JourneyBucketId[];
  readonly steps: readonly JourneyStepBadge[];
}

export interface JourneySourceRowDto {
  readonly sourceRowId: string;
  readonly batchId: string;
  readonly batchFileName: string;
  readonly batchFileSha256: string;
  readonly searchId: string;
  readonly sourceDb: string;
  readonly searchArm: string;
  readonly prismaColumn: string;
  readonly rowIndex: number;
  readonly rawTitle: string;
  readonly rawDoi: string | null;
  readonly rawAuthors: string;
  readonly rawYear: number | null;
  readonly status: 'PRIMARY' | 'DUP_WITHIN_FILE' | 'DUP_EXISTING' | 'REMOVED_AUTOMATION' | 'INVALID';
  readonly matchedBy: string | null;
  readonly recordId: string | null;
  readonly canonicalRecordId: string | null;
}

export interface JourneyFlowNode {
  readonly id: JourneyBucketId;
  readonly column: number;
  readonly label: string;
  readonly count: number;
  readonly tone: 'neutral' | 'include' | 'exclude' | 'review';
}

export interface JourneyFlowLink {
  readonly id: string;
  readonly from: JourneyBucketId;
  readonly to: JourneyBucketId;
  readonly count: number;
  readonly tone: 'neutral' | 'include' | 'exclude' | 'review';
}

export interface JourneyFlowGraph {
  readonly arm: JourneyArm;
  readonly totalIngested: number;
  readonly preImportAutomationRemoved: number;
  readonly preImportOtherRemoved: number;
  readonly importDuplicatesRemoved: number;
  readonly postImportMergedCount: number;
  readonly reconciliationStatus: string;
  readonly prismaMetrics: Prisma2020FlowMetrics;
  readonly nodes: readonly JourneyFlowNode[];
  readonly links: readonly JourneyFlowLink[];
}

export interface RecordJourneyDetailDto {
  readonly recordId: string;
  readonly shortId: string;
  readonly title: string;
  readonly authors: string;
  readonly year: number | null;
  readonly venue: string;
  readonly doi: string | null;
  readonly arm: 'DATABASES' | 'OTHER_METHODS';
  readonly canonicalIntoId: string | null;
  readonly primaryStudyRecordId: string | null;
  readonly isBenchmark: boolean;
  readonly steps: readonly JourneyStepBadge[];
  readonly stage0Sources: ReadonlyArray<{
    readonly sourceRowId: string;
    readonly batchFileName: string;
    readonly batchFileSha256: string;
    readonly sourceDb: string;
    readonly searchArm: string;
    readonly prismaColumn: string;
    readonly searchDate: string;
    readonly rowIndex: number;
    readonly rawTitle: string;
    readonly rawDoi: string | null;
    readonly status: string;
    readonly matchedBy: string | null;
  }>;
  readonly snowballLinks: ReadonlyArray<{
    readonly id: string;
    readonly direction: string;
    readonly seedRecordId: string;
    readonly iterationId: string;
    readonly createdAt: string;
  }>;
  readonly dedupe: {
    readonly canonicalTargetId: string | null;
    readonly mergedChildren: ReadonlyArray<{ readonly id: string; readonly shortId: string; readonly title: string }>;
    readonly companionRecords: ReadonlyArray<{ readonly id: string; readonly shortId: string; readonly title: string }>;
    readonly decisions: ReadonlyArray<{
      readonly id: string;
      readonly action: string;
      readonly similarityScore: number | null;
      readonly actor: string;
      readonly reason: string | null;
      readonly createdAt: string;
    }>;
  };
  readonly stage1: JourneyStageScreeningProof | null;
  readonly retrieval: {
    readonly effectiveStatus: string;
    readonly notRetrievedReason: string | null;
    readonly files: ReadonlyArray<{
      readonly id: string;
      readonly fileName: string;
      readonly fileSha256: string;
      readonly sizeBytes: number;
      readonly pageCount: number | null;
      readonly matchedBy: string;
      readonly latestCheckStatus: string | null;
      readonly latestDecision: string | null;
      readonly latestDecisionNote: string | null;
    }>;
    readonly derivatives: ReadonlyArray<{
      readonly id: string;
      readonly ladderRung: string;
      readonly sourcePdfSha256: string;
      readonly derivedPdfSha256: string | null;
      readonly status: string;
    }>;
    readonly events: ReadonlyArray<{
      readonly id: string;
      readonly status: string;
      readonly source: string;
      readonly notRetrievedReason: string | null;
      readonly createdAt: string;
    }>;
  };
  readonly stage2: JourneyStageScreeningProof | null;
  readonly stage3: JourneyStageQualityProof | null;
  readonly stage4: {
    readonly status: 'CODED' | 'PENDING' | 'WITHHELD_D38' | 'COMPANION_D23' | 'NA';
    readonly primaryStudyRecordId: string | null;
    readonly coderType: string | null;
    readonly codebookVersion: string | null;
    readonly codebookSha256: string | null;
    readonly rCount: number | null;
    readonly mCount: number | null;
    readonly nCount: number | null;
    readonly rmnDimensions: Readonly<Record<string, string>> | null;
    readonly validationFlags: readonly string[];
    readonly supersessionCount: number;
    readonly humanNote?: string | null;
    readonly hostTier?: string | null;
    readonly topology?: string | null;
    readonly coreTriadR?: boolean | null;
    readonly extractedFields?: ReadonlyArray<JourneyStage4ExtractedField>;
  };
  readonly snowballDescendants?: ReadonlyArray<JourneySnowballDescendant>;
  readonly hitlProvenance?: ReadonlyArray<JourneyHitlProvenanceEntry>;
  readonly auditEvents: ReadonlyArray<{
    readonly id: string;
    readonly eventType: string;
    readonly createdAt: string;
    readonly summary: string;
    readonly payload?: Readonly<Record<string, unknown>> | null;
  }>;
}

export interface JourneyStageScreeningProof {
  readonly effectiveDecision: string;
  readonly actor: 'AI_ONLY' | 'HUMAN_CONFIRMED' | 'HUMAN_OVERRIDDEN' | 'UNSCREENED';
  readonly outcomeStatus: string;
  readonly primaryReason: string | null;
  readonly needsHuman: boolean;
  readonly aiRun: {
    readonly runId: string;
    readonly protocolSemver: string;
    readonly modelId: string;
    readonly thinkingLevel: string;
    readonly promptSha256: string;
    readonly createdAt: string;
  } | null;
  readonly criteria: ReadonlyArray<{
    readonly code: string;
    readonly status: string;
    readonly reasoning: string;
    readonly quotes: ReadonlyArray<{
      readonly text: string;
      readonly page: number | null;
      readonly matchStatus: string;
    }>;
  }>;
  readonly humanDecision: {
    readonly decision: string;
    readonly primaryReason: string | null;
    readonly rationale: string | null;
    readonly createdAt: string;
  } | null;
  readonly v1Reference: {
    readonly decision: string;
    readonly reason: string | null;
    readonly notes: string | null;
  } | null;
}

export interface JourneyStageQualityProof {
  readonly status: 'ASSESSED' | 'COMPANION_D23' | 'PENDING';
  readonly primaryStudyRecordId: string | null;
  readonly qaTotal: number | null;
  readonly qaMaxTotal?: number | null;
  readonly qaBand: string | null;
  readonly actor: 'AI_ONLY' | 'HUMAN_CONFIRMED' | 'HUMAN_OVERRIDDEN' | 'UNSCREENED';
  readonly items: ReadonlyArray<{
    readonly code: string;
    readonly score: string;
    readonly reasoning: string;
    readonly quote: string | null;
    readonly page: number | null;
  }>;
  readonly humanRationale: string | null;
}
