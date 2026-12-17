import type {
  JourneyFlowGraph,
  JourneyRecordRowDto,
  JourneySourceRowDto,
  RecordJourneyDetailDto,
} from '@/domain/journey/types';
import type { Prisma2020FlowMetrics } from './types';

export type WorkbenchArchiveVariant = 'full' | 'light';

export interface WorkbenchArchiveMeta {
  readonly projectName: string;
  readonly protocolSemver: string;
  readonly codebookVersion: string;
  readonly variant: WorkbenchArchiveVariant;
  readonly exportedAt: string;
  readonly dataBlockSha256: string;
  readonly withheldRecordCount: number;
  readonly includeHumanNotes: boolean;
  readonly recordCount: number;
  readonly studyCount: number;
  readonly appCommitHash: string;
  readonly protocolVersions: readonly string[];
  readonly template: string;
  readonly blindLock: {
    readonly active: boolean;
    readonly withheldRecordCount: number;
  };
}

export interface WorkbenchArchiveRunSummary {
  readonly id: string;
  readonly stage: string;
  readonly runKind: string | null;
  readonly modelId: string;
  readonly thinkingLevel: string;
  readonly status: string;
  readonly protocolVersionId: string | null;
  readonly totalJobs: number;
  readonly completedJobs: number;
  readonly failedJobs: number;
  readonly createdAt: string;
}

export interface WorkbenchArchiveDb {
  readonly schemaVersion: 'slr-workbench-archive/2.0';
  readonly meta: WorkbenchArchiveMeta;
  readonly project: {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly createdAt: string;
    readonly updatedAt: string;
  };
  readonly protocols: {
    readonly versions: readonly unknown[];
  };
  readonly prisma: {
    readonly metrics: Prisma2020FlowMetrics;
    readonly svg: string;
    readonly activeProtocolVersionId: string | null;
    readonly activeProtocolSemver: string | null;
    readonly availableProtocols: ReadonlyArray<{
      readonly id: string;
      readonly semver: string;
      readonly status: string;
      readonly versionNumber: number;
      readonly createdAt?: string;
      readonly frozenAt?: string | null;
    }>;
  };
  readonly reportsSummary: unknown;
  readonly exportCounts: unknown;
  readonly journey: {
    readonly flowAll: JourneyFlowGraph;
    readonly flowDatabases: JourneyFlowGraph;
    readonly flowOtherMethods: JourneyFlowGraph;
    readonly records: readonly JourneyRecordRowDto[];
    readonly sourceRows: readonly JourneySourceRowDto[];
    readonly sourceDbs: readonly string[];
    readonly detailsByRecordId: Readonly<Record<string, RecordJourneyDetailDto>>;
  };
  readonly twinAnatomy: {
    readonly templates: readonly unknown[];
    readonly activeTemplate: string;
    readonly data: unknown;
  };
  readonly records: {
    readonly items: readonly unknown[];
    readonly sourceDbs: readonly string[];
    readonly detailsByRecordId: Readonly<Record<string, unknown>>;
  };
  readonly review: {
    readonly stage1: unknown;
    readonly stage2: unknown;
    readonly stage3: unknown;
    readonly sourceDetailsByRecordId: Readonly<Record<string, unknown>>;
  };
  readonly validation: {
    readonly workbench: unknown;
    readonly modelVsHumanByRunId: Readonly<Record<string, unknown>>;
    readonly codingAgreementCsv: { readonly detail: string; readonly summary: string };
    readonly independentCoreCsv: { readonly detail: string; readonly summary: string };
    readonly stage3AgreementCsv: string;
  };
  readonly coding: {
    readonly workbench: unknown;
    readonly exports: {
      readonly long: string;
      readonly wide: string;
      readonly supplement: string;
      readonly agreement: string;
    };
  };
  readonly reportExports: Readonly<Record<string, string>>;
  readonly runs: readonly WorkbenchArchiveRunSummary[];
  readonly workflowConfig?: unknown;
  readonly codebookMetrics?: unknown;
  readonly hitlSummary?: {
    readonly provenanceSummary: unknown;
    readonly consistencyRuns: readonly unknown[];
  };
}
