import { selectSeedsForBulkChase } from '@/domain/snowballing/bulk-chase';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type { SnowballDirection } from '@/domain/snowballing/types';
import type {
  AuditEventRepositoryPort,
  BulkSeedChaseInsertInput,
  ClockPort,
  ProjectRepositoryPort,
  SnowballRepositoryPort,
} from '../ports';

export interface SnowballBulkChaseDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly snowball: SnowballRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
}

export interface LinkBulkCitationImportsInput {
  readonly assignments: ReadonlyArray<{
    readonly batchId: string;
    readonly direction: SnowballDirection;
  }>;
  readonly seedSelectionMode: 'ALL_WITH_DOI' | 'EXPLICIT_IDS';
  readonly seedRecordIds?: ReadonlyArray<string>;
  readonly notes?: string;
}

export interface LinkBulkCitationImportsResult {
  readonly iterationNumber: number;
  readonly linkedSeedsCount: number;
  readonly excludedNoDoiSeedIds: ReadonlyArray<string>;
  readonly insertedCount: number;
  readonly skippedExistingCount: number;
  readonly assignments: ReadonlyArray<{
    readonly batchId: string;
    readonly fileName: string;
    readonly direction: SnowballDirection;
    readonly chasedDate: string;
  }>;
}

export interface AddSnowballSeedNoteInput {
  readonly seedRecordId: string;
  readonly note: string;
}

export interface AddSnowballSeedNoteResult {
  readonly seedRecordId: string;
  readonly note: string;
  readonly createdAt: string;
}

function nextId(clock: ClockPort): string {
  return generateUlid(clock.nowMs(), clock.randomBytes(10));
}

export async function linkBulkCitationImports(
  deps: SnowballBulkChaseDeps,
  projectId: string,
  input: LinkBulkCitationImportsInput
): Promise<Result<LinkBulkCitationImportsResult>> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  if (!input.assignments || input.assignments.length === 0) {
    return err(
      'VALIDATION_ERROR',
      'At least one import batch assignment is required.'
    );
  }

  const seenAssignmentKeys = new Set<string>();
  for (const a of input.assignments) {
    const key = `${a.batchId}::${a.direction}`;
    if (seenAssignmentKeys.has(key)) {
      return err(
        'VALIDATION_ERROR',
        `Duplicate assignment for batch ${a.batchId.slice(-8)} (${a.direction}).`
      );
    }
    seenAssignmentKeys.add(key);
  }

  const availableBatches = await deps.snowball.listAvailableImportBatches(projectId);
  const batchById = new Map(availableBatches.map((b) => [b.batchId, b]));

  const resolvedAssignments: Array<{
    readonly batchId: string;
    readonly fileName: string;
    readonly direction: SnowballDirection;
    readonly chasedDate: string;
  }> = [];

  for (const a of input.assignments) {
    const batch = batchById.get(a.batchId);
    if (!batch) {
      return err(
        'NOT_FOUND',
        `Import batch not found in project (id: ${a.batchId}).`
      );
    }
    resolvedAssignments.push({
      batchId: batch.batchId,
      fileName: batch.fileName,
      direction: a.direction,
      chasedDate: batch.searchDate || batch.createdAt.slice(0, 10),
    });
  }

  const eligibleSeeds = await deps.snowball.getSeedCandidates(projectId);
  const selectionRes = selectSeedsForBulkChase({
    eligibleSeeds: eligibleSeeds.map((s) => ({
      recordId: s.recordId,
      doi: s.doi,
    })),
    seedSelectionMode: input.seedSelectionMode,
    requestedSeedIds: input.seedRecordIds,
  });
  if (!selectionRes.ok) {
    return selectionRes;
  }

  const { selectedSeedIds, excludedNoDoiSeedIds } = selectionRes.value;
  const iterationNumber = await deps.snowball.getNextIterationNumber(projectId);
  const nowIso = deps.clock.nowIso();
  const notes = (input.notes ?? '').trim();

  const rows: BulkSeedChaseInsertInput[] = [];
  for (const a of resolvedAssignments) {
    for (const seedRecordId of selectedSeedIds) {
      rows.push({
        id: nextId(deps.clock),
        iterationNumber,
        seedRecordId,
        direction: a.direction,
        batchId: a.batchId,
        chasedDate: a.chasedDate,
        notes,
        createdAt: nowIso,
      });
    }
  }

  const { insertedCount, skippedExistingCount } =
    await deps.snowball.insertBulkSeedChases(projectId, rows);

  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps.clock),
    eventType: 'SNOWBALL_BULK_IMPORT_LINKED',
    entityType: 'snowball_bulk_chase',
    entityId: nextId(deps.clock),
    payloadJson: JSON.stringify({
      iterationNumber,
      assignments: resolvedAssignments,
      seedRecordIds: selectedSeedIds,
      excludedNoDoiSeedIds,
      insertedCount,
      skippedExistingCount,
      notes,
    }),
    createdAt: nowIso,
  });

  return ok({
    iterationNumber,
    linkedSeedsCount: selectedSeedIds.length,
    excludedNoDoiSeedIds,
    insertedCount,
    skippedExistingCount,
    assignments: resolvedAssignments,
  });
}

export async function addSnowballSeedNote(
  deps: SnowballBulkChaseDeps,
  projectId: string,
  input: AddSnowballSeedNoteInput
): Promise<Result<AddSnowballSeedNoteResult>> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const trimmedNote = input.note.trim();
  if (!trimmedNote) {
    return err('VALIDATION_ERROR', 'Seed note cannot be empty.');
  }

  const eligibleSeeds = await deps.snowball.getSeedCandidates(projectId);
  if (!eligibleSeeds.some((s) => s.recordId === input.seedRecordId)) {
    return err(
      'NOT_FOUND',
      `Seed study not found among confirmed Stage 2 includes (id: ${input.seedRecordId}).`
    );
  }

  const nowIso = deps.clock.nowIso();
  await deps.snowball.insertSeedNote(projectId, {
    id: nextId(deps.clock),
    seedRecordId: input.seedRecordId,
    note: trimmedNote,
    createdAt: nowIso,
  });

  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps.clock),
    eventType: 'SNOWBALL_SEED_NOTE_ADDED',
    entityType: 'snowball_seed',
    entityId: input.seedRecordId,
    payloadJson: JSON.stringify({
      seedRecordId: input.seedRecordId,
      note: trimmedNote,
    }),
    createdAt: nowIso,
  });

  return ok({
    seedRecordId: input.seedRecordId,
    note: trimmedNote,
    createdAt: nowIso,
  });
}
