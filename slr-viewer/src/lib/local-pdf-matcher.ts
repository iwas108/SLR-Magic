export type LocalPdfMatchReason = 'manual' | 'filename' | 'paper_id' | 'doi';

export interface LocalPdfMatchResult {
  readonly file: File;
  readonly matchReason: LocalPdfMatchReason;
}

export function isPdfFile(file: { readonly name: string; readonly type?: string }): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

/**
 * Checks whether the byte header contains ASCII "%PDF-" within the first 1024 bytes.
 */
export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  const scanLimit = Math.min(bytes.length, 1024);
  if (scanLimit < 5) return false;
  for (let i = 0; i <= scanLimit - 5; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

export function extractPdfBasename(rawPath: unknown): string {
  if (typeof rawPath !== 'string') return '';
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return '';
  const segments = trimmed.split(/[/\\]/).filter(Boolean);
  if (segments.length === 0) return '';
  return segments[segments.length - 1]!.toLowerCase();
}

export function normalizePdfToken(value: string): string {
  return value
    .replace(/\.pdf$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function matchLocalPdfForPaper(
  paper: Record<string, unknown> | null | undefined,
  folderFilesByName: ReadonlyMap<string, File>,
  manualFilesByPaperId: ReadonlyMap<string, File>
): LocalPdfMatchResult | null {
  if (!paper) return null;

  const rawPaperId = String(paper.Paper_ID ?? paper.paper_id ?? '').trim();
  if (rawPaperId) {
    const manualFile = manualFilesByPaperId.get(rawPaperId);
    if (manualFile) {
      return { file: manualFile, matchReason: 'manual' };
    }
  }

  if (folderFilesByName.size === 0) return null;

  // 1. Exact lowercased basename match against recorded Local_PDF_Path
  const expectedBasename = extractPdfBasename(paper.Local_PDF_Path ?? paper.local_pdf_path);
  if (expectedBasename) {
    const exactByBasename = folderFilesByName.get(expectedBasename);
    if (exactByBasename) {
      return { file: exactByBasename, matchReason: 'filename' };
    }
  }

  // 2. Paper ID match (exact stem or delimited prefix e.g. P1_smith_2024.pdf, never P10.pdf)
  if (rawPaperId) {
    const rawIdLower = rawPaperId.toLowerCase();
    const normId = normalizePdfToken(rawIdLower);

    for (const [lowerName, file] of folderFilesByName.entries()) {
      const stemLower = lowerName.replace(/\.pdf$/i, '');
      if (stemLower === rawIdLower || (normId.length > 0 && normalizePdfToken(stemLower) === normId)) {
        return { file, matchReason: 'paper_id' };
      }
    }

    for (const [lowerName, file] of folderFilesByName.entries()) {
      const stemLower = lowerName.replace(/\.pdf$/i, '');
      if (stemLower.startsWith(rawIdLower) && stemLower.length > rawIdLower.length) {
        const nextChar = stemLower[rawIdLower.length];
        if (nextChar === '_' || nextChar === '-' || nextChar === ' ' || nextChar === '.') {
          return { file, matchReason: 'paper_id' };
        }
      }
    }
  }

  // 3. Normalized DOI match
  const rawDoi = String(paper.DOI ?? paper.doi ?? '').trim();
  const normDoi = normalizePdfToken(rawDoi);
  if (normDoi.length >= 8) {
    for (const [lowerName, file] of folderFilesByName.entries()) {
      const normStem = normalizePdfToken(lowerName);
      if (normStem === normDoi || normStem.includes(normDoi)) {
        return { file, matchReason: 'doi' };
      }
    }
  }

  return null;
}
