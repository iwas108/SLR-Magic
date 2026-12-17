import { processImportBatchRows } from '@/domain/identification/dedupe-engine';
import {
  derivePrismaColumn,
  type ImportBatch,
  type MappedImportRow,
  type SearchArm,
  type SearchEntry,
} from '@/domain/identification/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { sha256Hex } from '@/domain/shared/sha256';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  IdentificationUseCaseDeps,
  ManualRecordInput,
} from './identification-dto';

function nextId(deps: IdentificationUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function createManualRecord(
  deps: IdentificationUseCaseDeps,
  projectId: string,
  input: ManualRecordInput
): Result<{ readonly batch: ImportBatch; readonly recordId: string | null }> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const title = input.title.trim();
  if (!title) {
    return err('VALIDATION_ERROR', 'Title is required for manual record entry.');
  }

  const nowIso = deps.clock.nowIso();
  let search: SearchEntry | null = input.searchId
    ? deps.identification.findSearchById(projectId, input.searchId)
    : null;
  if (!search) {
    const searchArm: SearchArm = input.searchArm ?? 'MANUAL';
    search = {
      id: nextId(deps),
      projectId,
      sourceDb: 'Manual',
      searchArm,
      prismaColumn: derivePrismaColumn(searchArm),
      platformInterface: 'Manual single-record entry',
      searchDate: nowIso.slice(0, 10),
      searchString: '',
      filters: '',
      hitsReported: 1,
      notes: 'Auto-created search entry for manual record',
      createdAt: nowIso,
    };
    deps.identification.insertSearch(projectId, search);
  }

  const authors = (input.authors ?? '').trim();
  const year = (input.year ?? '').trim();
  const doi = (input.doi ?? '').trim();
  const mappedRow: MappedImportRow = {
    rowIndex: 1,
    title,
    abstract: (input.abstract ?? '').trim(),
    authors,
    year,
    doi,
    authorKeywords: (input.authorKeywords ?? '').trim(),
    indexTerms: '',
    venue: (input.venue ?? '').trim(),
    documentType: (input.documentType ?? 'Article').trim(),
    dbRecordId: '',
    citationCount: '',
    rawRow: { title, authors, year, doi },
  };

  const processed = processImportBatchRows({
    projectId,
    searchId: search.id,
    batchId: nextId(deps),
    format: 'GENERIC_CSV',
    fileName: `manual-entry-${nowIso.slice(0, 10)}.json`,
    fileSha256: sha256Hex(JSON.stringify(mappedRow.rawRow)),
    rows: [mappedRow],
    automationRemovedCount: 0,
    automationRemovedReason: '',
    otherRemovedCount: 0,
    otherRemovedReason: '',
    notes: 'Manual single-record entry',
    existingActiveRecords: deps.identification.listRecords(projectId),
    nowIso,
    nextId: () => nextId(deps),
  });

  deps.identification.saveBatchAtomic(projectId, {
    batch: processed.batch,
    sourceRows: processed.sourceRows,
    newRecords: processed.insertedRecords,
    updatedRecords: processed.updatedExistingRecords,
    recordSources: processed.recordSources,
  });
  deps.appSettings?.deleteKey?.(`identification.dedupe_candidates.${projectId}`);

  const recordId = processed.recordSources[0]?.recordId ?? null;
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: 'MANUAL_RECORD_CREATED',
    entityType: 'record',
    entityId: recordId ?? processed.batch.id,
    payloadJson: JSON.stringify({ title, batchId: processed.batch.id }),
    createdAt: nowIso,
  });
  return ok({ batch: processed.batch, recordId });
}

export function toggleRecordTag(
  deps: IdentificationUseCaseDeps,
  projectId: string,
  recordId: string,
  tag: string
): Result<{ readonly recordId: string; readonly tags: readonly string[] }> {
  if (!deps.identification.findRecordById(projectId, recordId)) {
    return err('NOT_FOUND', `Record not found (id: ${recordId}).`);
  }
  const cleanTag = tag.trim().toLowerCase();
  if (!cleanTag) return err('VALIDATION_ERROR', 'Tag name cannot be empty.');

  const hasTag = deps.identification
    .listRecordTags(projectId)
    .some((t) => t.recordId === recordId && t.tag === cleanTag);
  const nowIso = deps.clock.nowIso();

  if (hasTag) {
    deps.identification.deleteRecordTag(projectId, recordId, cleanTag);
  } else {
    deps.identification.insertRecordTag(projectId, {
      id: nextId(deps),
      projectId,
      recordId,
      tag: cleanTag,
      createdAt: nowIso,
    });
  }

  const tags = deps.identification
    .listRecordTags(projectId)
    .filter((t) => t.recordId === recordId)
    .map((t) => t.tag);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: hasTag ? 'RECORD_TAG_REMOVED' : 'RECORD_TAG_ADDED',
    entityType: 'record',
    entityId: recordId,
    payloadJson: JSON.stringify({ tag: cleanTag, active: !hasTag }),
    createdAt: nowIso,
  });
  return ok({ recordId, tags });
}
