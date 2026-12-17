export type SnowballDirection = 'BACKWARD' | 'FORWARD';

export const SNOWBALL_DIRECTIONS: readonly SnowballDirection[] = [
  'BACKWARD',
  'FORWARD',
] as const;

export function isSnowballDirection(val: unknown): val is SnowballDirection {
  return val === 'BACKWARD' || val === 'FORWARD';
}

export interface SnowballBulkChaseRef {
  readonly id: string;
  readonly iterationNumber: number;
  readonly direction: SnowballDirection;
  readonly batchId: string;
  readonly batchFileName: string;
  readonly chasedDate: string;
  readonly notes: string;
  readonly createdAt: string;
}

export interface SnowballAvailableBatchDto {
  readonly batchId: string;
  readonly searchId: string;
  readonly fileName: string;
  readonly sourceDb: string;
  readonly searchArm: string;
  readonly prismaColumn: string;
  readonly searchDate: string;
  readonly rowsInFile: number;
  readonly rowsInserted: number;
  readonly rowsDupExisting: number;
  readonly createdAt: string;
  readonly suggestedDirection: SnowballDirection | null;
}

export interface SnowballSeedSummary {
  readonly recordId: string;
  readonly title: string;
  readonly authors: string | null;
  readonly year: number | null;
  readonly doi: string | null;
  readonly isBenchmark: boolean;
  readonly decision: string | null;
  readonly backwardCount: number;
  readonly forwardCount: number;
  readonly totalCitationsFound: number;
  readonly backwardImportDate: string | null;
  readonly forwardImportDate: string | null;
  readonly isChased: boolean;
  readonly backwardBulkChase?: SnowballBulkChaseRef | null;
  readonly forwardBulkChase?: SnowballBulkChaseRef | null;
  readonly seedNote?: string | null;
  readonly seedNoteUpdatedAt?: string | null;
}

export interface SnowballIterationStatus {
  readonly activeIteration: number;
  readonly isOpen: boolean;
  readonly closedAt: string | null;
}

export interface SnowballIterationDto {
  readonly id: string;
  readonly iterationNumber: number;
  readonly direction: SnowballDirection;
  readonly batchId: string;
  readonly notes: string;
  readonly createdAt: string;
  readonly linksCount: number;
  readonly newRecordsCount: number;
  readonly duplicateRecordsCount: number;
  readonly seedRecordId?: string;
  readonly seedTitle?: string;
  readonly seedRecordIds?: ReadonlyArray<string>;
}

export interface SnowballLinkDto {
  readonly id: string;
  readonly iterationId: string;
  readonly iterationNumber: number;
  readonly seedRecordId: string;
  readonly seedTitle: string;
  readonly foundRecordId: string;
  readonly foundTitle: string;
  readonly foundAuthors: string | null;
  readonly foundYear: number | null;
  readonly foundDoi: string | null;
  readonly direction: SnowballDirection;
  readonly isNewRecord: boolean;
  readonly createdAt: string;
}

export interface SnowballPrismaMetrics {
  readonly totalSeeds: number;
  readonly backwardIterations: number;
  readonly forwardIterations: number;
  readonly totalCitationsIdentified: number;
  readonly uniqueRecordsAdded: number;
  readonly overlapWithDbSearches: number;
  readonly crossSeedOverlaps: number;
}

export interface SnowballParsedCitation {
  readonly title: string;
  readonly authors?: string | null;
  readonly year?: number | null;
  readonly doi?: string | null;
  readonly venue?: string | null;
  readonly volume?: string | null;
  readonly issue?: string | null;
  readonly pages?: string | null;
  readonly abstract?: string | null;
  readonly rawRow: Readonly<Record<string, string>>;
}

export interface EvaluatedCitationRow {
  readonly rowIndex: number;
  readonly citation: SnowballParsedCitation;
  readonly matchedRecordId: string | null;
  readonly matchedBy: 'DOI' | 'TITLE_YEAR' | 'FUZZY_TITLE_AUTHOR' | 'EXACT_HASH' | null;
  readonly matchedBenchmarkKey?: string | null;
  readonly isDuplicateExisting: boolean;
  readonly isDuplicateWithinBatch: boolean;
  readonly isSelfCitation: boolean;
  readonly isCrossSeedOverlap: boolean;
}

export interface SnowballBatchEvaluation {
  readonly seedRecordId: string;
  readonly direction: SnowballDirection;
  readonly totalRows: number;
  readonly validRowsCount: number;
  readonly invalidRowsCount: number;
  readonly duplicateExistingCount: number;
  readonly duplicateWithinBatchCount: number;
  readonly newRecordsCount: number;
  readonly selfCitationCount: number;
  readonly crossSeedOverlapCount: number;
  readonly evaluatedRows: ReadonlyArray<EvaluatedCitationRow>;
}
