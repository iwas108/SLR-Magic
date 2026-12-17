export type SearchArm =
  | 'S1'
  | 'S2'
  | 'GS1'
  | 'GS2'
  | 'REVIEW_SEEDS'
  | 'BACKWARD_CITATION'
  | 'FORWARD_CITATION'
  | 'MANUAL'
  | 'OTHER';

export type PrismaColumn = 'DATABASES' | 'OTHER_METHODS';

export type KnownSourceDatabase =
  | 'Scopus'
  | 'Web of Science'
  | 'IEEE Xplore'
  | 'PubMed / MEDLINE'
  | 'Embase'
  | 'Cochrane CENTRAL'
  | 'PsycINFO'
  | 'CINAHL'
  | 'ACM Digital Library'
  | 'SpringerLink'
  | 'CAB Abstracts'
  | 'ERIC'
  | 'arXiv'
  | 'bioRxiv / medRxiv'
  | 'OpenAlex'
  | 'Google Scholar'
  | 'Citation chasing'
  | 'Manual'
  | 'Other';

export type SourceDatabase = KnownSourceDatabase | (string & {});

export const SOURCE_DATABASES: readonly KnownSourceDatabase[] = [
  'Scopus',
  'Web of Science',
  'IEEE Xplore',
  'PubMed / MEDLINE',
  'Embase',
  'Cochrane CENTRAL',
  'PsycINFO',
  'CINAHL',
  'ACM Digital Library',
  'SpringerLink',
  'CAB Abstracts',
  'ERIC',
  'arXiv',
  'bioRxiv / medRxiv',
  'OpenAlex',
  'Google Scholar',
  'Citation chasing',
  'Manual',
  'Other',
] as const;

export type ImportFormat =
  | 'SCOPUS_CSV'
  | 'IEEE_CSV'
  | 'CAB_CSV'
  | 'RIS'
  | 'BIBTEX'
  | 'ZOTERO_CSV'
  | 'GENERIC_CSV'
  | 'V1_IMPORT';

export type RecordSourceStatus =
  | 'PRIMARY'
  | 'DUP_WITHIN_FILE'
  | 'DUP_EXISTING'
  | 'INVALID'
  | 'REMOVED_AUTOMATION';

export type DedupeMatchStrategy =
  | 'DOI'
  | 'TITLE_YEAR'
  | 'FUZZY_REVIEW'
  | 'MANUAL';

export type DedupeDecisionAction =
  | 'CANDIDATE'
  | 'MERGE_B_INTO_A'
  | 'MERGE_A_INTO_B'
  | 'KEEP_SEPARATE'
  | 'SPLIT';

export interface SearchEntry {
  readonly id: string;
  readonly projectId: string;
  readonly sourceDb: SourceDatabase;
  readonly searchArm: SearchArm;
  readonly prismaColumn: PrismaColumn;
  readonly platformInterface: string;
  readonly searchDate: string;
  readonly searchString: string;
  readonly filters: string;
  readonly hitsReported: number | null;
  readonly notes: string;
  readonly createdAt: string;
}

export interface ImportBatch {
  readonly id: string;
  readonly projectId: string;
  readonly searchId: string;
  readonly format: ImportFormat;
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
  readonly isLegacy: boolean;
  readonly notes: string;
  readonly createdAt: string;
}

export interface SourceRow {
  readonly id: string;
  readonly projectId: string;
  readonly batchId: string;
  readonly rowIndex: number;
  readonly dbRecordId: string | null;
  readonly rawDoi: string | null;
  readonly rawTitle: string | null;
  readonly rawYear: string | null;
  readonly rawAuthors: string | null;
  readonly rawRowJson: string;
  readonly createdAt: string;
}

export interface CanonicalRecord {
  readonly id: string;
  readonly projectId: string;
  readonly canonicalIntoId: string | null;
  readonly primaryStudyRecordId?: string | null;
  readonly title: string;
  readonly titleNorm: string;
  readonly abstract: string;
  readonly authors: string;
  readonly year: number | null;
  readonly doi: string | null;
  readonly doiNorm: string | null;
  readonly authorKeywords: string;
  readonly indexTerms: string;
  readonly venue: string;
  readonly documentType: string;
  readonly dbRecordId: string | null;
  readonly citationCount: number | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RecordSource {
  readonly id: string;
  readonly projectId: string;
  readonly batchId: string;
  readonly sourceRowId: string;
  readonly recordId: string | null;
  readonly status: RecordSourceStatus;
  readonly matchedBy: DedupeMatchStrategy | null;
  readonly createdAt: string;
}

export interface DedupeDecision {
  readonly id: string;
  readonly projectId: string;
  readonly recordAId: string;
  readonly recordBId: string;
  readonly similarityScore: number;
  readonly action: DedupeDecisionAction;
  readonly actor: 'SYSTEM' | 'HUMAN';
  readonly reason: string;
  readonly createdAt: string;
}

export interface RecordTag {
  readonly id: string;
  readonly projectId: string;
  readonly recordId: string;
  readonly tag: string;
  readonly createdAt: string;
}

export interface ReferenceDecision {
  readonly id: string;
  readonly projectId: string;
  readonly recordId: string;
  readonly sourceLabel: string;
  readonly stage: string;
  readonly decision: 'INCLUDE' | 'EXCLUDE' | 'PASS';
  readonly exclusionCode: string | null;
  readonly disagreementLabel:
    | 'PROMPT_ERROR'
    | 'INTENDED_D1_D5'
    | 'V1_ERROR'
    | 'UNCLASSIFIED'
    | null;
  readonly notes: string;
  readonly createdAt: string;
}

export interface MappedImportRow {
  readonly rowIndex: number;
  readonly title: string;
  readonly abstract: string;
  readonly authors: string;
  readonly year: string;
  readonly doi: string;
  readonly authorKeywords: string;
  readonly indexTerms: string;
  readonly venue: string;
  readonly documentType: string;
  readonly dbRecordId: string;
  readonly citationCount: string;
  readonly rawRow: Readonly<Record<string, string>>;
}

const OTHER_METHOD_SOURCES = new Set<string>([
  'Google Scholar',
  'Citation chasing',
  'Manual',
]);

export function derivePrismaColumn(
  searchArm: SearchArm,
  sourceDb?: SourceDatabase
): PrismaColumn {
  if (
    searchArm === 'BACKWARD_CITATION' ||
    searchArm === 'FORWARD_CITATION' ||
    searchArm === 'REVIEW_SEEDS' ||
    searchArm === 'MANUAL'
  ) {
    return 'OTHER_METHODS';
  }
  if (sourceDb && OTHER_METHOD_SOURCES.has(sourceDb)) {
    return 'OTHER_METHODS';
  }
  if (sourceDb && sourceDb !== 'Other') {
    return 'DATABASES';
  }
  if (searchArm === 'S1' || searchArm === 'S2') {
    return 'DATABASES';
  }
  return 'OTHER_METHODS';
}

export function assertBatchCounterInvariant(batch: {
  readonly rowsInFile: number;
  readonly rowsInvalid: number;
  readonly rowsDupWithinFile: number;
  readonly rowsDupExisting: number;
  readonly rowsInserted: number;
}): boolean {
  return (
    batch.rowsInFile ===
    batch.rowsInvalid +
      batch.rowsDupWithinFile +
      batch.rowsDupExisting +
      batch.rowsInserted
  );
}
