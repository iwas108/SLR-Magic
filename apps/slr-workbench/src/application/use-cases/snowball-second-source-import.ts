import { isEdgeDtCodebook } from '@/domain/coding/generic-consistency-dsl';
import type { CodebookDef } from '@/domain/coding/validate';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { processImportBatchRows } from '@/domain/identification/dedupe-engine';
import { normalizeDoi, parseYear } from '@/domain/identification/normalizer';
import type { CanonicalRecord } from '@/domain/identification/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { sha256Hex } from '@/domain/shared/sha256';
import { generateUlid } from '@/domain/shared/ulid';
import { findMissingBenchmarkMatch } from '@/domain/snowballing/missing-benchmarks';
import { buildSecondSourceBatchPlans } from '@/domain/snowballing/second-source-engine';
import type { ProtocolRepositoryPort } from '../ports';
import type { SecondSourceCommitBatchPayload } from '../ports/second-source-ports';
import type { SnowballSecondSourceDeps } from './snowball-second-source-use-cases';

export interface ImportSecondSourceResult {
  readonly fetchRunId: string;
  readonly batchIds: ReadonlyArray<string>;
  readonly batchesCreated: number;
  readonly totalNewRecords: number;
  readonly totalDuplicatesMatched: number;
  readonly totalAutomationRemoved: number;
  readonly totalLinksCreated: number;
}

export async function importSecondSourcePreview(
  deps: SnowballSecondSourceDeps & { readonly protocols?: ProtocolRepositoryPort },
  projectId: string,
  input: { readonly fetchRunId: string; readonly enableEdgeDtMissingBenchmarks?: boolean }
): Promise<Result<ImportSecondSourceResult>> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const activeProto = deps.protocols ? selectActiveProtocolVersion(deps.protocols.listByProject(projectId)) : null;
  const enableEdgeDtBenchmarks =
    input.enableEdgeDtMissingBenchmarks ??
    (project.domainContext === 'edge_digital_twins' ||
      ((!project.domainContext || project.domainContext === 'general') &&
        (!activeProto || isEdgeDtCodebook(activeProto.codebook as unknown as CodebookDef))));

  const fetchRun = await deps.snowball.findSecondSourceFetchRun(
    projectId,
    input.fetchRunId
  );
  if (!fetchRun) {
    return err(
      'NOT_FOUND',
      `Second-source fetch preview not found (id: ${input.fetchRunId}).`
    );
  }
  if (fetchRun.status === 'IMPORTED') {
    return err(
      'CONFLICT',
      'This second-source citation preview has already been imported.'
    );
  }

  const plans = buildSecondSourceBatchPlans(fetchRun.preview);
  const nowIso = deps.clock.nowIso();
  const nextId = () => generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));

  const workingRecords: CanonicalRecord[] = [
    ...deps.identification.listRecords(projectId),
  ];
  const existingLinks = await deps.snowball.getExistingSnowballLinks(projectId);
  const seenLinkKeys = new Set(
    existingLinks.map((l) => `${l.seedRecordId}::${l.foundRecordId}::${l.direction}`)
  );

  const seedDoiById = new Map(
    fetchRun.preview.perSeed.map((s) => [s.seedRecordId, s.seedDoi])
  );

  const commitBatches: SecondSourceCommitBatchPayload[] = [];
  let totalNewRecords = 0;
  let totalDuplicatesMatched = 0;
  let totalAutomationRemoved = 0;

  for (const plan of plans) {
    const searchId = nextId();
    const batchId = nextId();
    const iterationId = nextId();
    const seedDois = plan.allSeedRecordIds
      .map((id) => seedDoiById.get(id) ?? id)
      .join(', ');
    const searchString = `Seeds (${plan.allSeedRecordIds.length}): ${seedDois}`;
    const filters =
      fetchRun.preview.enableProtocol8Filter !== false
        ? 'Protocol §8: Article or Conference paper, English'
        : 'None (all document types & languages)';

    const processed = processImportBatchRows({
      projectId,
      searchId,
      batchId,
      format: 'GENERIC_CSV',
      fileName: plan.fileName,
      fileSha256: sha256Hex(
        JSON.stringify({
          fetchRunId: fetchRun.id,
          source: plan.source,
          direction: plan.direction,
          dois: plan.rows.map((r) => r.doi),
          removed: plan.removedAutomationRows.map((r) => r.doi),
        })
      ),
      rows: plan.rows,
      removedAutomationRows: plan.removedAutomationRows,
      automationRemovedCount: plan.automationRemovedCount,
      automationRemovedReason: plan.automationRemovedReason,
      otherRemovedCount: 0,
      otherRemovedReason: '',
      notes: `Second-source citation fetch (${plan.platformInterface})`,
      existingActiveRecords: workingRecords,
      nowIso,
      nextId,
    });

    workingRecords.push(...processed.insertedRecords);
    totalNewRecords += processed.batch.rowsInserted;
    totalDuplicatesMatched +=
      processed.batch.rowsDupExisting + processed.batch.rowsDupWithinFile;
    totalAutomationRemoved += processed.batch.automationRemovedCount;

    const sourceRowById = new Map(processed.sourceRows.map((sr) => [sr.id, sr]));
    const benchmarkTags: Array<{
      readonly recordId: string;
      readonly tag: string;
      readonly createdAt: string;
    }> = [];
    const seenBench = new Set<string>();
    const links: Array<{
      readonly id: string;
      readonly seedRecordId: string;
      readonly foundRecordId: string;
      readonly direction: 'BACKWARD' | 'FORWARD';
      readonly sourceRowId: string;
      readonly createdAt: string;
    }> = [];

    for (const rs of processed.recordSources) {
      if (
        !rs.recordId ||
        (rs.status !== 'PRIMARY' &&
          rs.status !== 'DUP_EXISTING' &&
          rs.status !== 'DUP_WITHIN_FILE')
      ) {
        continue;
      }
      const sr = sourceRowById.get(rs.sourceRowId);
      const doiNorm = normalizeDoi(sr?.rawDoi);
      const bench = enableEdgeDtBenchmarks
        ? findMissingBenchmarkMatch({
            doi: sr?.rawDoi ?? null,
            title: sr?.rawTitle ?? '',
            year: parseYear(sr?.rawYear ?? null),
            authors: sr?.rawAuthors ?? null,
          })
        : null;
      if (bench && !seenBench.has(rs.recordId)) {
        seenBench.add(rs.recordId);
        benchmarkTags.push(
          { recordId: rs.recordId, tag: 'benchmark', createdAt: nowIso },
          {
            recordId: rs.recordId,
            tag: 'citation_chasing_benchmark',
            createdAt: nowIso,
          }
        );
      }

      const seedIds = doiNorm
        ? (plan.seedRecordIdsByDoi.get(doiNorm) ?? plan.allSeedRecordIds)
        : plan.allSeedRecordIds;
      for (const seedRecordId of seedIds) {
        if (seedRecordId === rs.recordId) continue;
        const linkKey = `${seedRecordId}::${rs.recordId}::${plan.direction}`;
        if (seenLinkKeys.has(linkKey)) continue;
        seenLinkKeys.add(linkKey);
        links.push({
          id: nextId(),
          seedRecordId,
          foundRecordId: rs.recordId,
          direction: plan.direction,
          sourceRowId: rs.sourceRowId,
          createdAt: nowIso,
        });
      }
    }

    commitBatches.push({
      search: {
        id: searchId,
        sourceDb: 'Citation chasing',
        searchArm:
          plan.direction === 'BACKWARD'
            ? 'BACKWARD_CITATION'
            : 'FORWARD_CITATION',
        prismaColumn: 'OTHER_METHODS',
        platformInterface: plan.platformInterface,
        searchDate: fetchRun.fetchDate,
        searchString,
        filters,
        hitsReported: plan.hitsReported,
        notes: `Second-source fetch run ${fetchRun.id.slice(-8)}`,
        createdAt: nowIso,
      },
      iteration: {
        id: iterationId,
        iterationNumber: fetchRun.iterationNumber,
        direction: plan.direction,
        notes: `${plan.platformInterface} (${plan.direction.toLowerCase()})`,
        createdAt: nowIso,
      },
      batch: processed.batch,
      sourceRows: processed.sourceRows.map((sr) => ({
        id: sr.id,
        rowIndex: sr.rowIndex,
        rawDoi: sr.rawDoi,
        rawTitle: sr.rawTitle,
        rawYear: sr.rawYear,
        rawAuthors: sr.rawAuthors,
        rawRowJson: sr.rawRowJson,
        createdAt: sr.createdAt,
      })),
      newRecords: processed.insertedRecords.map((rec) => ({
        id: rec.id,
        title: rec.title,
        titleNorm: rec.titleNorm,
        abstract: rec.abstract,
        authors: rec.authors,
        year: rec.year,
        doi: rec.doi,
        doiNorm: rec.doiNorm,
        venue: rec.venue,
        documentType: rec.documentType,
        createdAt: rec.createdAt,
      })),
      recordSources: processed.recordSources.map((rs) => ({
        id: rs.id,
        sourceRowId: rs.sourceRowId,
        recordId: rs.recordId,
        status: rs.status,
        matchedBy: rs.matchedBy,
        createdAt: rs.createdAt,
      })),
      benchmarkTags,
      links,
      chasedSeeds: fetchRun.preview.perSeed.map((s) => ({ seedRecordId: s.seedRecordId })),
    });
  }

  const { batchIds, totalLinksCreated } =
    await deps.snowball.commitSecondSourceImportAtomic(projectId, {
      fetchRunId: fetchRun.id,
      importedAt: nowIso,
      batches: commitBatches,
    });

  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(),
    eventType: 'SNOWBALL_SECOND_SOURCE_IMPORTED',
    entityType: 'snowball_fetch_run',
    entityId: fetchRun.id,
    payloadJson: JSON.stringify({
      fetchRunId: fetchRun.id,
      batchIds,
      totalNewRecords,
      totalDuplicatesMatched,
      totalAutomationRemoved,
      totalLinksCreated,
    }),
    createdAt: nowIso,
  });

  return ok({
    fetchRunId: fetchRun.id,
    batchIds,
    batchesCreated: batchIds.length,
    totalNewRecords,
    totalDuplicatesMatched,
    totalAutomationRemoved,
    totalLinksCreated,
  });
}
