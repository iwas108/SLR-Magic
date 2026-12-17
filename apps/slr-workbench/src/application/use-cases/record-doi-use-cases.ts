import { isValidDoi, normalizeDoi } from '@/domain/identification/normalizer';
import type { CanonicalRecord } from '@/domain/identification/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AuditEventRepositoryPort,
  ClockPort,
  IdentificationRepositoryPort,
} from '../ports';

export interface RecordDoiUseCaseDeps {
  readonly clock: ClockPort;
  readonly identification: IdentificationRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
}

export interface UpdateRecordDoiInput {
  readonly recordId: string;
  readonly doi: string;
}

export interface ConflictRecordInfo {
  readonly id: string;
  readonly title: string;
  readonly source: string;
}

export interface UpdateRecordDoiOutput {
  readonly record: CanonicalRecord;
  readonly normalizedDoi: string | null;
}

function resolveRecordSourceLabel(
  deps: Pick<RecordDoiUseCaseDeps, 'identification'>,
  projectId: string,
  record: CanonicalRecord
): string {
  const sources = deps.identification
    .listRecordSources(projectId)
    .filter((s) => s.recordId === record.id);
  if (sources.length > 0) {
    const batches = deps.identification.listBatches(projectId);
    const searches = deps.identification.listSearches(projectId);
    const batchMap = new Map(batches.map((b) => [b.id, b]));
    const searchMap = new Map(searches.map((s) => [s.id, s]));
    for (const src of sources) {
      if (src.batchId) {
        const batch = batchMap.get(src.batchId);
        if (batch) {
          const search = batch.searchId ? searchMap.get(batch.searchId) : null;
          if (search) return `${search.sourceDb} (${batch.fileName})`;
          return batch.fileName;
        }
      }
    }
  }
  return record.venue || 'Import';
}

export function updateRecordDoi(
  deps: RecordDoiUseCaseDeps,
  projectId: string,
  input: UpdateRecordDoiInput
): Result<UpdateRecordDoiOutput> {
  const record = deps.identification.findRecordById(projectId, input.recordId);
  if (!record) {
    return err('NOT_FOUND', `Record not found (id: ${input.recordId}).`);
  }

  const trimmed = input.doi.trim();
  const normalizedDoi = normalizeDoi(trimmed);

  if (trimmed.length > 0) {
    if (!normalizedDoi || !isValidDoi(normalizedDoi)) {
      return err(
        'VALIDATION_ERROR',
        'Invalid DOI format. A DOI must start with "10." followed by 4-9 digits, a slash, and no whitespace.'
      );
    }

    const allRecords = deps.identification.listRecords(projectId);
    const conflict = allRecords.find(
      (r) =>
        r.id !== record.id &&
        r.canonicalIntoId === null &&
        r.doiNorm === normalizedDoi
    );

    if (conflict) {
      const sourceLabel = resolveRecordSourceLabel(deps, projectId, conflict);
      const errorMsg = `This DOI belongs to record "${conflict.title}" (${sourceLabel}). This is probably a duplicate; review it in Duplicates.`;
      return err('CONFLICT', errorMsg, {
        conflictRecord: {
          id: conflict.id,
          title: conflict.title,
          source: sourceLabel,
        },
      });
    }
  }

  const nowIso = deps.clock.nowIso();
  const finalDoi = normalizedDoi || (trimmed.length > 0 ? trimmed : null);
  const updatedRecord: CanonicalRecord = {
    ...record,
    doi: finalDoi,
    doiNorm: normalizedDoi,
    updatedAt: nowIso,
  };

  deps.identification.updateRecord(projectId, updatedRecord);

  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'RECORD_DOI_EDITED',
    entityType: 'record',
    entityId: record.id,
    payloadJson: JSON.stringify({
      field: 'doi',
      oldValue: record.doi,
      newValue: finalDoi,
      source: 'MANUAL',
    }),
    createdAt: nowIso,
  });

  return ok({
    record: updatedRecord,
    normalizedDoi,
  });
}
