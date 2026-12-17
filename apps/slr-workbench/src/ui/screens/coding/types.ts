import type { ConsistencyRule } from '@slr-magic/contracts';
import type { CodingQueueFilter } from '@/domain/coding/queue-filters';
import type { CanonicalRecord } from '@/domain/identification/types';
import type {
  CodingRecordEntity,
  ProtocolAmendmentEntity,
} from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';

export type { CodingQueueFilter };

export interface CodingWorkbenchItem {
  readonly record: CanonicalRecord;
  readonly hasFullText: boolean;
  readonly fullTextSnippet: string;
  readonly codingRecord: CodingRecordEntity | null;
  readonly blindHumanRecord?: CodingRecordEntity | null;
  readonly incompleteHumanDraft?: CodingRecordEntity | null;
  readonly codebook?: CodebookDef;
  readonly activeFileId?: string | null;
  readonly pages?: ReadonlyArray<{ readonly pageNumber: number; readonly text: string }>;
  readonly studyStatus?: string | null;
  readonly pilotBlindPending?: boolean;
  readonly independentCoreBlindPending?: boolean;
  readonly blindLockReason?: 'SNOWBALL_PRE_DRAW_LOCK' | 'INDEPENDENT_CORE_PENDING' | null;
  readonly pdfRemovedAfterScreening?: boolean;
}

export interface CodingWorkbenchStats {
  readonly totalRecords: number;
  readonly codedCount: number;
  readonly aiCodedCount: number;
  readonly humanCodedCount: number;
  readonly validCount: number;
  readonly flaggedCount: number;
  readonly errorCount: number;
}

export interface CodingWorkbenchData {
  readonly activeProtocol: {
    readonly id: string;
    readonly semver: string;
    readonly versionNumber: number;
    readonly status: string;
  } | null;
  readonly codebook: CodebookDef;
  readonly consistencyRules?: readonly ConsistencyRule[];
  readonly maxQuoteWords?: number;
  readonly items: readonly CodingWorkbenchItem[];
  readonly amendments: readonly ProtocolAmendmentEntity[];
  readonly stats: CodingWorkbenchStats;
  readonly filterCounts?: Readonly<Record<CodingQueueFilter, number>>;
  readonly pilotRecordIds?: readonly string[];
  readonly independentCoreRecordIds?: readonly string[];
}
