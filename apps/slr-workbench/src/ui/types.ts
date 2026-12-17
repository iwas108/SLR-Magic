import type { ConsistencyRule } from '@slr-magic/contracts';
import type { CsvColumnMapping } from '@/domain/identification/csv-parser';
import type { LlmProviderName } from '@/domain/screening/types';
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
import type { Codebook } from '@/domain/protocol/codebook-types';
import type { ProtocolDiffResult } from '@/domain/protocol/protocol-diff';
import type {
  EligibilityCriterion,
  ProtocolComponentHashes,
  ProtocolPrompts,
  ProtocolSchemas,
  ProtocolStageSettingsSnapshot,
  ProtocolStatus,
  QaThresholds,
} from '@/domain/protocol/protocol-version';
import type {
  ProtocolStageLineage,
  StageFingerprints,
} from '@/domain/protocol/protocol-lineage';

export * from './screening-types';

export type { CanonicalRecord };

export interface BatchUnpaywallErrorDetailUiDto {
  readonly recordId: string;
  readonly doi: string;
  readonly host: string;
  readonly httpStatus?: number;
  readonly message: string;
}

export interface ProjectDto {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly domainContext?: string;
  readonly recordCount?: number;
  readonly activeProtocolSemver?: string | null;
  readonly activeProtocolStatus?: string | null;
  readonly reviewType?: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ProtocolVersionUiDto {
  readonly id: string;
  readonly projectId: string;
  readonly versionNumber: number;
  readonly semver: string;
  readonly status: ProtocolStatus;
  readonly parentVersionId: string | null;
  readonly criteria: ReadonlyArray<EligibilityCriterion>;
  readonly prompts: ProtocolPrompts;
  readonly schemas: ProtocolSchemas;
  readonly codebook: Codebook;
  readonly consistencyRules?: ReadonlyArray<ConsistencyRule>;
  readonly qaThresholds: QaThresholds;
  readonly contentSha256: string;
  readonly changeNote: string;
  readonly createdAt: string;
  readonly frozenAt: string | null;
  readonly componentHashes: ProtocolComponentHashes;
  readonly renderedCodebookBlock: string;
  readonly renderedStage4SystemPrompt: string;
  readonly stageSettingsSnapshot?: ProtocolStageSettingsSnapshot | null;
  readonly stageFingerprints?: StageFingerprints | null;
  readonly stageInheritance?: ProtocolStageLineage | null;
}

export type ProtocolDiffUiDto = ProtocolDiffResult;

export interface BackupDto {
  readonly id: string;
  readonly trigger: 'MANUAL' | 'PRE_MIGRATION' | 'PRE_RUN';
  readonly filePath: string;
  readonly fileSha256: string;
  readonly sizeBytes: number;
  readonly includesPdfs: boolean;
  readonly notes: string;
  readonly createdAt: string;
}

export interface VaultSecretStatus {
  readonly configured: boolean;
  readonly maskedPreview: string;
}

export interface VaultStatusUiDto {
  readonly initialized: boolean;
  readonly unlocked: boolean;
  readonly webUnlocked?: boolean;
  readonly workerUnlocked?: boolean;
  readonly updatedAt: string | null;
  readonly secrets: {
    readonly GEMINI_API_KEY: VaultSecretStatus;
    readonly OPENAI_API_KEY?: VaultSecretStatus;
    readonly ANTHROPIC_API_KEY?: VaultSecretStatus;
    readonly OPENROUTER_API_KEY?: VaultSecretStatus;
    readonly CUSTOM_OPENAI_API_KEY?: VaultSecretStatus;
    readonly UNPAYWALL_EMAIL: VaultSecretStatus;
    readonly OPENCITATIONS_TOKEN?: VaultSecretStatus;
    readonly SEMANTIC_SCHOLAR_API_KEY?: VaultSecretStatus;
  };
}

export interface SystemStatusUiDto {
  readonly worker: {
    readonly online: boolean;
    readonly state: 'ONLINE' | 'STALE' | 'OFFLINE';
    readonly ageMs: number | null;
    readonly pid: number | null;
    readonly startedAt?: string | null;
    readonly vaultUnlocked?: boolean;
    readonly geminiKeyAvailable?: boolean;
    readonly inFlightCalls?: number;
    readonly queuedRequests?: number;
  };
  readonly latestBackup: BackupDto | null;
  readonly backupCount: number;
  readonly vault: VaultStatusUiDto;
  readonly pendingMigrationsCount?: number;
  readonly e2eMode?: boolean;
  readonly e2eProviders?: ReadonlyArray<{
    readonly id: LlmProviderName;
    readonly label: string;
    readonly defaultModelsByStage: Readonly<Record<string, string>>;
  }>;
  readonly settings: {
    readonly theme: 'light' | 'dark';
    readonly unpaywallEnabled: boolean;
    readonly unpaywallEmail: string;
    readonly pdfishEnabled?: boolean;
    readonly pdfishBaseUrl?: string;
    readonly automaticBackups?: 'OFF' | 'ONCE_PER_DAY' | 'EVERY_PRODUCTION_RUN';
    readonly maxPdfSizeMb?: number;
  };
}

export interface CreateSearchInputUiDto {
  readonly sourceDb: SourceDatabase;
  readonly searchArm: SearchArm;
  readonly platformInterface?: string;
  readonly searchDate: string;
  readonly searchString?: string;
  readonly filters?: string;
  readonly hitsReported?: number | null;
  readonly notes?: string;
}

export interface ImportFilePreviewUiDto {
  readonly detectedFormat: ImportFormat;
  readonly fileSha256: string;
  readonly totalRows: number;
  readonly headers: readonly string[];
  readonly suggestedMapping: CsvColumnMapping;
  readonly sampleRows: ReadonlyArray<Record<string, string>>;
  readonly duplicateBatches: readonly ImportBatch[];
}

export interface ImportBatchInputUiDto {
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

export interface ManualRecordInputUiDto {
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

export interface DuplicateCandidateUiDto {
  readonly recordA: CanonicalRecord;
  readonly recordB: CanonicalRecord;
  readonly provenanceA: RecordProvenanceSummary;
  readonly provenanceB: RecordProvenanceSummary;
  readonly similarityScore: number;
  readonly latestDecision: DedupeDecision | null;
}

export interface IdentificationOverviewUiDto {
  readonly searches: readonly SearchEntry[];
  readonly batches: readonly ImportBatch[];
  readonly prismaReport: PrismaIdentificationReport;
  readonly duplicateCandidates: readonly DuplicateCandidateUiDto[];
  readonly dedupeDecisions: readonly DedupeDecision[];
}

export interface RecordListItemUiDto extends CanonicalRecord {
  readonly provenance: RecordProvenanceSummary;
  readonly tags: readonly string[];
  readonly referenceDecisions: readonly ReferenceDecision[];
}

export interface RecordDetailUiDto {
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

export interface PdfishConfigUiDto {
  readonly enabled: boolean;
  readonly baseUrl: string;
  readonly batchId?: string;
}

export interface PdfishQueuePushSummaryUiDto {
  readonly receivedRows: number;
  readonly insertedCount: number;
  readonly updatedCount: number;
  readonly preservedExistingPdfCount: number;
  readonly prunedStaleSoughtCount: number;
  readonly skippedInvalidDoiCount: number;
  readonly soughtReadyCount: number;
  readonly alreadyVerifiedOnDiskCount: number;
}

export interface PdfishQueuePushResultUiDto {
  readonly baseUrl: string;
  readonly batchId: string;
  readonly uniqueFolderId: string;
  readonly batchUrl: string;
  readonly exportedCount: number;
  readonly missingDoiExcludedCount: number;
  readonly syncMode: 'replace_sought' | 'merge';
  readonly totalRecords: number;
  readonly summary: PdfishQueuePushSummaryUiDto;
}

export interface PdfishCandidateItemUiDto {
  readonly recordId: string;
  readonly shortId?: string;
  readonly recordTitle: string;
  readonly recordDoi?: string | null;
  readonly pdfishStatus?: string;
  readonly titleMatchScore?: number | null;
  readonly pageCount?: number;
  readonly fileSizeBytes?: number;
  readonly sha256?: string;
  readonly reason?: string;
  readonly pdfish?: {
    readonly isValid: boolean;
    readonly retrievalStatus?: string;
    readonly validityReason?: string;
  };
}

export interface PdfishImportSummaryUiDto {
  readonly readyToAttach: ReadonlyArray<PdfishCandidateItemUiDto>;
  readonly alreadyVerifiedOnDisk: ReadonlyArray<PdfishCandidateItemUiDto>;
  readonly unavailableInPdfish: ReadonlyArray<PdfishCandidateItemUiDto>;
}

