import type { DeriveRecordJourneyInput } from '@/domain/journey/record-journey-deriver';
import type { JourneySnowballDescendant, JourneySourceRowDto } from '@/domain/journey/types';
import type { StageResult } from '@/domain/screening/types';
import type { ReportingExportSnapshot } from './reporting-ports';

export type JourneySnapshotRecordInput = Omit<DeriveRecordJourneyInput, 'coding'>;

export interface JourneySnapshotBatchData {
  readonly records: readonly JourneySnapshotRecordInput[];
  readonly postImportMergedCount: number;
}

export interface JourneySourceRowsPage {
  readonly items: readonly JourneySourceRowDto[];
  readonly total: number;
}

export interface JourneyDetailRawData {
  readonly record: {
    readonly id: string;
    readonly title: string;
    readonly authors: string;
    readonly year: number | null;
    readonly venue: string;
    readonly doi: string | null;
    readonly canonicalIntoId: string | null;
    readonly primaryStudyRecordId: string | null;
    readonly isBenchmark: boolean;
  };
  readonly sources: ReadonlyArray<{
    readonly sourceRowId: string;
    readonly batchFileName: string;
    readonly batchFileSha256: string;
    readonly sourceDb: string;
    readonly searchArm: string;
    readonly prismaColumn: string;
    readonly searchDate: string;
    readonly rowIndex: number;
    readonly rawTitle: string;
    readonly rawDoi: string | null;
    readonly status: string;
    readonly matchedBy: string | null;
  }>;
  readonly snowballLinks: ReadonlyArray<{
    readonly id: string;
    readonly direction: string;
    readonly seedRecordId: string;
    readonly iterationId: string;
    readonly createdAt: string;
  }>;
  readonly snowballDescendants?: ReadonlyArray<JourneySnowballDescendant>;
  readonly mergedChildren: ReadonlyArray<{ readonly id: string; readonly shortId: string; readonly title: string }>;
  readonly companionRecords: ReadonlyArray<{ readonly id: string; readonly shortId: string; readonly title: string }>;
  readonly dedupeDecisions: ReadonlyArray<{
    readonly id: string;
    readonly action: string;
    readonly similarityScore: number | null;
    readonly actor: string;
    readonly reason: string | null;
    readonly createdAt: string;
  }>;
  readonly stageRunsById: ReadonlyMap<string, {
    readonly id: string;
    readonly protocolSemver: string;
    readonly modelId: string;
    readonly thinkingLevel: string;
    readonly promptSha256: string;
    readonly createdAt: string;
  }>;
  readonly stageResults: ReadonlyArray<StageResult>;
  readonly humanDecisions: ReadonlyArray<{
    readonly id: string;
    readonly stage: string;
    readonly decision: string | null;
    readonly primaryReason: string | null;
    readonly allCodesJson?: string | null;
    readonly qaScoresJson?: string | null;
    readonly rationale: string | null;
    readonly qaBand: string | null;
    readonly qaTotal: number | null;
    readonly createdAt: string;
  }>;
  readonly referenceDecisions: ReadonlyArray<{
    readonly stage: string;
    readonly decision: string;
    readonly exclusionCode: string | null;
    readonly notes: string | null;
  }>;
  readonly files: ReadonlyArray<{
    readonly id: string;
    readonly fileName: string;
    readonly fileSha256: string;
    readonly sizeBytes: number;
    readonly pageCount: number | null;
    readonly matchedBy: string;
    readonly latestCheckStatus: string | null;
    readonly latestDecision: string | null;
    readonly latestDecisionNote: string | null;
  }>;
  readonly derivatives: ReadonlyArray<{
    readonly id: string;
    readonly ladderRung: string;
    readonly sourcePdfSha256: string;
    readonly derivedPdfSha256: string | null;
    readonly status: string;
  }>;
  readonly retrievalEvents: ReadonlyArray<{
    readonly id: string;
    readonly status: string;
    readonly source: string;
    readonly notRetrievedReason: string | null;
    readonly createdAt: string;
  }>;
  readonly auditEvents: ReadonlyArray<{
    readonly id: string;
    readonly eventType: string;
    readonly createdAt: string;
    readonly payloadJson: string;
  }>;
}

export interface JourneyRepositoryPort {
  listRecordTags(projectId: string, tag: string): ReadonlySet<string>;
  getJourneySnapshotRecords(
    projectId: string,
    protocolVersionId?: string,
    snapshot?: ReportingExportSnapshot
  ): JourneySnapshotBatchData;
  getJourneySnapshotRecordsForIds?(
    projectId: string,
    recordIds: readonly string[],
    protocolVersionId?: string
  ): readonly JourneySnapshotRecordInput[];
  listJourneySourceRows(
    projectId: string,
    opts: {
      readonly status?: string;
      readonly arm?: 'ALL' | 'DATABASES' | 'OTHER_METHODS';
      readonly batchId?: string;
      readonly query?: string;
      readonly page: number;
      readonly pageSize: number;
    }
  ): JourneySourceRowsPage;
  findRecordIdBySourceRowId(projectId: string, sourceRowId: string): string | null;
  getRecordJourneyRawDetail(
    projectId: string,
    recordId: string,
    protocolVersionId?: string
  ): JourneyDetailRawData | null;
  listAllJourneySourceRowsBulk?(projectId: string): readonly JourneySourceRowDto[];
  listRecordJourneyRawDetailsBulk?(
    projectId: string,
    recordIds: readonly string[],
    protocolVersionId?: string
  ): ReadonlyMap<string, JourneyDetailRawData>;
}
