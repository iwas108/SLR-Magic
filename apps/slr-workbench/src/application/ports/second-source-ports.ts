import type {
  SecondSourceFetchPreviewDto,
  SecondSourceRawDirection,
  SecondSourceRawSource,
} from '@/domain/snowballing/second-source-types';
import type { SnowballDirection } from '@/domain/snowballing/types';

export interface RawHttpFetchResult {
  readonly source: SecondSourceRawSource;
  readonly direction: SecondSourceRawDirection;
  readonly requestUrl: string;
  readonly httpStatus: number;
  readonly rawBodyJson: string;
  readonly parsedJson: unknown;
  readonly error?: string;
}

export interface SecondSourceClientPort {
  fetchOpenCitationsEdges(params: {
    readonly seedDoi: string;
    readonly direction: SnowballDirection;
    readonly accessToken?: string | null;
  }): Promise<RawHttpFetchResult>;

  fetchSemanticScholarEdges(params: {
    readonly seedDoi: string;
    readonly direction: SnowballDirection;
    readonly apiKey?: string | null;
  }): Promise<ReadonlyArray<RawHttpFetchResult>>;

  fetchSemanticScholarBatchMetadata(params: {
    readonly dois: ReadonlyArray<string>;
    readonly apiKey?: string | null;
  }): Promise<ReadonlyArray<RawHttpFetchResult>>;

  fetchCrossrefWork(params: {
    readonly doi: string;
    readonly contactEmail?: string | null;
  }): Promise<RawHttpFetchResult>;

  fetchOpenAlexEdges?(params: {
    readonly seedDoi: string;
    readonly direction: SnowballDirection;
    readonly contactEmail?: string | null;
  }): Promise<ReadonlyArray<RawHttpFetchResult>>;
}

export interface SecondSourceRawResponseRow {
  readonly id: string;
  readonly seedRecordId: string | null;
  readonly seedDoi: string | null;
  readonly source: SecondSourceRawSource;
  readonly direction: SecondSourceRawDirection;
  readonly requestUrl: string;
  readonly httpStatus: number;
  readonly rawBodyJson: string;
  readonly fetchDate: string;
  readonly createdAt: string;
}

export interface SecondSourceFetchRunRecord {
  readonly id: string;
  readonly projectId: string;
  readonly iterationNumber: number;
  readonly fetchDate: string;
  readonly seedRecordIds: ReadonlyArray<string>;
  readonly status: 'PREVIEWED' | 'IMPORTED';
  readonly preview: SecondSourceFetchPreviewDto;
  readonly importedBatchIds: ReadonlyArray<string> | null;
  readonly importedAt: string | null;
  readonly createdAt: string;
}

export interface SecondSourceCommitBatchPayload {
  readonly search: {
    readonly id: string;
    readonly sourceDb: 'Citation chasing';
    readonly searchArm: 'BACKWARD_CITATION' | 'FORWARD_CITATION';
    readonly prismaColumn: 'OTHER_METHODS';
    readonly platformInterface: string;
    readonly searchDate: string;
    readonly searchString: string;
    readonly filters: string;
    readonly hitsReported: number;
    readonly notes: string;
    readonly createdAt: string;
  };
  readonly iteration: {
    readonly id: string;
    readonly iterationNumber: number;
    readonly direction: SnowballDirection;
    readonly notes: string;
    readonly createdAt: string;
  };
  readonly batch: {
    readonly id: string;
    readonly format: string;
    readonly fileName: string;
    readonly fileSha256: string;
    readonly rowsInFile: number;
    readonly rowsInvalid: number;
    readonly rowsDupWithinFile: number;
    readonly rowsDupExisting: number;
    readonly rowsInserted: number;
    readonly automationRemovedCount: number;
    readonly automationRemovedReason: string;
    readonly otherRemovedCount: number;
    readonly otherRemovedReason: string;
    readonly notes: string;
    readonly createdAt: string;
  };
  readonly sourceRows: ReadonlyArray<{
    readonly id: string;
    readonly rowIndex: number;
    readonly rawDoi: string | null;
    readonly rawTitle: string | null;
    readonly rawYear: string | null;
    readonly rawAuthors: string | null;
    readonly rawRowJson: string;
    readonly createdAt: string;
  }>;
  readonly newRecords: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly titleNorm: string;
    readonly abstract: string;
    readonly authors: string;
    readonly year: number | null;
    readonly doi: string | null;
    readonly doiNorm: string | null;
    readonly venue: string;
    readonly documentType: string;
    readonly createdAt: string;
  }>;
  readonly recordSources: ReadonlyArray<{
    readonly id: string;
    readonly sourceRowId: string;
    readonly recordId: string | null;
    readonly status: 'PRIMARY' | 'DUP_WITHIN_FILE' | 'DUP_EXISTING' | 'INVALID' | 'REMOVED_AUTOMATION';
    readonly matchedBy: 'DOI' | 'TITLE_YEAR' | 'FUZZY_REVIEW' | 'MANUAL' | null;
    readonly createdAt: string;
  }>;
  readonly benchmarkTags: ReadonlyArray<{
    readonly recordId: string;
    readonly tag: string;
    readonly createdAt: string;
  }>;
  readonly links: ReadonlyArray<{
    readonly id: string;
    readonly seedRecordId: string;
    readonly foundRecordId: string;
    readonly direction: SnowballDirection;
    readonly sourceRowId: string;
    readonly createdAt: string;
  }>;
  readonly chasedSeeds?: ReadonlyArray<{ readonly seedRecordId: string }>;
}
