import type { IdentificationRepositoryPort } from '../ports/identification-ports';
import type { ScreeningRepositoryPort } from '../ports/screening-ports';
import type {
  CanonicalRecord,
  ImportBatch,
  RecordSource,
  SearchEntry,
  SourceRow,
} from '@/domain/identification/types';
import type {
  ExclusionCode,
  ScreeningConfidence,
  ScreeningDecision,
  Stage1DerivedResult,
  Stage1Payload,
} from '@/domain/screening/types';

export interface CrossSurfaceDeps {
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
}

export function seedCrossSurfaceProject(
  deps: CrossSurfaceDeps,
  projectId: string,
  pvId: string
): void {
  const now = '2026-10-24T01:05:00.000Z';
  const isoDate = '2026-10-24T00:00:00.000Z';

  const search: SearchEntry = {
    id: 'search-1', projectId, sourceDb: 'Scopus', searchArm: 'OTHER',
    prismaColumn: 'DATABASES', platformInterface: 'Web', searchDate: '2026-10-24',
    searchString: 'test', filters: '', hitsReported: 10, notes: '', createdAt: isoDate,
  };
  deps.identification.insertSearch(projectId, search);

  const batch: ImportBatch = {
    id: 'batch-1', projectId, searchId: 'search-1', format: 'SCOPUS_CSV',
    fileName: 'records.csv', fileSha256: 'sha-batch-1', rowsInFile: 10,
    rowsInvalid: 0, rowsDupWithinFile: 0, rowsDupExisting: 0, rowsInserted: 10,
    automationRemovedCount: 0, automationRemovedReason: '', otherRemovedCount: 0,
    otherRemovedReason: '', isLegacy: false, notes: '', createdAt: isoDate,
  };

  const records: CanonicalRecord[] = Array.from({ length: 10 }, (_, i) => ({
    id: `rec-agr-${i}`,
    projectId,
    title: `Record Title ${i}`,
    titleNorm: `record title ${i}`,
    abstract: `Abstract content ${i}`,
    year: 2024,
    authors: `Author ${i}`,
    doi: `10.1000/dt.${i}`,
    doiNorm: `10.1000/dt.${i}`,
    venue: 'IEEE Trans',
    documentType: 'journal',
    authorKeywords: 'twin',
    indexTerms: 'systems',
    canonicalIntoId: null,
    dbRecordId: null,
    citationCount: null,
    createdAt: isoDate,
    updatedAt: isoDate,
  }));

  const sourceRows: SourceRow[] = records.map((r, i) => ({
    id: `row-${i}`,
    projectId,
    batchId: batch.id,
    rowIndex: i + 1,
    dbRecordId: null,
    rawDoi: `10.1000/dt.${i}`,
    rawTitle: r.title,
    rawYear: '2024',
    rawAuthors: 'Author Name',
    rawRowJson: '{}',
    createdAt: isoDate,
  }));

  const recordSources: RecordSource[] = records.map((r, i) => ({
    id: `rs-agr-${i}`,
    projectId,
    batchId: batch.id,
    sourceRowId: `row-${i}`,
    recordId: r.id,
    status: 'PRIMARY',
    matchedBy: null,
    createdAt: isoDate,
  }));

  deps.identification.saveBatchAtomic(projectId, {
    batch,
    sourceRows,
    newRecords: records,
    updatedRecords: [],
    recordSources,
  });

  const runId = 'run-agr-1';
  const jobs = Array.from({ length: 9 }, (_, i) => ({
    id: `job_rec-agr-${i}`,
    projectId,
    runId,
    recordId: `rec-agr-${i}`,
    stage: 'STAGE_1' as const,
    status: 'SUCCEEDED' as const,
    attempts: 1,
    lastError: null,
    createdAt: '2026-10-24T01:00:00.000Z',
    updatedAt: now,
  }));

  deps.screening.insertRunWithJobs(
    projectId,
    {
      id: runId,
      projectId,
      protocolVersionId: pvId,
      stage: 'STAGE_1',
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-model',
      thinkingLevel: 'MINIMAL',
      temperature: null,
      serviceTier: null,
      maxOutputTokens: null,
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      spentUsd: 1,
      status: 'COMPLETED',
      totalJobs: 9,
      completedJobs: 9,
      failedJobs: 0,
      promptSha256: 'p1',
      schemaSha256: 's1',
      modelDataSha256: null,
      pdfTokensPerPage: null,
      startedAt: null,
      finishedAt: null,
      createdAt: '2026-10-24T01:00:00.000Z',
    },
    jobs
  );

  const aiConfigs: Array<{
    id: string;
    dec: ScreeningDecision;
    code: ExclusionCode | null;
    needsHuman: boolean;
    conf: ScreeningConfidence;
  }> = [
    { id: 'rec-agr-0', dec: 'INCLUDE', code: null, needsHuman: false, conf: 'HIGH' },
    { id: 'rec-agr-1', dec: 'INCLUDE', code: null, needsHuman: false, conf: 'HIGH' },
    { id: 'rec-agr-2', dec: 'EXCLUDE', code: 'EC-1', needsHuman: false, conf: 'HIGH' },
    { id: 'rec-agr-3', dec: 'EXCLUDE', code: 'EC-2', needsHuman: true, conf: 'LOW' },
    { id: 'rec-agr-4', dec: 'INCLUDE', code: null, needsHuman: true, conf: 'LOW' },
    { id: 'rec-agr-5', dec: 'EXCLUDE', code: 'EC-1', needsHuman: false, conf: 'HIGH' },
    { id: 'rec-agr-6', dec: 'INCLUDE', code: null, needsHuman: false, conf: 'HIGH' },
    { id: 'rec-agr-7', dec: 'EXCLUDE', code: 'EC-1', needsHuman: false, conf: 'HIGH' },
    { id: 'rec-agr-8', dec: 'INCLUDE', code: null, needsHuman: false, conf: 'HIGH' },
  ];

  for (const c of aiConfigs) {
    const callId = `call_${c.id}`;
    deps.screening.insertLlmCall(projectId, {
      id: callId,
      projectId,
      runId,
      jobId: `job_${c.id}`,
      recordId: c.id,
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
      inputTokens: 100,
      outputTokens: 50,
      thinkingTokens: 0,
      cachedTokens: 0,
      usageJson: '{}',
      costUsd: 0.001,
      warning: null,
      durationMs: 100,
      sdkVersion: null,
      createdAt: now,
    });

    const allCodes: ExclusionCode[] = c.code ? [c.code] : [];
    const payload: Stage1Payload = {
      criteria: {
        EC1: { reasoning: '', status: c.dec === 'INCLUDE' ? 'NOT_VIOLATED' : 'VIOLATED', quote: '' },
        EC2: { reasoning: '', status: 'NOT_VIOLATED', quote: '' },
        EC3: { reasoning: '', status: 'NOT_VIOLATED', quote: '' },
      },
      twin_label: 'DT_SELF',
      abstract_missing: false,
      confidence: c.conf,
    };
    const derived: Stage1DerivedResult = {
      decision: c.dec,
      primaryCode: c.code ?? 'NONE',
      allCodes,
      needsHuman: c.needsHuman,
      needsHumanReasons: c.needsHuman ? ['LOW_CONFIDENCE_EXCLUDE'] : [],
      quoteChecks: [],
    };

    deps.screening.insertStageResult(projectId, {
      id: `sr-${c.id}`,
      projectId,
      stage: 'STAGE_1',
      runId,
      llmCallId: callId,
      recordId: c.id,
      decision: c.dec,
      primaryCode: c.code,
      allCodes,
      derived,
      qaTotal: null,
      qaBand: null,
      needsHuman: c.needsHuman,
      needsHumanReasons: c.needsHuman ? ['LOW_CONFIDENCE_EXCLUDE'] : [],
      quoteChecks: [],
      payload,
      createdAt: now,
    });
  }

  // Human overrides & confirmations
  deps.screening.insertHumanDecision(projectId, {
    id: 'hum-r5', projectId, sampleId: null, qaScoresJson: null, stage: 'STAGE_1',
    recordId: 'rec-agr-5', decision: 'INCLUDE', primaryCode: null, allCodes: [],
    mode: 'STANDARD', rationale: 'Human override to include', qaTotal: null,
    qaBand: null, protocolVersionId: pvId, createdAt: '2026-10-24T02:00:00.000Z',
  });

  deps.screening.insertHumanDecision(projectId, {
    id: 'hum-r6', projectId, sampleId: null, qaScoresJson: null, stage: 'STAGE_1',
    recordId: 'rec-agr-6', decision: 'EXCLUDE', primaryCode: 'EC-3', allCodes: ['EC-3'],
    mode: 'STANDARD', rationale: 'Human override to exclude', qaTotal: null,
    qaBand: null, protocolVersionId: pvId, createdAt: '2026-10-24T02:05:00.000Z',
  });

  deps.screening.insertHumanDecision(projectId, {
    id: 'hum-r7', projectId, sampleId: null, qaScoresJson: null, stage: 'STAGE_1',
    recordId: 'rec-agr-7', decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'],
    mode: 'STANDARD', rationale: 'Human confirm exclude', qaTotal: null,
    qaBand: null, protocolVersionId: pvId, createdAt: '2026-10-24T02:10:00.000Z',
  });

  deps.screening.insertHumanDecision(projectId, {
    id: 'hum-r8', projectId, sampleId: null, qaScoresJson: null, stage: 'STAGE_1',
    recordId: 'rec-agr-8', decision: 'INCLUDE', primaryCode: null, allCodes: [],
    mode: 'STANDARD', rationale: 'Human confirm include', qaTotal: null,
    qaBand: null, protocolVersionId: pvId, createdAt: '2026-10-24T02:15:00.000Z',
  });
}
