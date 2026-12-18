import type {
  Prisma2020FlowMetrics,
  ReplicationManifest,
  ReportExportCountsDto,
} from '@/domain/reporting/types';
import type { ReportsValidationSummary } from '@/domain/reporting/validation-summary';
import type {
  ReplicationBundleCompletedSummary,
  ReplicationBundleUiProgress,
} from './useReplicationBundleDownload';
import type {
  ExplorerExportActiveState,
  ExplorerExportCompletedSummary,
} from './useExplorerHtmlExport';

export interface ProjectSummary {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

export type ReportingExportType =
  | 'screening_long'
  | 'evidence_quotes'
  | 'methods_log'
  | 'stage1_decisions'
  | 'stage2_decisions'
  | 'stage3_decisions'
  | 'quality_appraisal'
  | 'search_and_import_log'
  | 'deduplication_log'
  | 'rmn_synthesis'
  | 'validation_results'
  | 'coding_wide'
  | 'coding_long'
  | 'evidence_supplement'
  | 'coding_agreement'
  | 'independent_core_agreement'
  | 'independent_core_summary'
  | 'included_studies'
  | 'fulltext_exclusions'
  | 'retrieval_log'
  | 'prisma_counts_csv'
  | 'prisma_counts_json'
  | 'decisions_log'
  | 'protocol_files'
  | 'prisma_checklist_md'
  | 'prisma_checklist_csv'
  | 'table1_markdown'
  | 'table1_csv'
  | 'included_studies_ris'
  | 'included_studies_csl_json'
  | 'citation_cff'
  | 'fair_datapackage';

export interface ReportingProtocolOption {
  readonly id: string;
  readonly semver: string;
  readonly versionNumber: number;
  readonly status: string;
  readonly createdAt?: string;
  readonly frozenAt?: string | null;
}

export interface ReportingWorkbenchState {
  readonly busy: boolean;
  readonly bundleBusy: boolean;
  readonly explorerExportBusy: boolean;
  readonly verificationPackBusy: boolean;
  readonly lastVerificationPackDir: string | null;
  readonly error: string | null;
  readonly projects: readonly ProjectSummary[];
  readonly activeProjectId: string | null;
  readonly metrics: Prisma2020FlowMetrics | null;
  readonly svg: string | null;
  readonly manifest: ReplicationManifest | null;
  readonly activeProtocolVersionId?: string;
  readonly activeProtocolSemver?: string;
  readonly availableProtocols?: ReadonlyArray<ReportingProtocolOption>;
  readonly validationSummary: ReportsValidationSummary | null;
  readonly summaryBusy: boolean;
  readonly exportCounts: ReportExportCountsDto | null;
  readonly exportCountsBusy: boolean;
  readonly handleSelectProject: (id: string) => Promise<void>;
  readonly handleSelectProtocolVersion: (id: string) => Promise<void>;
  readonly reload: () => Promise<void>;
  readonly downloadFile: (fileName: string, content: string | Uint8Array, mimeType: string) => void;
  readonly triggerServerExport: (type: ReportingExportType, extraParams?: Record<string, string>) => void;
  readonly triggerExportVerificationPack: (since?: string) => Promise<void>;
  readonly triggerSvgDownload: () => void;
  readonly triggerPdfDownload: () => Promise<void>;
  readonly fetchManifestOnly: () => Promise<ReplicationManifest | null>;
  readonly downloadManifest: () => Promise<ReplicationManifest | null>;
  readonly downloadBundleZip: () => Promise<void>;
  readonly bundleProgress: ReplicationBundleUiProgress | null;
  readonly bundleError: string | null;
  readonly lastCompletedSummary: ReplicationBundleCompletedSummary | null;
  readonly cancelBundleOperation: () => void;
  readonly dismissBundleError: () => void;
  readonly downloadZoteroZip: (scope?: 'included' | 'assessed') => void;
  readonly fetchExplorerMeta: (
    variant: 'light' | 'full',
    includeHumanNotes: boolean,
    signal?: AbortSignal
  ) => Promise<import('./reporting-downloads').ExplorerMetaDto | null>;
  readonly downloadReviewExplorer: (variant: 'light' | 'full', includeHumanNotes: boolean) => Promise<void>;
  readonly explorerExportState: ExplorerExportActiveState | null;
  readonly explorerExportError: string | null;
  readonly lastExplorerCompleted: ExplorerExportCompletedSummary | null;
  readonly cancelExplorerExport: () => void;
  readonly dismissExplorerExportError: () => void;
}
