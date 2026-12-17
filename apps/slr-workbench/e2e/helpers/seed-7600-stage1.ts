import { createDatabaseHandle } from '../../src/infra/db/connection';
import { SqliteIdentificationRepository } from '../../src/infra/repositories/identification-repository';
import { SqliteProjectRepository } from '../../src/infra/repositories/project-repository';
import { SqliteProtocolRepository } from '../../src/infra/repositories/protocol-repository';
import { SqliteScreeningRepository } from '../../src/infra/repositories/screening-repository';
import { isAllowedE2eDbPath } from '../../test-support/llm/mock-llm-provider';
import { parseRfc4180Csv } from '../../src/domain/identification/csv-parser';
import type {
  CanonicalRecord,
  ImportBatch,
  RecordSource,
  SearchEntry,
  SourceRow,
} from '../../src/domain/identification/types';
import type {
  ExclusionCode,
  NeedsHumanReason,
  Stage1DerivedResult,
  Stage1Payload,
} from '../../src/domain/screening/types';

export { parseRfc4180Csv as parseExportCsv };

export function assertAllowedE2eSeedDbPath(dbPath?: string | null): void {
  if (process.env.PLAYWRIGHT !== '1' || !isAllowedE2eDbPath(dbPath)) {
    throw new Error(
      'Refusing to seed 7,600 records: PLAYWRIGHT=1 and an isolated e2e database path (data/e2e-test.db or data/e2e-realistic.db) are required.'
    );
  }
}

export interface Seed7600Stage1Result {
  readonly projectId: string;
  readonly protocolVersionId: string;
  readonly totalRecords: number;
  readonly targetPage20RecordId: string;
  readonly targetPage20Position: number;
  readonly searchRecordId: string;
  readonly searchLast8: string;
}

function seedIdentification7600(
  identification: SqliteIdentificationRepository,
  projectId: string,
  totalRecords: number,
  isoDate: string
): CanonicalRecord[] {
  const search: SearchEntry = {
    id: `search_7600_${projectId.slice(-8)}`,
    projectId,
    sourceDb: 'Scopus',
    searchArm: 'S1',
    prismaColumn: 'DATABASES',
    platformInterface: 'Web',
    searchDate: '2026-10-24',
    searchString: 'TITLE-ABS-KEY("digital twin" AND "edge")',
    filters: '',
    hitsReported: totalRecords,
    notes: '7,600-record scale E2E seed',
    createdAt: isoDate,
  };
  identification.insertSearch(projectId, search);

  const batch: ImportBatch = {
    id: `batch_7600_${projectId.slice(-8)}`,
    projectId,
    searchId: search.id,
    format: 'SCOPUS_CSV',
    fileName: 'scopus-7600-scale.csv',
    fileSha256: 'e2e76000123456789abcdef0123456789abcdef0123456789abcdef012345678',
    rowsInFile: totalRecords,
    rowsInvalid: 0,
    rowsDupWithinFile: 0,
    rowsDupExisting: 0,
    rowsInserted: totalRecords,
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

  for (let i = 0; i < totalRecords; i++) {
    const suffix = `REC${String(i).padStart(5, '0')}`;
    const recId = `01M5SCALE000000000${suffix}`;
    const rowId = `01M5SROW0000000000${suffix}`;
    const title = `Edge Digital Twin Observer Study ${i} on Microcontroller Drive Telemetry`;
    const abstractText = `Background: Industrial cyber-physical systems require deterministic state estimation for study ${i}. Objective: Evaluate embedded digital twin observer on dual-core microcontrollers. Methodology: Extended Kalman filter with fixed-point arithmetic and direct memory sensor buffering. Experimental Setup: Benchmarked on 3.7 kW dynamometer under step loads. Quantitative Results: Achieved 120 microsecond execution latency and 1.3% root-mean-square error. Conclusion: Viable for edge deployment.`;
    const doi = `10.1016/j.compind.2025.${10000 + i}`;

    records.push({
      id: recId, projectId, canonicalIntoId: null, title, titleNorm: title.toLowerCase(),
      abstract: abstractText, authors: 'Lovelace, A., & Babbage, C.', year: 2020 + (i % 6),
      doi, doiNorm: doi, authorKeywords: 'digital twin; edge computing; observer',
      indexTerms: 'microcontroller; state estimation', venue: 'Elsevier Comput. Ind.',
      documentType: 'Article', dbRecordId: null, citationCount: i % 25, createdAt: isoDate, updatedAt: isoDate,
    });
    sourceRows.push({
      id: rowId, projectId, batchId: batch.id, rowIndex: i + 1, dbRecordId: null, rawDoi: doi,
      rawTitle: title, rawYear: String(2020 + (i % 6)), rawAuthors: 'Lovelace, A., & Babbage, C.',
      rawRowJson: '{}', createdAt: isoDate,
    });
    recordSources.push({
      id: `01M5RSRC0000000000${suffix}`, projectId, batchId: batch.id, sourceRowId: rowId,
      recordId: recId, status: 'PRIMARY', matchedBy: null, createdAt: isoDate,
    });
  }

  identification.saveBatchAtomic(projectId, {
    batch, sourceRows, newRecords: records, updatedRecords: [], recordSources,
  });
  return records;
}

function seedScreeningResults7600(
  screening: SqliteScreeningRepository,
  projectId: string,
  pvId: string,
  records: readonly CanonicalRecord[],
  isoDate: string
): void {
  const totalRecords = records.length;
  const runId = `run_7600_${projectId.slice(-8)}`;
  const jobs = records.map((r, i) => ({
    id: `job_7600_${String(i).padStart(5, '0')}`, projectId, runId, recordId: r.id,
    stage: 'STAGE_1' as const, status: 'SUCCEEDED' as const, attempts: 1, lastError: null,
    createdAt: isoDate, updatedAt: isoDate,
  }));

  screening.insertRunWithJobs(
    projectId,
    {
      id: runId, projectId, protocolVersionId: pvId, stage: 'STAGE_1', runKind: 'PRODUCTION',
      provider: 'MOCK', modelId: 'mock-stage1', thinkingLevel: 'MINIMAL', temperature: null,
      serviceTier: null, maxOutputTokens: null, concurrency: 4, minDelayMs: 0, budgetCapUsd: 10,
      spentUsd: 0, status: 'COMPLETED', totalJobs: totalRecords, completedJobs: totalRecords,
      failedJobs: 0, promptSha256: 'p_7600', schemaSha256: 's_7600', modelDataSha256: null,
      pdfTokensPerPage: null, startedAt: isoDate, finishedAt: isoDate, createdAt: isoDate,
    },
    jobs
  );

  for (let i = 0; i < totalRecords; i++) {
    const recId = records[i]!.id;
    const callId = `call_7600_${String(i).padStart(5, '0')}`;
    const jobId = `job_7600_${String(i).padStart(5, '0')}`;
    const isLowConf = i < 5;
    const isUnverified = i >= 5 && i < 10;
    const needsHuman = isLowConf || isUnverified;
    const isExclude = i < 1510;
    const code: ExclusionCode | null = isLowConf
      ? 'EC-1'
      : isUnverified
        ? 'EC-2'
        : isExclude
          ? i % 3 === 0 ? 'EC-1' : i % 3 === 1 ? 'EC-2' : 'EC-3'
          : null;
    const allCodes: ExclusionCode[] = code ? [code] : [];
    const reasons: NeedsHumanReason[] = isLowConf
      ? ['LOW_CONFIDENCE_EXCLUDE']
      : isUnverified
        ? ['UNVERIFIED_QUOTE']
        : [];

    screening.insertLlmCall(projectId, {
      id: callId, projectId, runId, jobId, recordId: recId, provider: 'MOCK', attemptNumber: 1,
      modelId: 'mock-stage1', thinkingLevel: 'MINIMAL', status: 'completed', errorCode: null,
      errorMessage: null, interactionId: null, serviceTier: null, temperature: null,
      maxOutputTokens: null, inputMethod: 'text_only', pdfSha256: null, fileUri: null,
      requestHash: 'req_hash', rawResponseText: '{}', rawRequestJson: '{}', inputTokens: 120,
      outputTokens: 60, thinkingTokens: 0, cachedTokens: 0, usageJson: '{}', costUsd: 0,
      warning: null, durationMs: 10, sdkVersion: null, createdAt: isoDate,
    });

    const payload: Stage1Payload = {
      criteria: {
        EC1: { reasoning: 'Evaluated publication type.', status: code === 'EC-1' ? 'VIOLATED' : 'NOT_VIOLATED', quote: 'Industrial cyber-physical systems' },
        EC2: { reasoning: 'Evaluated physical asset.', status: code === 'EC-2' ? 'VIOLATED' : 'NOT_VIOLATED', quote: 'embedded digital twin observer' },
        EC3: { reasoning: 'Evaluated model formulation.', status: code === 'EC-3' ? 'VIOLATED' : 'NOT_VIOLATED', quote: 'Extended Kalman filter' },
      },
      twin_label: isExclude ? 'UNCLEAR' : 'DT_SELF',
      abstract_missing: false,
      confidence: isLowConf ? 'LOW' : 'HIGH',
    };
    const derived: Stage1DerivedResult = {
      decision: isExclude ? 'EXCLUDE' : 'INCLUDE', primaryCode: code ?? 'NONE', allCodes,
      needsHuman, needsHumanReasons: reasons, quoteChecks: [],
    };
    screening.insertStageResult(projectId, {
      id: `sr_7600_${String(i).padStart(5, '0')}`, projectId, stage: 'STAGE_1', runId, llmCallId: callId,
      recordId: recId, decision: isExclude ? 'EXCLUDE' : 'INCLUDE', primaryCode: code, allCodes, derived,
      qaTotal: null, qaBand: null, needsHuman, needsHumanReasons: reasons, quoteChecks: [], payload, createdAt: isoDate,
    });
  }
}

export async function seedE2eScale7600Stage1(params: {
  readonly dbPath: string;
  readonly projectName: string;
}): Promise<Seed7600Stage1Result> {
  assertAllowedE2eSeedDbPath(params.dbPath);
  const dbHandle = createDatabaseHandle(params.dbPath);
  try {
    const projects = new SqliteProjectRepository(dbHandle.db);
    const protocols = new SqliteProtocolRepository(dbHandle.db);
    const identification = new SqliteIdentificationRepository(dbHandle.db);
    const screening = new SqliteScreeningRepository(dbHandle.db, dbHandle.sqlite);

    const project = projects.listAll().find((p) => p.name === params.projectName);
    if (!project) throw new Error(`Project not found by name: ${params.projectName}`);
    const activeProtocol = protocols.listByProject(project.id)[0];
    if (!activeProtocol) throw new Error(`No protocol version found for project: ${project.id}`);

    const totalRecords = 7600;
    const isoDate = '2026-10-24T12:00:00.000Z';
    const seedTx = dbHandle.sqlite.transaction(() => {
      const records = seedIdentification7600(identification, project.id, totalRecords, isoDate);
      seedScreeningResults7600(screening, project.id, activeProtocol.id, records, isoDate);
    });
    seedTx();

    return {
      projectId: project.id,
      protocolVersionId: activeProtocol.id,
      totalRecords,
      targetPage20RecordId: '01M5SCALE000000000REC00999',
      targetPage20Position: 1000,
      searchRecordId: '01M5SCALE000000000REC04321',
      searchLast8: 'REC04321',
    };
  } finally {
    dbHandle.sqlite.close();
  }
}
