import type {
  FilePageText,
  RetrievalEvent,
  StoredFile,
} from '@/domain/fulltext/fulltext-rules';
import type {
  FileCheckDecisionRecord,
  FileCheckRecord,
} from '@/domain/fulltext/pdf-checks';

export interface FileTextSummary {
  readonly fileId: string;
  readonly extractorVersion: number;
  readonly pageCount: number;
  readonly totalChars: number;
}

export interface ExtractedDocumentContent {
  readonly pageCount: number;
  readonly metadataDoi: string | null;
  readonly pages: ReadonlyArray<{
    readonly pageNumber: number;
    readonly textRaw: string;
  }>;
  readonly extractorVersion?: number;
  readonly extractionFailed?: boolean;
}

export interface ScannedFolderCandidateFile {
  readonly fileName: string;
  readonly relativePath: string;
  readonly sizeBytes: number;
  readonly fileSha256: string;
  readonly pageCount: number;
  readonly metadataDoi: string | null;
  readonly pages: ReadonlyArray<{
    readonly pageNumber: number;
    readonly textRaw: string;
  }>;
  readonly extractionFailed?: boolean;
}

export interface FulltextRepositoryPort {
  listFiles(projectId: string): StoredFile[];
  findFileById(projectId: string, fileId: string): StoredFile | null;
  deleteFile(projectId: string, fileId: string, deletedAt?: string): void;
  softDeleteFileWithEvent(projectId: string, fileId: string, event: RetrievalEvent, deletedAt?: string): void;
  isRecordScreenedStage2Plus(projectId: string, recordId: string): boolean;
  getScreenedStage2PlusRecordIds(projectId: string): Set<string>;
  findLatestFileByRecord(
    projectId: string,
    recordId: string
  ): StoredFile | null;
  findLatestAnyFileByRecord(
    projectId: string,
    recordId: string
  ): StoredFile | null;
  listFileTextsByFile(
    projectId: string,
    fileId: string,
    extractorVersion?: number
  ): FilePageText[];
  listAllFileTexts(projectId: string): FilePageText[];
  insertFileTexts(projectId: string, pageTexts: readonly FilePageText[]): void;
  deleteFileTextsByVersion(projectId: string, fileId: string, extractorVersion: number): void;
  listRetrievalEvents(projectId: string): RetrievalEvent[];
  insertFileWithTextsAndEvent(
    projectId: string,
    file: StoredFile,
    pageTexts: readonly FilePageText[],
    event: RetrievalEvent,
    fileCheck?: FileCheckRecord
  ): void;
  insertRetrievalEvent(projectId: string, event: RetrievalEvent): void;
  updateRetrievalEventDetail(projectId: string, eventId: string, detailJson: string): void;
  insertFileCheck(projectId: string, check: FileCheckRecord): void;
  findLatestCheckByFile(projectId: string, fileId: string): FileCheckRecord | null;
  listFileChecks(projectId: string): FileCheckRecord[];
  insertFileCheckDecision(
    projectId: string,
    decision: FileCheckDecisionRecord
  ): void;
  findLatestDecisionByFile(
    projectId: string,
    fileId: string
  ): FileCheckDecisionRecord | null;
  listFileCheckDecisions(projectId: string): FileCheckDecisionRecord[];
  listFileIdsWithV2Text(projectId: string): Set<string>;
  listFileTextSummaries(projectId: string): Map<string, FileTextSummary>;
  listUnpaywallCacheEntries(projectId: string): Map<string, UnpaywallCacheEntry>;
  deleteTextsByProject(projectId: string): number;
  updateFilePageCount?(projectId: string, fileId: string, pageCount: number): void;
}

export interface UnpaywallCacheEntry {
  readonly doi: string;
  readonly oaStatus: 'OA_PDF' | 'OA_LANDING_ONLY' | 'CLOSED' | 'ERROR';
  readonly pdfUrl: string | null;
  readonly landingUrl: string | null;
  readonly title: string | null;
}

export interface PdfTextExtractorPort {
  extractPagesFromContent(input: {
    readonly fileName: string;
    readonly rawTextOrPdfContent: string;
  }): Promise<ExtractedDocumentContent>;
  scanLocalPdfFolder(
    folderPath: string
  ): Promise<ReadonlyArray<ScannedFolderCandidateFile>>;
}

export interface UnpaywallCandidateLocation {
  readonly urlForPdf: string;
  readonly landingUrl?: string | null;
  readonly version?: string | null;
  readonly hostType?: string | null;
  readonly license?: string | null;
  readonly priority?: number;
}

export interface UnpaywallLookupOutcome {
  readonly isOpenAccess: boolean;
  readonly oaUrl: string | null;
  readonly pdfUrl?: string | null;
  readonly landingUrl?: string | null;
  readonly preprintUrl?: string | null;
  readonly oaStatus?: 'OA_PDF' | 'OA_LANDING_ONLY' | 'OA_PREPRINT_ONLY' | 'OA_PDF_NOT_DOWNLOADABLE' | 'CLOSED' | 'ERROR';
  readonly fullTextPages?: ReadonlyArray<{
    readonly pageNumber: number;
    readonly textRaw: string;
  }> | null;
  readonly reason: string;
  readonly status?: 'SUCCESS' | 'PAYWALLED' | 'NOT_FOUND' | 'ERROR';
  readonly httpStatus?: number;
  readonly candidates?: ReadonlyArray<UnpaywallCandidateLocation>;
  readonly chosenLocation?: {
    readonly version?: string | null;
    readonly hostType?: string | null;
    readonly license?: string | null;
  };
}

export interface UnpaywallClientPort {
  lookupOpenAccessByDoi(params: {
    readonly doi: string;
    readonly contactEmail: string;
  }): Promise<UnpaywallLookupOutcome>;
  downloadOpenAccessPdf?(url: string): Promise<Buffer>;
  isDoiCachedAsClosed?(doi: string): boolean;
}

export interface PdfishRecordMetadata {
  readonly recordId: string;
  readonly isValid: boolean;
  readonly validityReason?: string;
  readonly retrievalStatus?: string;
  readonly batchId?: string | null;
  readonly title?: string;
  readonly doi?: string;
  readonly fileSizeBytes?: number;
  readonly pageCount?: number;
  readonly titleMatchScore?: number | null;
  readonly verificationNote?: string | null;
  readonly isCompressed?: boolean;
  readonly sha256?: string;
  readonly downloadUrl?: string;
}

export interface PdfishConnectionTestOutcome {
  readonly ok: boolean;
  readonly message: string;
  readonly version?: string;
}

export interface PdfishRecordLookupOutcome {
  readonly status: 'FOUND' | 'NOT_FOUND' | 'ERROR';
  readonly record: PdfishRecordMetadata | null;
  readonly reason: string;
  readonly httpStatus?: number;
}

export interface PdfishBulkQueryOutcome {
  readonly status: 'SUCCESS' | 'ERROR';
  readonly records: Readonly<Record<string, PdfishRecordMetadata>>;
  readonly reason?: string;
  readonly httpStatus?: number;
}

export type PdfishQueueSyncMode = 'replace_sought' | 'merge';

export interface PdfishQueuePushSummary {
  readonly receivedRows: number;
  readonly insertedCount: number;
  readonly updatedCount: number;
  readonly preservedExistingPdfCount: number;
  readonly prunedStaleSoughtCount: number;
  readonly skippedInvalidDoiCount: number;
  readonly soughtReadyCount: number;
  readonly alreadyVerifiedOnDiskCount: number;
}

export interface PdfishQueuePushOutcome {
  readonly status: 'SUCCESS' | 'ERROR';
  readonly batchId?: string;
  readonly uniqueFolderId?: string;
  readonly totalRecords?: number;
  readonly batchUrl?: string;
  readonly summary?: PdfishQueuePushSummary;
  readonly reason?: string;
  readonly httpStatus?: number;
}

export interface PdfishClientPort {
  testConnection(baseUrl: string): Promise<PdfishConnectionTestOutcome>;
  getRecord(params: {
    readonly baseUrl: string;
    readonly recordId: string;
    readonly batchId?: string | null;
  }): Promise<PdfishRecordLookupOutcome>;
  queryRecords(params: {
    readonly baseUrl: string;
    readonly recordIds: readonly string[];
    readonly batchId?: string | null;
  }): Promise<PdfishBulkQueryOutcome>;
  downloadPdf(params: {
    readonly baseUrl: string;
    readonly recordId: string;
    readonly batchId?: string | null;
    readonly expectedSha256?: string | null;
  }): Promise<Buffer>;
  pushQueueCsv?(params: {
    readonly baseUrl: string;
    readonly csvContent: string;
    readonly fileName: string;
    readonly uniqueFolderId: string;
    readonly syncMode: PdfishQueueSyncMode;
  }): Promise<PdfishQueuePushOutcome>;
}

