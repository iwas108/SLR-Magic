import type { IdentificationRepositoryPort } from '../ports/identification-ports';
import type { ScreeningRepositoryPort } from '../ports/screening-ports';
import type {
  CanonicalRecord,
  ImportBatch,
  RecordSource,
  SearchEntry,
  SourceRow,
} from '@/domain/identification/types';
import type { ExclusionCode, Stage1DerivedResult, Stage1Payload } from '@/domain/screening/types';

export interface BenchmarkDeps {
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly dbHandle?: { readonly sqlite: { transaction: <T>(fn: () => T) => () => T } };
}

export function seedBenchmark7600(
  deps: BenchmarkDeps,
  projectId: string,
  pvId: string
): void {
  const runSeed = () => {
    const isoDate = '2026-01-01T00:00:00.000Z';
    const search: SearchEntry = {
      id: 'search-scale-1',
      projectId,
      sourceDb: 'Scopus',
      searchArm: 'OTHER',
      prismaColumn: 'DATABASES',
      platformInterface: 'Web',
      searchDate: '2026-01-01',
      searchString: 'scale benchmark query',
      filters: '',
      hitsReported: 7600,
      notes: '',
      createdAt: isoDate,
    };
    deps.identification.insertSearch(projectId, search);

    const batch: ImportBatch = {
      id: 'batch-scale-1',
      projectId,
      searchId: search.id,
      format: 'SCOPUS_CSV',
      fileName: 'benchmark-7600.csv',
      fileSha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      rowsInFile: 7600,
      rowsInvalid: 0,
      rowsDupWithinFile: 0,
      rowsDupExisting: 0,
      rowsInserted: 7600,
      automationRemovedCount: 0,
      automationRemovedReason: '',
      otherRemovedCount: 0,
      otherRemovedReason: '',
      isLegacy: false,
      notes: '',
      createdAt: isoDate,
    };

    const records: CanonicalRecord[] = [];
    const sourceRows: SourceRow[] = [];
    const recordSources: RecordSource[] = [];

    for (let i = 0; i < 7600; i++) {
      const recId = `rec-${String(i).padStart(5, '0')}`;
      const rowId = `row-${String(i).padStart(5, '0')}`;
      records.push({
        id: recId,
        projectId,
        canonicalIntoId: null,
        title: `Study Number ${i}: Digital Twin State Observer in Electrical Drives`,
        titleNorm: `study number ${i} digital twin state observer in electrical drives`,
        abstract: `Background: Industrial cyber-physical systems require deterministic state estimation for study ${i}. Objective: Evaluate embedded digital twin observer on dual-core microcontrollers. Methodology: Extended Kalman filter with fixed-point arithmetic and DMA sensor buffering. Results: Achieved 120 microsecond execution latency and 1.3% RMSE across 7,600 benchmark records.`,
        authors: `Author ${i % 100}, Researcher ${i % 50}`,
        year: 2020 + (i % 5),
        doi: `10.1000/scale.${i}`,
        doiNorm: `10.1000/scale.${i}`,
        authorKeywords: 'digital twin; observer; latency',
        indexTerms: 'control systems',
        venue: 'IEEE Transactions on Industrial Informatics',
        documentType: 'Journal Article',
        dbRecordId: null,
        citationCount: null,
        createdAt: isoDate,
        updatedAt: isoDate,
      });

      sourceRows.push({
        id: rowId,
        projectId,
        batchId: batch.id,
        rowIndex: i + 1,
        dbRecordId: null,
        rawDoi: `10.1000/scale.${i}`,
        rawTitle: `Study Number ${i}`,
        rawYear: '2020',
        rawAuthors: 'Author Name',
        rawRowJson: '{}',
        createdAt: isoDate,
      });

      recordSources.push({
        id: `rs-${String(i).padStart(5, '0')}`,
        projectId,
        batchId: batch.id,
        sourceRowId: rowId,
        recordId: recId,
        status: 'PRIMARY',
        matchedBy: null,
        createdAt: isoDate,
      });
    }

    deps.identification.saveBatchAtomic(projectId, {
      batch,
      sourceRows,
      newRecords: records,
      updatedRecords: [],
      recordSources,
    });

    const runId = 'run-scale-1';
    const numResults = 7600;
    const jobs = Array.from({ length: numResults }, (_, i) => ({
      id: `job-scale-${String(i).padStart(5, '0')}`,
      projectId,
      runId,
      recordId: `rec-${String(i).padStart(5, '0')}`,
      stage: 'STAGE_1' as const,
      status: 'SUCCEEDED' as const,
      attempts: 1,
      lastError: null,
      createdAt: isoDate,
      updatedAt: isoDate,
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
        totalJobs: numResults,
        completedJobs: numResults,
        failedJobs: 0,
        promptSha256: 'p1',
        schemaSha256: 's1',
        modelDataSha256: null,
        pdfTokensPerPage: null,
        startedAt: null,
        finishedAt: null,
        createdAt: isoDate,
      },
      jobs
    );

    for (let i = 0; i < numResults; i++) {
      const recId = `rec-${String(i).padStart(5, '0')}`;
      const callId = `call-scale-${String(i).padStart(5, '0')}`;
      const isExclude = i % 2 === 0;
      const needsHuman = i % 5 === 0;
      const code: ExclusionCode | null = isExclude ? (i % 4 === 0 ? 'EC-1' : 'EC-2') : null;
      const allCodes: ExclusionCode[] = code ? [code] : [];

      deps.screening.insertLlmCall(projectId, {
        id: callId,
        projectId,
        runId,
        jobId: `job-scale-${String(i).padStart(5, '0')}`,
        recordId: recId,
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
        createdAt: isoDate,
      });

      const payload: Stage1Payload = {
        criteria: {
          EC1: { reasoning: 'Evaluated publication type and language against EC-1.', status: isExclude ? 'VIOLATED' : 'NOT_VIOLATED', quote: 'Industrial cyber-physical systems' },
          EC2: { reasoning: 'Evaluated physical asset and domain against EC-2.', status: 'NOT_VIOLATED', quote: 'embedded digital twin observer' },
          EC3: { reasoning: 'Evaluated model-based twin formulation against EC-3.', status: 'NOT_VIOLATED', quote: 'Extended Kalman filter' },
        },
        twin_label: 'DT_SELF',
        abstract_missing: false,
        confidence: needsHuman ? 'LOW' : 'HIGH',
      };

      const derived: Stage1DerivedResult = {
        decision: isExclude ? 'EXCLUDE' : 'INCLUDE',
        primaryCode: code ?? 'NONE',
        allCodes,
        needsHuman,
        needsHumanReasons: needsHuman ? ['LOW_CONFIDENCE_EXCLUDE'] : [],
        quoteChecks: [],
      };

      deps.screening.insertStageResult(projectId, {
        id: `sr-${recId}`,
        projectId,
        stage: 'STAGE_1',
        runId,
        llmCallId: callId,
        recordId: recId,
        decision: isExclude ? 'EXCLUDE' : 'INCLUDE',
        primaryCode: code,
        allCodes,
        derived,
        qaTotal: null,
        qaBand: null,
        needsHuman,
        needsHumanReasons: needsHuman ? ['LOW_CONFIDENCE_EXCLUDE'] : [],
        quoteChecks: [],
        payload,
        createdAt: isoDate,
      });
    }
  };

  if (deps.dbHandle?.sqlite) {
    deps.dbHandle.sqlite.transaction(runSeed)();
  } else {
    runSeed();
  }
}
