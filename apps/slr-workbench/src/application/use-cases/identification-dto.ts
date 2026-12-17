import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
} from '../ports';
import type { CsvColumnMapping } from '@/domain/identification/csv-parser';
import type { PrismaIdentificationReport } from '@/domain/identification/prisma-accounting';
import type { RecordProvenanceSummary } from '@/domain/identification/record-provenance';
import type {
  CanonicalRecord,
  DedupeDecision,
  ImportBatch,
  ImportFormat,
  RecordSource,
  ReferenceDecision,
  SearchArm,
  SearchEntry,
  SourceDatabase,
  SourceRow,
} from '@/domain/identification/types';

export interface IdentificationUseCaseDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly appSettings: AppSettingsRepositoryPort;
}

export interface CreateSearchInput {
  readonly sourceDb: SourceDatabase;
  readonly searchArm: SearchArm;
  readonly platformInterface?: string;
  readonly searchDate: string;
  readonly searchString?: string;
  readonly filters?: string;
  readonly hitsReported?: number | null;
  readonly notes?: string;
}

export interface ImportFilePreview {
  readonly detectedFormat: ImportFormat;
  readonly fileSha256: string;
  readonly totalRows: number;
  readonly headers: readonly string[];
  readonly suggestedMapping: CsvColumnMapping;
  readonly sampleRows: ReadonlyArray<Record<string, string>>;
  readonly duplicateBatches: readonly ImportBatch[];
}

export interface ImportBatchInput {
  readonly searchId: string;
  readonly fileName: string;
  readonly fileContent: string;
  readonly format?: ImportFormat;
  readonly columnMapping?: Partial<CsvColumnMapping>;
  readonly automationRemovedCount?: number;
  readonly automationRemovedReason?: string;
  readonly removedAutomationContent?: string;
  readonly otherRemovedCount?: number;
  readonly otherRemovedReason?: string;
  readonly notes?: string;
}

export interface ManualRecordInput {
  readonly searchId?: string;
  readonly searchArm?: SearchArm;
  readonly title: string;
  readonly authors?: string;
  readonly year?: string;
  readonly doi?: string;
  readonly abstract?: string;
  readonly venue?: string;
  readonly documentType?: string;
  readonly authorKeywords?: string;
}

export interface DuplicateCandidateDto {
  readonly recordA: CanonicalRecord;
  readonly recordB: CanonicalRecord;
  readonly provenanceA: RecordProvenanceSummary;
  readonly provenanceB: RecordProvenanceSummary;
  readonly similarityScore: number;
  readonly latestDecision: DedupeDecision | null;
}

export interface IdentificationOverviewDto {
  readonly searches: readonly SearchEntry[];
  readonly batches: readonly ImportBatch[];
  readonly prismaReport: PrismaIdentificationReport;
  readonly duplicateCandidates: readonly DuplicateCandidateDto[];
  readonly dedupeDecisions: readonly DedupeDecision[];
}

export interface RecordListItemDto extends CanonicalRecord {
  readonly provenance: RecordProvenanceSummary;
  readonly tags: readonly string[];
  readonly referenceDecisions: readonly ReferenceDecision[];
}

export interface RecordFilterInput {
  readonly query?: string;
  readonly sourceDb?: SourceDatabase | 'ALL';
  readonly searchArm?: SearchArm | 'ALL';
  readonly status?: 'CANONICAL' | 'MERGED' | 'EMPTY_DOI' | 'ALL';
  readonly tag?: string | 'ALL';
}

export interface RecordDetailDto {
  readonly record: CanonicalRecord;
  readonly provenance: RecordProvenanceSummary;
  readonly tags: readonly string[];
  readonly referenceDecisions: readonly ReferenceDecision[];
  readonly sourceTrace: ReadonlyArray<{
    readonly recordSource: RecordSource;
    readonly sourceRow: SourceRow | null;
    readonly batch: ImportBatch | null;
    readonly search: SearchEntry | null;
  }>;
  readonly dedupeDecisions: readonly DedupeDecision[];
}
