import { isEdgeDtCodebook } from '@/domain/coding/generic-consistency-dsl';
import type { CodebookDef } from '@/domain/coding/validate';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import {
  normalizeDoi,
  normalizeTitle,
  parseYear,
} from '@/domain/identification/normalizer';
import type { ImportFormat } from '@/domain/identification/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { sha256Hex } from '@/domain/shared/sha256';
import { generateUlid } from '@/domain/shared/ulid';
import { evaluateSnowballBatch } from '@/domain/snowballing/snowball-engine';
import type { SecondSourceFetchPreviewDto } from '@/domain/snowballing/second-source-types';
import type {
  SnowballAvailableBatchDto,
  SnowballDirection,
  SnowballIterationDto,
  SnowballIterationStatus,
  SnowballLinkDto,
  SnowballParsedCitation,
  SnowballPrismaMetrics,
  SnowballSeedSummary,
} from '@/domain/snowballing/types';
import type {
  ClockPort,
  CreateSnowballBatchPayload,
  CreateSnowballBatchResult,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
  SnowballRepositoryPort,
} from '../ports';
import {
  detectFileFormat,
  parseContentIntoRows,
} from './snowball-import-helpers';

export interface SnowballUseCaseDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly snowball: SnowballRepositoryPort;
}

export interface SnowballWorkbenchDto {
  readonly seeds: ReadonlyArray<SnowballSeedSummary>;
  readonly iterations: ReadonlyArray<SnowballIterationDto>;
  readonly links: ReadonlyArray<SnowballLinkDto>;
  readonly prismaMetrics: SnowballPrismaMetrics;
  readonly iterationStatus: SnowballIterationStatus;
  readonly availableImportBatches: ReadonlyArray<SnowballAvailableBatchDto>;
  readonly latestSecondSourcePreview?: SecondSourceFetchPreviewDto | null;
}

export interface ExecuteSnowballImportInput {
  readonly seedRecordId: string;
  readonly direction: SnowballDirection;
  readonly fileContent: string;
  readonly fileName: string;
  readonly format?: ImportFormat;
  readonly notes?: string;
}

function nextId(clock: ClockPort): string {
  return generateUlid(clock.nowMs(), clock.randomBytes(10));
}

export async function getSnowballWorkbench(
  deps: SnowballUseCaseDeps,
  projectId: string
): Promise<Result<SnowballWorkbenchDto>> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }

  const [
    seeds,
    iterations,
    links,
    prismaMetrics,
    iterationStatus,
    availableImportBatches,
    fetchRuns,
  ] = await Promise.all([
    deps.snowball.getSeedCandidates(projectId),
    deps.snowball.getIterations(projectId),
    deps.snowball.getLinks(projectId),
    deps.snowball.getPrismaMetrics(projectId),
    deps.snowball.getIterationStatus(projectId),
    deps.snowball.listAvailableImportBatches(projectId),
    deps.snowball.listSecondSourceFetchRuns(projectId),
  ]);

  return ok({
    seeds,
    iterations,
    links,
    prismaMetrics,
    iterationStatus,
    availableImportBatches,
    latestSecondSourcePreview: fetchRuns[0]?.preview ?? null,
  });
}

export async function closeSnowballIteration(
  deps: SnowballUseCaseDeps,
  projectId: string
): Promise<Result<SnowballIterationStatus>> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const status = await deps.snowball.closeIteration(
    projectId,
    deps.clock.nowIso()
  );
  return ok(status);
}

export async function openNextSnowballIteration(
  deps: SnowballUseCaseDeps,
  projectId: string
): Promise<Result<SnowballIterationStatus>> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  if (!deps.snowball.openNextIteration) {
    return err('CONFLICT', 'Opening next iteration is not supported by repository.');
  }
  const status = await deps.snowball.openNextIteration(projectId, deps.clock.nowIso());
  return ok(status);
}

export async function executeSnowballImport(
  deps: SnowballUseCaseDeps & { readonly protocols?: ProtocolRepositoryPort },
  projectId: string,
  input: ExecuteSnowballImportInput
): Promise<Result<CreateSnowballBatchResult>> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  if (!input.seedRecordId?.trim()) {
    return err('VALIDATION_ERROR', 'Seed record ID is required.');
  }
  if (!input.fileContent?.trim()) {
    return err('VALIDATION_ERROR', 'Import file content is empty.');
  }

  const format = detectFileFormat(
    input.fileName,
    input.fileContent,
    input.format
  );
  const mappedRows = parseContentIntoRows(input.fileContent, format);
  if (mappedRows.length === 0) {
    return err('VALIDATION_ERROR', 'No data rows could be parsed from file.');
  }

  const citations: SnowballParsedCitation[] = mappedRows.map((r) => ({
    title: r.title,
    authors: r.authors || null,
    year: parseYear(r.year),
    doi: r.doi || null,
    venue: r.venue || null,
    volume: null,
    issue: null,
    pages: null,
    abstract: r.abstract || null,
    rawRow: r.rawRow,
  }));

  const [existingRecords, existingLinks, nextIterationNum] = await Promise.all([
    deps.snowball.getExistingRecordsForMatching(projectId),
    deps.snowball.getExistingSnowballLinks(projectId),
    deps.snowball.getNextIterationNumber(projectId),
  ]);

  const activeProto = deps.protocols ? selectActiveProtocolVersion(deps.protocols.listByProject(projectId)) : null;
  const enableEdgeDtMissingBenchmarks =
    project.domainContext === 'edge_digital_twins' ||
    ((!project.domainContext || project.domainContext === 'general') &&
      (!activeProto || isEdgeDtCodebook(activeProto.codebook as unknown as CodebookDef)));

  const evaluation = evaluateSnowballBatch({
    seedRecordId: input.seedRecordId,
    direction: input.direction,
    citations,
    existingProjectRecords: existingRecords,
    existingSnowballLinks: existingLinks,
    enableEdgeDtMissingBenchmarks,
  });

  const nowIso = deps.clock.nowIso();
  const iterationId = nextId(deps.clock);
  const batchId = nextId(deps.clock);

  // Allocate record IDs for brand new records
  const newRecords: CreateSnowballBatchPayload['newRecords'][number][] = [];
  const newRecordIdByRowIndex = new Map<number, string>();
  for (const row of evaluation.evaluatedRows) {
    if (!row.matchedRecordId && !row.isDuplicateWithinBatch && row.citation.title) {
      const recId = nextId(deps.clock);
      newRecordIdByRowIndex.set(row.rowIndex, recId);
      newRecords.push({
        id: recId,
        title: row.citation.title,
        titleNorm: normalizeTitle(row.citation.title),
        authors: row.citation.authors ?? null,
        year: row.citation.year ?? null,
        doi: row.citation.doi ?? null,
        doiNorm: normalizeDoi(row.citation.doi),
        venue: row.citation.venue ?? null,
        volume: row.citation.volume ?? null,
        issue: row.citation.issue ?? null,
        pages: row.citation.pages ?? null,
        abstractText: row.citation.abstract ?? null,
        createdAt: nowIso,
        matchedBenchmarkKey: row.matchedBenchmarkKey,
      });
    }
  }

  const evaluatedRowsPayload = evaluation.evaluatedRows.map((r) => ({
    sourceRowId: nextId(deps.clock),
    rowIndex: r.rowIndex,
    citation: r.citation,
    matchedRecordId: r.matchedRecordId,
    matchedBy: r.matchedBy,
    matchedBenchmarkKey: r.matchedBenchmarkKey,
    isDuplicateExisting: r.isDuplicateExisting,
    isDuplicateWithinBatch: r.isDuplicateWithinBatch,
    isSelfCitation: r.isSelfCitation,
  }));

  const linksToInsert: CreateSnowballBatchPayload['linksToInsert'][number][] = [];

  for (let i = 0; i < evaluation.evaluatedRows.length; i++) {
    const row = evaluation.evaluatedRows[i];
    const rowPayload = evaluatedRowsPayload[i];
    if (!row || !rowPayload) continue;
    if (row.isDuplicateWithinBatch || row.isSelfCitation || !row.citation.title) {
      continue;
    }

    const foundId =
      row.matchedRecordId ?? newRecordIdByRowIndex.get(row.rowIndex);

    if (foundId) {
      linksToInsert.push({
        id: nextId(deps.clock),
        foundRecordId: foundId,
        sourceRowId: rowPayload.sourceRowId,
        createdAt: nowIso,
      });
    }
  }

  const payload: CreateSnowballBatchPayload = {
    iteration: {
      id: iterationId,
      iterationNumber: nextIterationNum,
      direction: input.direction,
      notes: input.notes ?? '',
      createdAt: nowIso,
    },
    batch: {
      id: batchId,
      format,
      fileName: input.fileName || 'snowball_citations.csv',
      fileSha256: sha256Hex(input.fileContent),
      rowsInFile: evaluation.totalRows,
      rowsInvalid: evaluation.invalidRowsCount,
      rowsDupWithinFile: evaluation.duplicateWithinBatchCount,
      rowsDupExisting: evaluation.duplicateExistingCount,
      rowsInserted: evaluation.newRecordsCount,
      notes: input.notes ?? '',
      createdAt: nowIso,
    },
    seedRecordId: input.seedRecordId,
    direction: input.direction,
    evaluatedRows: evaluatedRowsPayload,
    newRecords,
    linksToInsert,
  };

  const result = await deps.snowball.createSnowballBatch(projectId, payload);
  return ok(result);
}

export { exportSnowballCsv } from './snowball-import-helpers';
