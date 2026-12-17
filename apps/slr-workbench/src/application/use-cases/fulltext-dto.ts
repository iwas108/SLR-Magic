import {
  type EffectiveRetrievalState,
  type FileMatchMethod,
  type FilePageText,
  type PrismaFullTextCounts,
  computeEffectiveRetrievalState,
} from '@/domain/fulltext/fulltext-rules';

export { computeEffectiveRetrievalState };
import type {
  FileCheckDecisionAction,
  FileCheckDecisionRecord,
  FileCheckRecord,
} from '@/domain/fulltext/pdf-checks';
import type { CanonicalRecord } from '@/domain/identification/types';
import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  FulltextRepositoryPort,
  IdentificationRepositoryPort,
  PdfTextExtractorPort,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
  ScreeningRepositoryPort,
  UnpaywallClientPort,
  PdfishClientPort,
} from '../ports';
import type { PdfishClassificationResult } from '@/domain/fulltext/pdfish-grouping';

export interface FulltextUseCaseDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly fulltexts: FulltextRepositoryPort;
  readonly pdfTextExtractor: PdfTextExtractorPort;
  readonly unpaywallClient: UnpaywallClientPort;
  readonly pdfishClient?: PdfishClientPort;
  readonly pdfLibraryDir?: string;
  readonly appSettings: AppSettingsRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly fileDerivatives?: {
    deleteByOriginalFileId?(projectId: string, originalFileId: string): ReadonlyArray<{ readonly derivedRelPath: string | null }>;
  };
}

export type FullTextSortField =
  | 'title'
  | 'year'
  | 'retrievalStatus'
  | 'checkStatus'
  | 'pages'
  | 'extractorVersion'
  | 'textQuality';

export type SortDirection = 'asc' | 'desc';

export type FullTextQueueFilter =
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

export interface FullTextFilterCounts {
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

export interface FullTextQueueItemDto {
  readonly record: CanonicalRecord;
  readonly retrieval: EffectiveRetrievalState;
  readonly fileCheck?: FileCheckRecord | null;
  readonly fileDecision?: FileCheckDecisionRecord | null;
  readonly extractorVersion?: number | null;
  readonly needsV2?: boolean;
  readonly extractedPageCount?: number;
  readonly isScreenedStage2Plus?: boolean;
}

export interface UnpaywallConfigDto {
  readonly enabled: boolean;
  readonly contactEmail: string;
}

export interface PdfishConfigDto {
  readonly enabled: boolean;
  readonly baseUrl: string;
  readonly batchId?: string;
}

export interface FullTextWorkbenchDto {
  readonly prismaCounts: PrismaFullTextCounts;
  readonly filterCounts?: FullTextFilterCounts;
  readonly totalAttachedFiles?: number;
  readonly totalCount?: number;
  readonly items: readonly FullTextQueueItemDto[];
  readonly availableReasons?: readonly string[];
  readonly selectedRecordId: string | null;
  readonly selectedItem?: FullTextQueueItemDto | null;
  readonly selectedFilePages: readonly FilePageText[];
  readonly unpaywallConfig: UnpaywallConfigDto;
  readonly pdfishConfig?: PdfishConfigDto;
  readonly nextCursor?: string | null;
  readonly prevCursor?: string | null;
  readonly hasNextPage?: boolean;
  readonly hasPrevPage?: boolean;
  readonly sortBy?: FullTextSortField;
  readonly sortDir?: SortDirection;
}

export interface DecideFileCheckInput {
  readonly fileId: string;
  readonly action: FileCheckDecisionAction;
  readonly note?: string;
}

export interface AttachManualFullTextInput {
  readonly recordId: string;
  readonly fileName: string;
  readonly rawContent: string | Buffer;
}

export interface BulkFolderMatchItemDto {
  readonly fileName: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly matchedBy: FileMatchMethod;
  readonly pageCount: number;
}

export interface SecondFileDto {
  readonly fileName: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly existingFileId: string;
  readonly existingFileName: string;
}

export type ProposalConfidence = 'HIGH' | 'LOW_CONFIDENCE' | 'AMBIGUOUS' | 'DUPLICATE';

export interface FolderMatchProposalItemDto {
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
  readonly confidence: ProposalConfidence;
  readonly isDuplicate: boolean;
  readonly isAmbiguous: boolean;
  readonly candidates: ReadonlyArray<{
    readonly recordId: string;
    readonly matchedBy: FileMatchMethod;
    readonly score: number;
  }>;
}

export interface FailedCheckItemDto {
  readonly fileName: string;
  readonly recordId?: string;
  readonly reason: string;
}

export interface BulkFolderMatchSummaryDto {
  readonly folderPath: string;
  readonly totalScanned: number;
  readonly matchedCount: number;
  readonly duplicateCount?: number;
  readonly ambiguousCount?: number;
  readonly secondFiles?: readonly SecondFileDto[];
  readonly unmatchedFiles: readonly string[];
  readonly failedChecks?: readonly FailedCheckItemDto[];
  readonly matches: readonly BulkFolderMatchItemDto[];
  readonly proposals: readonly FolderMatchProposalItemDto[];
}

export interface AcceptFolderMatchProposalsInput {
  readonly folderPath?: string;
  readonly methodFilter?: 'ALL' | 'DOI' | 'TITLE_SIMILARITY';
  readonly proposals?: ReadonlyArray<{
    readonly fileName: string;
    readonly recordId: string;
    readonly matchedBy?: FileMatchMethod;
    readonly isAmbiguous?: boolean;
    readonly confidence?: ProposalConfidence | string;
  }>;
}

export interface BatchUnpaywallLookupInput {
  readonly contactEmail?: string;
  readonly limit?: number;
  readonly delayMs?: number;
  readonly excludeRecordIds?: readonly string[];
}

export interface BatchUnpaywallErrorDetail {
  readonly recordId: string;
  readonly doi: string;
  readonly host: string;
  readonly httpStatus?: number;
  readonly message: string;
}

export interface BatchUnpaywallSummaryDto {
  readonly totalSoughtWithDoi: number;
  readonly alreadyRetrieved: number;
  readonly alreadyCached: number;
  readonly processed: number;
  readonly success: number;
  readonly paywalled: number;
  readonly notFound: number;
  readonly error: number;
  readonly foundAndAttached?: number;
  readonly oaLandingOnly?: number;
  readonly oaPreprintOnly?: number;
  readonly oaPdfNotDownloadable?: number;
  readonly closed?: number;
  readonly errors?: number;
  readonly processedRecordIds?: readonly string[];
  readonly haltedHosts?: readonly string[];
  readonly message?: string;
  readonly errorDetails?: readonly BatchUnpaywallErrorDetail[];
}

export interface MarkNotRetrievedInput {
  readonly recordId: string;
  readonly reason: string;
  readonly notes?: string;
}

export interface PdfishPreviewSummaryDto {
  readonly baseUrl: string;
  readonly summary: PdfishClassificationResult;
}

export interface PdfishImportResultDto {
  readonly attachedCount: number;
  readonly skippedCount: number;
  readonly failedChecksCount: number;
  readonly failedChecks: ReadonlyArray<{
    readonly fileName: string;
    readonly recordId: string;
    readonly reason: string;
  }>;
  readonly errors: ReadonlyArray<{
    readonly recordId: string;
    readonly reason: string;
  }>;
}

export interface PdfishRecordLookupResultDto {
  readonly recordId: string;
  readonly status: 'FOUND' | 'NOT_FOUND' | 'ERROR';
  readonly isValid: boolean;
  readonly retrievalStatus?: string;
  readonly validityReason: string;
  readonly title?: string;
  readonly doi?: string;
  readonly fileSizeBytes?: number;
  readonly pageCount?: number;
  readonly titleMatchScore?: number | null;
}

