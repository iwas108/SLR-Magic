import type { StoredFile } from '@/domain/fulltext/fulltext-rules';
import type {
  FulltextExclusionExportRow,
  IncludedStudyExportRow,
  RetrievalLogExportRow,
} from '@/domain/reporting/additional-exports';
import type { ComputePrismaFlowInput } from '@/domain/reporting/prisma-flow';
import type {
  EvidenceQuoteRow,
  ScreeningLongRow,
} from '@/domain/reporting/replication-bundle';
import type {
  DeduplicationLogRow,
  RmnSynthesisRow,
  SearchAndImportLogRow,
} from '@/domain/reporting/synthesis-exports';
import type { MethodsLogEntry, MethodsLogPdfOptimizationEntry } from '@/domain/reporting/types';
import type { ZoteroExportScope } from '@/domain/reporting/zotero-bibtex';

export interface ZoteroExportRecordRow {
  readonly recordId: string;
  readonly shortId: string;
  readonly isIncluded: boolean;
  readonly reportRole: 'PRIMARY' | 'COMPANION';
  readonly primaryStudyRecordId: string | null;
  readonly primaryExclusionCode: string | null;
  readonly title: string;
  readonly authors: string;
  readonly year: number | null;
  readonly venue: string;
  readonly documentType: string;
  readonly doi: string | null;
  readonly abstract: string;
  readonly rawRows: ReadonlyArray<Readonly<Record<string, string>>>;
  readonly activeFile: StoredFile | null;
  readonly fileResolutionReason: 'OK' | 'NO_FILE_ATTACHED' | 'NO_ELIGIBLE_FILE';
}

export interface ReportingExportSnapshot {
  readonly projectId: string;
  readonly protocolVersionId?: string;
}

export interface ReportingRepositoryPort {
  createExportSnapshot?(
    projectId: string,
    protocolVersionId?: string,
    options?: { readonly skipQuoteChecks?: boolean }
  ): ReportingExportSnapshot;
  getPrismaFlowData(
    projectId: string,
    protocolVersionId?: string,
    excludeCodedRecordIds?: ReadonlySet<string>,
    snapshot?: ReportingExportSnapshot
  ): ComputePrismaFlowInput;
  getScreeningLongData(
    projectId: string,
    protocolVersionId?: string,
    snapshot?: ReportingExportSnapshot
  ): readonly ScreeningLongRow[];
  getEvidenceQuotesData(
    projectId: string,
    excludeStage4RecordIds?: ReadonlySet<string>,
    activeProtocolVersionId?: string | null
  ): readonly EvidenceQuoteRow[];
  getMethodsLogData(projectId: string): readonly MethodsLogEntry[];
  getTechnicalErrorRemediationAudit?(projectId: string): readonly Record<string, unknown>[];
  getPdfOptimizationMethodsLog?(projectId: string): readonly MethodsLogPdfOptimizationEntry[];
  getSearchAndImportLogData(
    projectId: string,
    snapshot?: ReportingExportSnapshot
  ): readonly SearchAndImportLogRow[];
  getDeduplicationLogData(projectId: string): readonly DeduplicationLogRow[];
  getRmnSynthesisData(
    projectId: string,
    excludeRecordIds?: ReadonlySet<string>,
    protocolVersionId?: string,
    snapshot?: ReportingExportSnapshot
  ): readonly RmnSynthesisRow[];
  getIncludedStudiesData?(
    projectId: string,
    protocolVersionId?: string,
    excludeCodedRecordIds?: ReadonlySet<string>,
    snapshot?: ReportingExportSnapshot
  ): readonly IncludedStudyExportRow[];
  getFulltextExclusionsData?(
    projectId: string,
    protocolVersionId?: string,
    snapshot?: ReportingExportSnapshot
  ): readonly FulltextExclusionExportRow[];
  getRetrievalLogData?(
    projectId: string,
    protocolVersionId?: string,
    snapshot?: ReportingExportSnapshot
  ): readonly RetrievalLogExportRow[];
  getZoteroExportRecords?(
    projectId: string,
    options: { readonly scope: ZoteroExportScope; readonly protocolVersionId?: string }
  ): readonly ZoteroExportRecordRow[];
  getReplicationCounts(projectId: string, excludeCodedRecordIds?: ReadonlySet<string>): {
    readonly canonicalRecords: number;
    readonly screeningDecisions: number;
    readonly fulltextsAttached: number;
    readonly codedRecords: number;
    readonly snowballLinks: number;
  };
  getFastExportCountsData?(
    projectId: string,
    protocolVersionId?: string,
    excludeCodedRecordIds?: ReadonlySet<string>,
    snapshot?: ReportingExportSnapshot
  ): {
    readonly searchAndImportLog: number;
    readonly deduplicationLog: number;
    readonly screeningLong: number;
    readonly evidenceQuotes: number;
    readonly methodsLogEntries: number;
    readonly includedStudies: number;
    readonly primaryStudiesIncluded: number;
    readonly fulltextExclusions: number;
    readonly retrievalLog: number;
    readonly rmnTable: number;
  };
  getExportCountsCacheMarker?(projectId: string): string | null;
  getStage3QualityScoresByRecord?(
    projectId: string,
    protocolVersionId?: string
  ): ReadonlyMap<string, Record<string, number>>;
}

export type PrismaSvgToPdfRenderer = (svg: string) => Promise<Uint8Array>;
