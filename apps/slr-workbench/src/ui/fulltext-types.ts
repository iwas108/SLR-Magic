import type {
  EffectiveRetrievalState,
  FileMatchMethod,
  FilePageText,
  PrismaFullTextCounts,
} from '@/domain/fulltext/fulltext-rules';
import type {
  FileCheckDecisionRecord,
  FileCheckRecord,
} from '@/domain/fulltext/pdf-checks';
import type { CanonicalRecord } from '@/domain/identification/types';

export type FullTextSortFieldUi =
  | 'title'
  | 'year'
  | 'retrievalStatus'
  | 'checkStatus'
  | 'pages'
  | 'extractorVersion'
  | 'textQuality';

export type SortDirectionUi = 'asc' | 'desc';

export type FullTextQueueFilterUi =
  | 'ALL_SOUGHT'
  | 'ALL_ATTACHED'
  | 'PENDING'
  | 'RETRIEVED'
  | 'NOT_RETRIEVED'
  | 'EMPTY_DOI'
  | 'NEEDS_V2'
  | 'NEEDS_V3'
  | 'NO_TEXT'
  | 'NEEDS_CHECK'
  | 'HYGIENE_FLAGGED'
  | 'CHECK_OK'
  | 'CHECK_NEEDS_REVIEW'
  | 'CHECK_INVALID'
  | 'CONFIRMED_WITH_WARNINGS';

export interface FullTextFilterCountsUi {
  readonly allSought: number;
  readonly allAttached: number;
  readonly pending: number;
  readonly retrieved: number;
  readonly notRetrieved: number;
  readonly emptyDoi: number;
  readonly needsV2: number;
  readonly needsV3?: number;
  readonly noText: number;
  readonly needsCheck: number;
  readonly hygieneFlagged: number;
  readonly checkOk: number;
  readonly checkNeedsReview: number;
  readonly checkInvalid: number;
  readonly confirmedWithWarnings: number;
}

export interface FullTextQueueItemUiDto {
  readonly record: CanonicalRecord;
  readonly retrieval: EffectiveRetrievalState;
  readonly fileCheck?: FileCheckRecord | null;
  readonly fileDecision?: FileCheckDecisionRecord | null;
  readonly extractorVersion?: number | null;
  readonly needsV2?: boolean;
  readonly extractedPageCount?: number;
  readonly isScreenedStage2Plus?: boolean;
}

export interface UnpaywallConfigUiDto {
  readonly enabled: boolean;
  readonly contactEmail: string;
}

export interface FullTextWorkbenchUiDto {
  readonly prismaCounts: PrismaFullTextCounts;
  readonly filterCounts?: FullTextFilterCountsUi;
  readonly totalAttachedFiles?: number;
  readonly totalCount?: number;
  readonly items: readonly FullTextQueueItemUiDto[];
  readonly availableReasons?: readonly string[];
  readonly selectedRecordId: string | null;
  readonly selectedItem?: FullTextQueueItemUiDto | null;
  readonly selectedFilePages: readonly FilePageText[];
  readonly unpaywallConfig: UnpaywallConfigUiDto;
  readonly pdfishConfig?: { readonly enabled: boolean; readonly baseUrl: string; readonly batchId?: string };
  readonly nextCursor?: string | null;
  readonly prevCursor?: string | null;
  readonly hasNextPage?: boolean;
  readonly hasPrevPage?: boolean;
  readonly sortBy?: FullTextSortFieldUi;
  readonly sortDir?: SortDirectionUi;
}

export type ProposalConfidenceUi = 'HIGH' | 'LOW_CONFIDENCE' | 'AMBIGUOUS' | 'DUPLICATE';

export interface FolderMatchProposalUiDto {
  readonly proposalId: string;
  readonly fileName: string;
  readonly relativePath: string;
  readonly fileSha256: string;
  readonly sizeBytes: number;
  readonly pageCount: number;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly matchedBy: FileMatchMethod;
  readonly score: number;
  readonly confidence: ProposalConfidenceUi;
  readonly isDuplicate: boolean;
  readonly isAmbiguous: boolean;
  readonly candidates: ReadonlyArray<{ readonly recordId: string; readonly matchedBy: FileMatchMethod; readonly score: number; }>;
}

export interface SecondFileUiDto {
  readonly fileName: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly existingFileId?: string;
  readonly existingFileName?: string;
}

export interface FailedCheckUiDto {
  readonly fileName: string;
  readonly recordId?: string;
  readonly reason: string;
}

export interface BulkFolderMatchSummaryUiDto {
  readonly folderPath: string;
  readonly totalScanned: number;
  readonly matchedCount: number;
  readonly duplicateCount?: number;
  readonly ambiguousCount?: number;
  readonly secondFiles?: readonly SecondFileUiDto[];
  readonly unmatchedFiles: readonly string[];
  readonly failedChecks?: readonly FailedCheckUiDto[];
  readonly matches: ReadonlyArray<{
    readonly fileName: string;
    readonly recordId: string;
    readonly recordTitle: string;
    readonly matchedBy: FileMatchMethod;
    readonly pageCount: number;
  }>;
  readonly proposals?: readonly FolderMatchProposalUiDto[];
}

export interface UnpaywallLookupResultUiDto {
  readonly recordId: string;
  readonly retrieved: boolean;
  readonly oaUrl: string | null;
  readonly reason: string;
}
