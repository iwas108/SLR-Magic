import type { ClockPort } from '../ports';
import type { IdentificationRepositoryPort } from '../ports/identification-ports';
import type { ScreeningRepositoryPort } from '../ports/screening-ports';
import type { ExclusionCode, RunKind } from '@/domain/screening/types';

export interface TestContainerDeps {
  readonly clock: ClockPort;
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
}

export function createRunAndJobs(
  container: TestContainerDeps,
  projectId: string,
  runId: string,
  protocolVersionId: string,
  runKind: RunKind,
  recordIds: readonly string[],
  nowIso: string
) {
  const run = {
    id: runId,
    projectId,
    protocolVersionId,
    stage: 'STAGE_1' as const,
    runKind,
    provider: 'MOCK' as const,
    modelId: 'mock-model',
    thinkingLevel: 'MINIMAL' as const,
    temperature: null,
    serviceTier: null,
    maxOutputTokens: null,
    concurrency: 1,
    minDelayMs: 0,
    budgetCapUsd: 10,
    spentUsd: 0,
    status: 'COMPLETED' as const,
    totalJobs: recordIds.length,
    completedJobs: recordIds.length,
    failedJobs: 0,
    promptSha256: 'p1',
    schemaSha256: 's1',
    modelDataSha256: null,
    pdfTokensPerPage: null,
    startedAt: nowIso,
    finishedAt: nowIso,
    createdAt: nowIso,
  };

  const jobs = recordIds.map((recId) => ({
    id: `job-${runId}-${recId}`,
    projectId,
    runId,
    recordId: recId,
    status: 'SUCCEEDED' as const,
    attempts: 1,
    lastError: null,
    claimedBy: null,
    claimedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  container.screening.insertRunWithJobs(projectId, run, jobs);
}

export function insertTestRecords(
  container: TestContainerDeps,
  projectId: string,
  records: Array<{ id: string; title: string }>
): void {
  const nowIso = container.clock.nowIso();
  const search = {
    id: `search-${nowIso}-${Math.random()}`,
    projectId,
    sourceDb: 'Scopus' as const,
    searchArm: 'OTHER' as const,
    prismaColumn: 'DATABASES' as const,
    platformInterface: 'Web',
    searchDate: '2026-01-01',
    searchString: 'test query',
    filters: '',
    hitsReported: records.length,
    notes: '',
    createdAt: nowIso,
  };
  container.identification.insertSearch(projectId, search);

  const batch = {
    id: `batch-${nowIso}-${Math.random()}`,
    projectId,
    searchId: search.id,
    format: 'SCOPUS_CSV' as const,
    fileName: 'test.csv',
    fileSha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    rowsInFile: records.length,
    rowsInvalid: 0,
    rowsDupWithinFile: 0,
    rowsDupExisting: 0,
    rowsInserted: records.length,
    automationRemovedCount: 0,
    automationRemovedReason: '',
    otherRemovedCount: 0,
    otherRemovedReason: '',
    isLegacy: false,
    notes: '',
    createdAt: nowIso,
  };

  const canonical = records.map((r) => ({
    id: r.id,
    projectId,
    canonicalIntoId: null,
    clusterId: null,
    manualReviewRequired: false,
    isSecondarySource: false,
    title: r.title,
    titleNorm: r.title.toLowerCase().trim(),
    abstract: `Abstract for ${r.title}`,
    year: 2024,
    doi: `10.1000/${r.id}`,
    doiNorm: `10.1000/${r.id}`,
    authors: 'Test Author',
    authorKeywords: '',
    indexTerms: '',
    venue: 'Test Venue',
    documentType: 'Journal Article',
    dbRecordId: null,
    citationCount: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  const sourceRows = records.map((r, i) => ({
    id: `row-${r.id}`,
    projectId,
    batchId: batch.id,
    rowIndex: i + 1,
    dbRecordId: null,
    rawDoi: `10.1000/${r.id}`,
    rawTitle: r.title,
    rawYear: '2024',
    rawAuthors: 'Test Author',
    rawRowJson: '{}',
    createdAt: nowIso,
  }));

  const recordSources = records.map((r) => ({
    id: `rs-${r.id}`,
    projectId,
    batchId: batch.id,
    sourceRowId: `row-${r.id}`,
    recordId: r.id,
    status: 'PRIMARY' as const,
    matchedBy: null,
    createdAt: nowIso,
  }));

  container.identification.saveBatchAtomic(projectId, {
    batch,
    sourceRows,
    newRecords: canonical,
    updatedRecords: [],
    recordSources,
  });
}

export function insertTestResult(
  container: TestContainerDeps,
  projectId: string,
  params: {
    id: string;
    runId: string;
    recordId: string;
    decision: 'INCLUDE' | 'EXCLUDE';
    primaryCode: ExclusionCode | null;
    allCodes: readonly ExclusionCode[];
    nowIso: string;
  }
) {
  const callId = `call-${params.id}`;
  container.screening.insertLlmCall(projectId, {
    id: callId,
    projectId,
    runId: params.runId,
    jobId: `job-${params.runId}-${params.recordId}`,
    recordId: params.recordId,
    provider: 'MOCK',
    attemptNumber: 1,
    modelId: 'mock-model',
    thinkingLevel: 'MINIMAL',
    status: 'completed',
    errorCode: null,
    errorMessage: null,
    interactionId: null,
    serviceTier: null,
    temperature: null,
    maxOutputTokens: null,
    inputMethod: 'text_only',
    pdfSha256: null,
    fileUri: null,
    requestHash: 'h',
    rawResponseText: '{}',
    rawRequestJson: '{}',
    inputTokens: 10,
    outputTokens: 10,
    thinkingTokens: 0,
    cachedTokens: 0,
    usageJson: '{}',
    costUsd: 0,
    warning: null,
    durationMs: 10,
    sdkVersion: null,
    createdAt: params.nowIso,
  });

  const isExclude = params.decision === 'EXCLUDE';
  container.screening.insertStageResult(projectId, {
    id: params.id,
    projectId,
    stage: 'STAGE_1',
    runId: params.runId,
    llmCallId: callId,
    recordId: params.recordId,
    decision: params.decision,
    primaryCode: params.primaryCode,
    allCodes: params.allCodes,
    derived: {
      decision: params.decision,
      primaryCode: params.primaryCode ?? 'NONE',
      allCodes: params.allCodes,
      needsHuman: false,
      needsHumanReasons: [],
      quoteChecks: [],
    },
    qaTotal: null,
    qaBand: null,
    needsHuman: false,
    needsHumanReasons: [],
    quoteChecks: [],
    payload: {
      criteria: {
        EC1: { reasoning: 'EC1 evaluation', status: isExclude ? 'VIOLATED' : 'NOT_VIOLATED', quote: 'quote' },
        EC2: { reasoning: 'EC2 evaluation', status: 'NOT_VIOLATED', quote: 'quote' },
        EC3: { reasoning: 'EC3 evaluation', status: 'NOT_VIOLATED', quote: 'quote' },
      },
      twin_label: 'DT_SELF',
      abstract_missing: false,
      confidence: 'HIGH',
    },
    createdAt: params.nowIso,
  });
}
