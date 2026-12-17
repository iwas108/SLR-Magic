import type { StoredFile } from './fulltext-rules';
import type { FileCheckDecisionAction } from './pdf-checks';

export interface SelectActiveFileInput {
  readonly recordId: string;
  readonly files: readonly StoredFile[];
  readonly getFileDecision?: (
    fileId: string
  ) => { readonly action: FileCheckDecisionAction } | null | undefined;
}

/**
 * Single domain rule to determine the active file for a record.
 * Used by both Full texts retrieval state and Review source viewing.
 *
 * Rules:
 * 1. Only consider files attached to the given record.
 * 2. Exclude any file marked REJECT or REPLACE.
 * 3. If one or more candidate files are CONFIRMED, select the latest confirmed file.
 * 4. Otherwise, select the latest valid attached file.
 */
export function selectActiveFileForRecord(
  input: SelectActiveFileInput
): StoredFile | null {
  const recordFiles = input.files.filter((f) => f.recordId === input.recordId);
  if (recordFiles.length === 0) return null;

  const validFiles = recordFiles.filter((f) => {
    const dec = input.getFileDecision?.(f.id);
    return dec?.action !== 'REJECT' && dec?.action !== 'REPLACE';
  });

  if (validFiles.length === 0) return null;

  const confirmedFiles = validFiles.filter((f) => {
    const dec = input.getFileDecision?.(f.id);
    return dec?.action === 'CONFIRM';
  });

  if (confirmedFiles.length > 0) {
    return confirmedFiles[confirmedFiles.length - 1]!;
  }

  return validFiles[validFiles.length - 1]!;
}
