import path from 'node:path';
import type { StoredFile } from '@/domain/fulltext/fulltext-rules';
import type { FileCheckRecord } from '@/domain/fulltext/pdf-checks';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AttachManualFullTextInput,
  FulltextUseCaseDeps,
} from './fulltext-dto';
import { storeFullTextFile } from './fulltext-ingest';

export async function attachManualFullText(
  deps: FulltextUseCaseDeps,
  projectId: string,
  input: AttachManualFullTextInput
): Promise<
  Result<{
    readonly file: StoredFile;
    readonly pageCount: number;
    readonly fileCheck: FileCheckRecord;
  }>
> {
  const fileName = input.fileName.trim();
  if (!fileName) {
    return err('VALIDATION_ERROR', 'File name is required.');
  }
  const isEmpty =
    typeof input.rawContent === 'string'
      ? !input.rawContent.trim()
      : (input.rawContent as Buffer | Uint8Array).byteLength === 0;
  if (isEmpty) {
    return err('VALIDATION_ERROR', 'Full-text content cannot be empty.');
  }

  const storeRes = await storeFullTextFile(deps, {
    projectId,
    recordId: input.recordId,
    fileName,
    relativePath: path.posix.join('pdfs', projectId, path.basename(fileName)),
    matchedBy: 'MANUAL',
    source: 'MANUAL',
    rawContent: input.rawContent,
  });

  if (!storeRes.ok) {
    deps.fulltexts.insertRetrievalEvent(projectId, {
      id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
      projectId,
      recordId: input.recordId,
      status: 'SOUGHT',
      source: 'MANUAL',
      notRetrievedReason: null,
      fileId: null,
      detailJson: JSON.stringify({ outcome: 'ERROR', reason: storeRes.error }),
      createdAt: deps.clock.nowIso(),
    });
    return storeRes;
  }

  return ok({
    file: storeRes.value.file,
    pageCount: storeRes.value.file.pageCount ?? 0, // invariant-ok: pageCount defaults to 0 when not yet extracted from PDF
    fileCheck: storeRes.value.fileCheck,
  });
}
