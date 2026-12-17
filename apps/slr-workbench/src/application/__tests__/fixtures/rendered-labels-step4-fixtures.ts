import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import type { RunRecord } from '@/domain/screening/types';
import type { SearchEntry, ImportBatch } from '@/domain/identification/types';
import type { PrismaIdentificationReport } from '@/domain/identification/prisma-accounting';

export interface MockVaultStatus {
  readonly initialized: boolean;
  readonly unlocked: boolean;
  readonly updatedAt: string | null;
  readonly secrets: {
    readonly GEMINI_API_KEY: { readonly configured: boolean; readonly maskedPreview: string };
    readonly UNPAYWALL_EMAIL: { readonly configured: boolean; readonly maskedPreview: string };
  };
}

export const mockPrismaMetrics: Prisma2020FlowMetrics = {
  databasesSearchedCount: 1,
  databaseHitsReported: 10,
  databaseRecordsIdentified: 10,
  databaseDuplicatesRemoved: 0,
  databaseRecordsScreened: 10,
  otherMethodsRecordsIdentified: 0,
  otherMethodsDuplicatesRemoved: 0,
  otherMethodsReportsSought: 0,
  otherMethodsReportsNotRetrieved: 0,
  otherMethodsReportsAssessed: 0,
  otherMethodsReportsExcluded: 0,
  otherMethodsStudiesIncluded: 0,
  otherStage1Excluded: 0,
  otherStage1ExclusionReasons: [],
  stage1Screened: 10,
  stage1Excluded: 2,
  stage1ExclusionReasons: [{ code: 'NOT_DIGITAL_TWIN', label: 'Not digital twin', count: 1 }],
  fulltextReportsSought: 8,
  fulltextReportsNotRetrieved: 1,
  fulltextNotRetrievedReasons: [{ reason: 'Paywalled', count: 1 }],
  fulltextReportsAssessed: 7,
  fulltextReportsExcluded: 2,
  stage2ExclusionReasons: [{ code: 'NO_PHYSICAL_TWIN', label: 'No physical counterpart', count: 2 }],
  stage3QualityAppraisalExcluded: 0,
  totalStudiesIncluded: 5,
  totalReportsOfIncludedStudies: 5,
  studiesCodedInStage4: 5,
  awaitingStage1Screening: 0,
  awaitingRetrieval: 0,
  awaitingStage2Assessment: 0,
  totalAwaiting: 0,
  qaBandCounts: { high: 3, moderate: 2, low: 0, unassessed: 0 },
  rmnLatencyCounts: { R: 2, M: 2, N: 1 },
  reconciliation: {
    isConsistent: true,
    status: 'Consistent',
    totalAwaiting: 0,
    databaseScreeningDiff: 0,
    retrievalDiff: 0,
    eligibilityDiff: 0,
  },
};

export const mockRun: RunRecord = {
  id: 'run-1',
  projectId: 'proj-1',
  protocolVersionId: 'proto-1',
  stage: 'STAGE_1',
  runKind: 'PILOT',
  provider: 'MOCK',
  modelId: 'mock-stage1',
  thinkingLevel: 'LOW',
  temperature: null,
  serviceTier: null,
  maxOutputTokens: null,
  modelDataSha256: null,
  pdfTokensPerPage: null,
  concurrency: 2,
  minDelayMs: 0,
  budgetCapUsd: 10,
  spentUsd: 0.05,
  status: 'COMPLETED',
  totalJobs: 5,
  completedJobs: 5,
  failedJobs: 0,
  promptSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  schemaSha256: 'b1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  createdAt: '2026-10-20T12:00:00Z',
  startedAt: '2026-10-20T12:00:01Z',
  finishedAt: '2026-10-20T12:00:05Z',
};

export const mockVault: MockVaultStatus = {
  initialized: true,
  unlocked: true,
  updatedAt: '2026-10-20T12:00:00Z',
  secrets: {
    GEMINI_API_KEY: { configured: true, maskedPreview: '••••1234' },
    UNPAYWALL_EMAIL: { configured: true, maskedPreview: '••••test' },
  },
};

export const mockSearchEntry: SearchEntry = {
  id: 's-1',
  projectId: 'proj-1',
  sourceDb: 'Scopus',
  searchArm: 'S1',
  prismaColumn: 'DATABASES',
  platformInterface: 'Web',
  searchDate: '2026-10-20',
  searchString: 'TITLE-ABS-KEY("edge digital twin")',
  filters: 'None',
  hitsReported: 8,
  notes: 'Primary database query',
  createdAt: '2026-10-20T12:00:00Z',
};

export const mockImportBatch: ImportBatch = {
  id: 'b-1',
  projectId: 'proj-1',
  searchId: 's-1',
  format: 'SCOPUS_CSV',
  fileName: 'scopus-m8.csv',
  fileSha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  rowsInFile: 8,
  rowsInvalid: 0,
  rowsDupWithinFile: 0,
  rowsDupExisting: 0,
  rowsInserted: 8,
  automationRemovedCount: 0,
  automationRemovedReason: '',
  otherRemovedCount: 0,
  otherRemovedReason: '',
  isLegacy: false,
  notes: '',
  createdAt: '2026-10-20T12:00:00Z',
};

export const mockPrismaReport: PrismaIdentificationReport = {
  recordsScreened: 8,
  totalCanonicalRecords: 8,
  otherMethodsReportsSought: 0,
  otherMethodsRecordsIdentified: 0,
  databaseDuplicatesRemoved: 0,
  otherMethodsDuplicatesRemoved: 0,
  hasLegacyBatches: false,
  databaseOverlap: {},
  uniqueContributionPerDb: { Scopus: 8 },
  duplicatesRemoved: {
    total: 0,
    dupWithinFile: 0,
    dupExisting: 0,
    postImportMerged: 0,
    byMatchedBy: { DOI: 0, TITLE_YEAR: 0, FUZZY_REVIEW: 0, MANUAL: 0 },
  },
  automationRemoved: { total: 0, reasons: [] },
  otherRemoved: { total: 0, invalidRows: 0, preImportRemoved: 0, reasons: [] },
  databases: [
    {
      sourceDb: 'Scopus',
      batchesCount: 1,
      hitsReportedTotal: 8,
      rowsInFileTotal: 8,
      automationRemovedTotal: 0,
      otherRemovedTotal: 0,
      identifiedBeforeRemovalsTotal: 8,
      byArm: { S1: 8 },
    },
  ],
  otherMethods: [],
  reconciliation: {
    ok: true,
    expected: 8,
    actual: 8,
    totalRowsInFiles: 8,
    duplicatesRemoved: 0,
    invalidRows: 0,
  },
};
