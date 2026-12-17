export interface ScannedFileItem {
  readonly fileName: string;
  readonly recordId?: string;
  readonly recordTitle?: string;
  readonly matchedBy?: string;
  readonly pageCount?: number;
  readonly reason?: string;
  readonly existingFileName?: string;
  readonly score?: number;
}

export interface RawFolderMatchInput {
  readonly matches?: ReadonlyArray<{
    readonly fileName: string;
    readonly recordId: string;
    readonly recordTitle: string;
    readonly matchedBy: string;
    readonly pageCount: number;
  }>;
  readonly proposals?: ReadonlyArray<{
    readonly fileName: string;
    readonly recordId: string;
    readonly recordTitle: string;
    readonly matchedBy: string;
    readonly score?: number;
    readonly confidence?: string;
    readonly isDuplicate?: boolean;
    readonly isAmbiguous?: boolean;
    readonly pageCount?: number;
  }>;
  readonly secondFiles?: ReadonlyArray<{
    readonly fileName: string;
    readonly recordId: string;
    readonly recordTitle: string;
    readonly existingFileName?: string;
  }>;
  readonly unmatchedFiles?: ReadonlyArray<string>;
  readonly failedChecks?: ReadonlyArray<{
    readonly fileName: string;
    readonly recordId?: string;
    readonly reason: string;
  }>;
}

export interface FolderGroupedResults {
  readonly recordIdMatches: ReadonlyArray<ScannedFileItem>;
  readonly doiMatches: ReadonlyArray<ScannedFileItem>;
  readonly titleMatches: ReadonlyArray<ScannedFileItem>;
  readonly secondFiles: ReadonlyArray<ScannedFileItem>;
  readonly unmatched: ReadonlyArray<ScannedFileItem>;
  readonly failedChecks: ReadonlyArray<ScannedFileItem>;
}

export const GROUP_LABELS = {
  recordIdMatches: 'Matched by record ID',
  doiMatches: 'Matched by DOI',
  titleMatches: 'Matched by title (needs a look)',
  secondFiles: 'Second file for a record that already has a PDF',
  unmatched: 'Unknown record ID / unmatched',
  failedChecks: 'Failed checks',
} as const;

const DOI_MATCH_METHODS = new Set([
  'FILENAME_DOI',
  'METADATA_DOI',
  'PAGE1_DOI',
  'FIRST_TWO_PAGES_DOI',
]);

export function groupScannedFolderResults(input: RawFolderMatchInput): FolderGroupedResults {
  const recordIdMatches: ScannedFileItem[] = [];
  const doiMatches: ScannedFileItem[] = [];
  const titleMatches: ScannedFileItem[] = [];
  const secondFiles: ScannedFileItem[] = [];
  const unmatched: ScannedFileItem[] = [];
  const failedChecks: ScannedFileItem[] = [];

  const seenFileNames = new Set<string>();

  // 1. Failed checks
  for (const fc of input.failedChecks ?? []) {
    failedChecks.push({
      fileName: fc.fileName,
      recordId: fc.recordId,
      reason: fc.reason,
    });
    seenFileNames.add(fc.fileName);
  }

  // 2. Second files
  for (const sf of input.secondFiles ?? []) {
    secondFiles.push({
      fileName: sf.fileName,
      recordId: sf.recordId,
      recordTitle: sf.recordTitle,
      existingFileName: sf.existingFileName,
    });
    seenFileNames.add(sf.fileName);
  }

  // 3. Record-ID matches from matches
  for (const m of input.matches ?? []) {
    if (seenFileNames.has(m.fileName)) continue;
    if (m.matchedBy === 'RECORD_ID_FILENAME') {
      recordIdMatches.push({
        fileName: m.fileName,
        recordId: m.recordId,
        recordTitle: m.recordTitle,
        matchedBy: m.matchedBy,
        pageCount: m.pageCount,
      });
      seenFileNames.add(m.fileName);
    }
  }

  // 4. Proposals (DOI, Title, Ambiguous/Duplicate, or Record ID)
  for (const p of input.proposals ?? []) {
    if (seenFileNames.has(p.fileName)) continue;

    if (p.isDuplicate) {
      secondFiles.push({
        fileName: p.fileName,
        recordId: p.recordId,
        recordTitle: p.recordTitle,
      });
      seenFileNames.add(p.fileName);
      continue;
    }

    if (p.isAmbiguous || p.confidence === 'LOW_CONFIDENCE') {
      unmatched.push({
        fileName: p.fileName,
        recordId: p.recordId,
        recordTitle: p.recordTitle,
        matchedBy: p.matchedBy,
        reason: p.isAmbiguous ? 'Ambiguous match' : 'Low confidence match',
      });
      seenFileNames.add(p.fileName);
      continue;
    }

    if (p.matchedBy === 'RECORD_ID_FILENAME') {
      recordIdMatches.push({
        fileName: p.fileName,
        recordId: p.recordId,
        recordTitle: p.recordTitle,
        matchedBy: p.matchedBy,
        pageCount: p.pageCount,
      });
      seenFileNames.add(p.fileName);
      continue;
    }

    if (p.matchedBy === 'TITLE_SIMILARITY') {
      titleMatches.push({
        fileName: p.fileName,
        recordId: p.recordId,
        recordTitle: p.recordTitle,
        matchedBy: p.matchedBy,
        score: p.score,
        pageCount: p.pageCount,
      });
      seenFileNames.add(p.fileName);
      continue;
    }

    if (DOI_MATCH_METHODS.has(p.matchedBy)) {
      doiMatches.push({
        fileName: p.fileName,
        recordId: p.recordId,
        recordTitle: p.recordTitle,
        matchedBy: p.matchedBy,
        score: p.score,
        pageCount: p.pageCount,
      });
      seenFileNames.add(p.fileName);
      continue;
    }

    // Default unknown match method
    unmatched.push({
      fileName: p.fileName,
      recordId: p.recordId,
      recordTitle: p.recordTitle,
      matchedBy: p.matchedBy,
    });
    seenFileNames.add(p.fileName);
  }

  // 5. Unmatched files
  for (const uf of input.unmatchedFiles ?? []) {
    if (seenFileNames.has(uf)) continue;
    unmatched.push({
      fileName: uf,
      reason: 'Unknown record ID or no match in project',
    });
    seenFileNames.add(uf);
  }

  return {
    recordIdMatches,
    doiMatches,
    titleMatches,
    secondFiles,
    unmatched,
    failedChecks,
  };
}

export function formatUnpaywallStatusChip(enabled: boolean, email?: string | null): string {
  if (!enabled) {
    return 'Unpaywall: off';
  }
  const trimmed = email?.trim() ?? '';
  if (!trimmed) {
    return 'Unpaywall: on · not configured';
  }
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 1) {
    return `Unpaywall: on · ${trimmed}`;
  }
  const localPart = trimmed.slice(0, atIdx);
  const domainPart = trimmed.slice(atIdx + 1);
  const maskedLocal = `${localPart[0]}…`;
  return `Unpaywall: on · ${maskedLocal}@${domainPart}`;
}
