import type { SnowballDirection } from './types';

export type SecondSourceName = 'OPENCITATIONS' | 'SEMANTIC_SCHOLAR' | 'OPENALEX';
export type SecondSourceRawSource = SecondSourceName | 'CROSSREF';
export type SecondSourceRawDirection = SnowballDirection | 'METADATA';

export interface SecondSourceMetadata {
  readonly doi: string;
  readonly title: string | null;
  readonly authors: string | null;
  readonly year: number | null;
  readonly venue: string | null;
  readonly abstract: string | null;
  readonly documentType: string;
  readonly crossrefType: string | null;
  readonly s2PublicationTypes: ReadonlyArray<string>;
  readonly language: string | null;
  readonly metadataSource: 'SEMANTIC_SCHOLAR' | 'OPENALEX' | 'CROSSREF' | 'NONE';
}

export interface SecondSourceSeedEdge {
  readonly seedRecordId: string;
  readonly seedDoi: string;
  readonly source: SecondSourceName;
  readonly direction: SnowballDirection;
}

export interface SecondSourceRawEdge {
  readonly doi: string;
  readonly seedRecordId: string;
  readonly seedDoi: string;
  readonly source: SecondSourceName;
  readonly direction: SnowballDirection;
  readonly fallbackYear: number | null;
}

export type SecondSourceCandidateStatus =
  | 'NEW'
  | 'ALREADY_PRESENT'
  | 'SELF_CITATION'
  | 'MISSING_METADATA'
  | 'FILTERED_PROTOCOL_8';

export interface SecondSourceCandidateItem {
  readonly doi: string;
  readonly seedEdges: ReadonlyArray<SecondSourceSeedEdge>;
  readonly sources: ReadonlyArray<SecondSourceName>;
  readonly directions: ReadonlyArray<SnowballDirection>;
  readonly seedRecordIds: ReadonlyArray<string>;
  readonly metadata: SecondSourceMetadata;
  readonly hasMetadata: boolean;
  readonly hasAbstract: boolean;
  readonly filterOutcome: 'ELIGIBLE' | 'REMOVED_DOC_TYPE' | 'REMOVED_LANGUAGE';
  readonly filterReason: string | null;
  readonly normalizedDocumentType: string;
  readonly dedupeStatus: SecondSourceCandidateStatus;
  readonly matchedRecordId: string | null;
  readonly matchedBy: 'DOI' | 'TITLE_YEAR' | 'FUZZY_TITLE_AUTHOR' | null;
}

export interface SecondSourceSeedPreviewSummary {
  readonly seedRecordId: string;
  readonly seedTitle: string;
  readonly seedDoi: string;
  readonly openCitationsBackward: number;
  readonly openCitationsForward: number;
  readonly semanticScholarBackward: number;
  readonly semanticScholarForward: number;
  readonly openAlexBackward?: number;
  readonly openAlexForward?: number;
  readonly newDoisCount: number;
  readonly alreadyPresentCount: number;
  readonly filteredProtocol8Count: number;
  readonly missingMetadataCount: number;
  readonly missingAbstractCount: number;
  readonly missingMetadataOrAbstractCount: number;
  readonly errors: ReadonlyArray<string>;
}

export interface SecondSourceBucketPreviewSummary {
  readonly source: SecondSourceName;
  readonly direction: SnowballDirection;
  readonly hitsReported: number;
  readonly newCount: number;
  readonly alreadyPresentCount: number;
  readonly filteredDocTypeCount: number;
  readonly filteredLanguageCount: number;
  readonly missingMetadataCount: number;
  readonly missingAbstractCount: number;
}

export interface SecondSourceFetchPreviewDto {
  readonly fetchRunId: string;
  readonly fetchDate: string;
  readonly status: 'PREVIEWED' | 'IMPORTED';
  readonly seedsQueriedCount: number;
  readonly seedsSkippedNoDoiCount: number;
  readonly totalUniqueDois: number;
  readonly newDoisCount: number;
  readonly alreadyPresentCount: number;
  readonly selfCitationsCount: number;
  readonly filteredDocTypeCount: number;
  readonly filteredLanguageCount: number;
  readonly filteredTotalCount: number;
  readonly missingMetadataCount: number;
  readonly missingAbstractCount: number;
  readonly missingMetadataOrAbstractCount: number;
  readonly perSeed: ReadonlyArray<SecondSourceSeedPreviewSummary>;
  readonly perBucket: ReadonlyArray<SecondSourceBucketPreviewSummary>;
  readonly items: ReadonlyArray<SecondSourceCandidateItem>;
  readonly createdAt: string;
  readonly enableProtocol8Filter?: boolean;
  readonly importedAt?: string | null;
  readonly importedBatchIds?: ReadonlyArray<string>;
}
