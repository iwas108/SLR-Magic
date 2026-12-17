import {
  validateNotRetrievedReason,
  type RetrievalEvent,
} from '@/domain/fulltext/fulltext-rules';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  FulltextUseCaseDeps,
  MarkNotRetrievedInput,
} from './fulltext-dto';

export {
  validatePdfLibraryFolderPath,
  bulkMatchFullTextFolder,
  acceptFolderMatchProposals,
} from './fulltext-folder-match';

export {
  lookupUnpaywallForRecord,
  batchLookupUnpaywall,
} from './fulltext-unpaywall';

function nextId(deps: FulltextUseCaseDeps): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export function markFullTextNotRetrieved(
  deps: FulltextUseCaseDeps,
  projectId: string,
  input: MarkNotRetrievedInput
): Result<RetrievalEvent> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const record = deps.identification.findRecordById(projectId, input.recordId);
  if (!record) {
    return err('NOT_FOUND', `Record not found (id: ${input.recordId}).`);
  }

  const reasonRes = validateNotRetrievedReason(input.reason);
  if (!reasonRes.ok) return reasonRes;

  const nowIso = deps.clock.nowIso();
  const event: RetrievalEvent = {
    id: nextId(deps),
    projectId,
    recordId: record.id,
    status: 'NOT_RETRIEVED',
    source: 'MANUAL',
    notRetrievedReason: reasonRes.value,
    fileId: null,
    detailJson: JSON.stringify({ outcome: reasonRes.value, notes: (input.notes ?? '').trim() }),
    createdAt: nowIso,
  };

  deps.fulltexts.insertRetrievalEvent(projectId, event);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps),
    eventType: 'FULLTEXT_MARKED_NOT_RETRIEVED',
    entityType: 'record',
    entityId: record.id,
    payloadJson: JSON.stringify({ reason: reasonRes.value, notes: (input.notes ?? '').trim() }),
    createdAt: nowIso,
  });

  return ok(event);
}
