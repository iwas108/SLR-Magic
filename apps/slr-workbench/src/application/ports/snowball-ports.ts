import type {
  SnowballAvailableBatchDto,
  SnowballDirection,
  SnowballIterationDto,
  SnowballIterationStatus,
  SnowballLinkDto,
  SnowballParsedCitation,
  SnowballPrismaMetrics,
  SnowballSeedSummary,
} from '@/domain/snowballing/types';
import type {
  SecondSourceCommitBatchPayload,
  SecondSourceFetchRunRecord,
  SecondSourceRawResponseRow,
} from './second-source-ports';

export interface BulkSeedChaseInsertInput {
  readonly id: string;
  readonly iterationNumber: number;
  readonly seedRecordId: string;
  readonly direction: SnowballDirection;
  readonly batchId: string;
  readonly chasedDate: string;
  readonly notes: string;
  readonly createdAt: string;
}

export interface CreateSnowballBatchPayload {
  readonly iteration: {
    readonly id: string;
    readonly iterationNumber: number;
    readonly direction: SnowballDirection;
    readonly notes: string;
    readonly createdAt: string;
  };
  readonly batch: {
    readonly id: string;
    readonly searchId?: string;
    readonly format: string;
    readonly fileName: string;
    readonly fileSha256: string;
    readonly rowsInFile: number;
    readonly rowsInvalid: number;
    readonly rowsDupWithinFile: number;
    readonly rowsDupExisting: number;
    readonly rowsInserted: number;
    readonly notes: string;
    readonly createdAt: string;
  };
  readonly seedRecordId: string;
  readonly direction: SnowballDirection;
  readonly evaluatedRows: ReadonlyArray<{
    readonly sourceRowId: string;
    readonly rowIndex: number;
    readonly citation: SnowballParsedCitation;
    readonly matchedRecordId: string | null;
    readonly matchedBy?:
      | 'DOI'
      | 'TITLE_YEAR'
      | 'FUZZY_TITLE_AUTHOR'
      | 'EXACT_HASH'
      | null;
    readonly matchedBenchmarkKey?: string | null;
    readonly isDuplicateExisting: boolean;
    readonly isDuplicateWithinBatch: boolean;
    readonly isSelfCitation: boolean;
  }>;
  readonly newRecords: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly titleNorm: string;
    readonly authors: string | null;
    readonly year: number | null;
    readonly doi: string | null;
    readonly doiNorm: string | null;
    readonly venue: string | null;
    readonly volume: string | null;
    readonly issue: string | null;
    readonly pages: string | null;
    readonly abstractText: string | null;
    readonly createdAt: string;
    readonly matchedBenchmarkKey?: string | null;
  }>;
  readonly linksToInsert: ReadonlyArray<{
    readonly id: string;
    readonly foundRecordId: string;
    readonly sourceRowId: string;
    readonly createdAt: string;
  }>;
}

export interface CreateSnowballBatchResult {
  readonly iterationId: string;
  readonly batchId: string;
  readonly iterationNumber: number;
  readonly totalCitations: number;
  readonly newRecordsCount: number;
  readonly duplicateRecordsCount: number;
  readonly selfCitationsCount: number;
}

export interface SnowballRepositoryPort {
  getSeedCandidates(
    projectId: string
  ): Promise<ReadonlyArray<SnowballSeedSummary>>;

  getIterations(
    projectId: string
  ): Promise<ReadonlyArray<SnowballIterationDto>>;

  getLinks(
    projectId: string,
    filter?: { iterationId?: string; seedRecordId?: string }
  ): Promise<ReadonlyArray<SnowballLinkDto>>;

  getNextIterationNumber(projectId: string): Promise<number>;

  getIterationStatus(projectId: string): Promise<SnowballIterationStatus>;

  closeIteration(
    projectId: string,
    closedAt?: string
  ): Promise<SnowballIterationStatus>;

  openNextIteration?(
    projectId: string,
    openedAt?: string
  ): Promise<SnowballIterationStatus>;

  getExistingRecordsForMatching(
    projectId: string
  ): Promise<
    ReadonlyArray<{
      id: string;
      doi: string | null;
      title: string;
      year: number | null;
      authors: string | null;
      canonicalIntoId: string | null;
    }>
  >;

  getExistingSnowballLinks(
    projectId: string
  ): Promise<
    ReadonlyArray<{
      seedRecordId: string;
      foundRecordId: string;
      direction: SnowballDirection;
    }>
  >;

  createSnowballBatch(
    projectId: string,
    payload: CreateSnowballBatchPayload
  ): Promise<CreateSnowballBatchResult>;

  getPrismaMetrics(projectId: string): Promise<SnowballPrismaMetrics>;

  listAvailableImportBatches(
    projectId: string
  ): Promise<ReadonlyArray<SnowballAvailableBatchDto>>;

  insertBulkSeedChases(
    projectId: string,
    rows: ReadonlyArray<BulkSeedChaseInsertInput>
  ): Promise<{ readonly insertedCount: number; readonly skippedExistingCount: number }>;

  insertSeedNote(
    projectId: string,
    row: {
      readonly id: string;
      readonly seedRecordId: string;
      readonly note: string;
      readonly createdAt: string;
    }
  ): Promise<void>;

  saveSecondSourceFetchRun(
    projectId: string,
    payload: {
      readonly fetchRun: Omit<SecondSourceFetchRunRecord, 'projectId' | 'importedBatchIds' | 'importedAt'>;
      readonly rawResponses: ReadonlyArray<SecondSourceRawResponseRow>;
    }
  ): Promise<void>;

  findSecondSourceFetchRun(
    projectId: string,
    fetchRunId: string
  ): Promise<SecondSourceFetchRunRecord | null>;

  listSecondSourceFetchRuns(
    projectId: string
  ): Promise<ReadonlyArray<SecondSourceFetchRunRecord>>;

  commitSecondSourceImportAtomic(
    projectId: string,
    payload: {
      readonly fetchRunId: string;
      readonly importedAt: string;
      readonly batches: ReadonlyArray<SecondSourceCommitBatchPayload>;
    }
  ): Promise<{ readonly batchIds: ReadonlyArray<string>; readonly totalLinksCreated: number }>;
}
