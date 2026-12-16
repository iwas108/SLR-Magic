import fs from 'node:fs';
import path from 'node:path';
import { matchRecordIdFromFilename } from '@/domain/fulltext/retrieval-progress';
import { err, ok, type Result } from '@/domain/shared/result';
import type { FulltextUseCaseDeps } from './fulltext-dto';
import { storeFullTextFile } from './fulltext-ingest';
import { getResolvedPdfRoot } from './pdf-storage-config';
import { validatePdfLibraryFolderPath } from './fulltext-folder-match';

export async function rescanFolderForRecord(
  deps: FulltextUseCaseDeps,
  projectId: string,
  input: { readonly recordId: string; readonly folderPath?: string }
): Promise<Result<{ readonly found: boolean; readonly fileId?: string; readonly message: string }>> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const pathRes = validatePdfLibraryFolderPath(deps, input.folderPath);
  if (!pathRes.ok) return pathRes;
  const targetPath = pathRes.value;

  const candidateDirs = [targetPath];
  const repoRoot = getResolvedPdfRoot();
  const projectPdfsDir = path.resolve(repoRoot, 'pdfs', projectId);
  if (
    !input.folderPath &&
    fs.existsSync(projectPdfsDir) &&
    path.normalize(projectPdfsDir).toLowerCase() !== path.normalize(targetPath).toLowerCase()
  ) {
    candidateDirs.push(projectPdfsDir);
  }

  const knownIds = new Set([input.recordId]);
  let foundDir: string | null = null;
  let matchingFileName: string | null = null;

  for (const dir of candidateDirs) {
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir);
    const matched = files.find((f) => matchRecordIdFromFilename(f, knownIds).kind === 'MATCHED');
    if (matched) {
      foundDir = dir;
      matchingFileName = matched;
      break;
    }
  }

  if (!matchingFileName || !foundDir) {
    return ok({ found: false, message: `No matching PDF file found in folder for record ${input.recordId}.` });
  }

  const filePath = path.resolve(foundDir, matchingFileName);
  const storeRes = await storeFullTextFile(deps, {
    projectId,
    recordId: input.recordId,
    fileName: matchingFileName,
    relativePath: path.posix.join('pdfs', projectId, matchingFileName),
    matchedBy: 'RECORD_ID_FILENAME',
    source: 'FOLDER_MATCH',
    filePath,
  });

  if (!storeRes.ok) return err(storeRes.code, storeRes.error);
  return ok({
    found: true,
    fileId: storeRes.value.file.id,
    message: `Matched ${matchingFileName} by record ID and linked successfully.`,
  });
}
