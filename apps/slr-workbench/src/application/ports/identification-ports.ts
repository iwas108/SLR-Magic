import type {
  CanonicalRecord,
  DedupeDecision,
  ImportBatch,
  RecordSource,
  RecordTag,
  ReferenceDecision,
  SearchArm,
  SearchEntry,
  SourceDatabase,
  SourceRow,
} from '@/domain/identification/types';

export interface SaveBatchAtomicPayload {
  readonly batch: ImportBatch;
  readonly sourceRows: readonly SourceRow[];
  readonly newRecords: readonly CanonicalRecord[];
  readonly updatedRecords: readonly CanonicalRecord[];
  readonly recordSources: readonly RecordSource[];
}

export interface IdentificationRepositoryPort {
  listSearches(projectId: string): SearchEntry[];
  findSearchById(projectId: string, searchId: string): SearchEntry | null;
  insertSearch(projectId: string, search: SearchEntry): void;

  listBatches(projectId: string): ImportBatch[];
  findBatchesBySha256(projectId: string, fileSha256: string): ImportBatch[];
  saveBatchAtomic(projectId: string, payload: SaveBatchAtomicPayload): void;

  listSourceRowsByIds(
    projectId: string,
    sourceRowIds: readonly string[]
  ): SourceRow[];
  listRecordSources(projectId: string): RecordSource[];
  listRecordSourcesByRecordId(
    projectId: string,
    recordId: string
  ): RecordSource[];

  listRecords(projectId: string): CanonicalRecord[];
  countRecords?(projectId: string): number;
  listRecordMetadata?(projectId: string): CanonicalRecord[];
  listRecordsByIds?(projectId: string, recordIds: readonly string[]): CanonicalRecord[];
  listFullRecordsByIds?(projectId: string, recordIds: readonly string[]): CanonicalRecord[];
  listCompanionRecordsByPrimaryIds?(projectId: string, primaryIds: readonly string[]): CanonicalRecord[];
  findRecordById(projectId: string, recordId: string): CanonicalRecord | null;
  updateRecord(projectId: string, record: CanonicalRecord): void;
  updatePrimaryStudyRecordId(
    projectId: string,
    recordId: string,
    primaryStudyRecordId: string | null,
    updatedAt: string
  ): void;
  listCompanionRecords(
    projectId: string,
    primaryRecordId: string
  ): CanonicalRecord[];
  listAllCompanions(projectId: string): CanonicalRecord[];

  listDedupeDecisions(projectId: string): DedupeDecision[];
  insertDedupeDecision(projectId: string, decision: DedupeDecision): void;

  listRecordTags(projectId: string): RecordTag[];
  insertRecordTag(projectId: string, tag: RecordTag): void;
  deleteRecordTag(projectId: string, recordId: string, tag: string): void;

  listReferenceDecisions(projectId: string): ReferenceDecision[];
  listReferenceDecisionsByRecordId(
    projectId: string,
    recordId: string
  ): ReferenceDecision[];
  insertReferenceDecisions(
    projectId: string,
    decisions: readonly ReferenceDecision[]
  ): void;
}

export interface V1ExtractedPaper {
  readonly v1PaperId: string;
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
  readonly sourceDb: SourceDatabase;
  readonly searchArm: SearchArm;
  readonly rawRow: Readonly<Record<string, string>>;
  readonly finalDecision: 'INCLUDE' | 'EXCLUDE' | null;
  readonly exclusionCode: string | null;
  readonly decisionStage: string;
  readonly decisionNotes: string;
  readonly isBenchmark: boolean;
}
