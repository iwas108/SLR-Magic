import { err, ok, type Result } from '../shared/result';
import type { FileCheckDecisionAction } from './pdf-checks';
import { selectActiveFileForRecord } from './active-file-selection';

export { selectActiveFileForRecord };

export type FileMatchMethod =
  | 'MANUAL'
  | 'RECORD_ID_FILENAME'
  | 'FILENAME_DOI'
  | 'METADATA_DOI'
  | 'PAGE1_DOI'
  | 'FIRST_TWO_PAGES_DOI'
  | 'TITLE_SIMILARITY'
  | 'UNPAYWALL_OA'
  | 'PDFISH_RECORD_ID'
  | 'V1_IMPORT';
export type RetrievalStatus = 'SOUGHT' | 'RETRIEVED' | 'NOT_RETRIEVED';
export type RetrievalSource = 'MANUAL' | 'FOLDER_MATCH' | 'UNPAYWALL' | 'PDFISH' | 'V1_IMPORT';
export type NotRetrievedReason = 'NO_ACCESS' | 'BROKEN_DOI' | 'RETRACTED' | 'UNLOCATABLE' | 'OTHER';

export const VALID_NOT_RETRIEVED_REASONS: readonly NotRetrievedReason[] = [
  'NO_ACCESS', 'BROKEN_DOI', 'RETRACTED', 'UNLOCATABLE', 'OTHER',
];

export interface StoredFile {
  readonly id: string;
  readonly projectId: string;
  readonly recordId: string;
  readonly relativePath: string;
  readonly fileName: string;
  readonly fileSha256: string;
  readonly sizeBytes: number;
  readonly pageCount: number | null;
  readonly matchedBy: FileMatchMethod;
  readonly createdAt: string;
  readonly deletedAt?: string | null;
}

export interface FilePageText {
  readonly id: string;
  readonly projectId: string;
  readonly fileId: string;
  readonly pageNumber: number;
  readonly textRaw: string;
  readonly textNorm: string;
  readonly extractorVersion?: number;
  readonly createdAt: string;
}

export interface RetrievalEvent {
  readonly id: string;
  readonly projectId: string;
  readonly recordId: string;
  readonly status: RetrievalStatus;
  readonly source: RetrievalSource;
  readonly notRetrievedReason: NotRetrievedReason | null;
  readonly fileId: string | null;
  readonly detailJson: string;
  readonly createdAt: string;
}

export type FullTextHygieneFlag = 'SHORT_FULLTEXT' | 'GARBLED_TEXT';

export interface FullTextHygieneReport {
  readonly totalChars: number;
  readonly pageCount: number;
  readonly garbledRatio: number;
  readonly isShortText: boolean;
  readonly isGarbled: boolean;
  readonly needsHumanReview: boolean;
  readonly flags: readonly FullTextHygieneFlag[];
}

export interface EffectiveRetrievalState {
  readonly recordId: string;
  readonly status: RetrievalStatus;
  readonly notRetrievedReason: NotRetrievedReason | null;
  readonly latestEvent: RetrievalEvent | null;
  readonly activeFile: StoredFile | null;
  readonly hygiene: FullTextHygieneReport | null;
}

export interface PrismaFullTextCounts {
  readonly reportsSought: number;
  readonly reportsNotRetrieved: number;
  readonly reportsPendingRetrieval: number;
  readonly notRetrievedByReason: Readonly<Record<NotRetrievedReason, number>>;
  readonly reportsAssessed: number;
}

export {
  cleanFileNameToTitle,
  extractNormalizedDoisFromCandidateText as extractNormalizedDoisFromText,
  matchCandidatePdfToRecord,
  type CandidateConfidence,
  type CandidateMatchedItem,
  type CandidateMatchResult,
  type CandidatePdfInput,
  type CandidateRecordInput,
} from './candidate-matcher';

export function assessFullTextHygiene(
  pages: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>
): FullTextHygieneReport {
  const joined = pages.map((p) => p.textRaw.trim()).filter((s) => s.length > 0).join('\n');
  const totalChars = joined.length;
  const wordCount = joined.split(/\s+/).filter((w) => w.length > 0).length;
  // Short if < 1,000 words in total per researcher review specification
  const isShortText = wordCount < 1000;

  let garbledCount = 0;
  for (let i = 0; i < joined.length; i += 1) {
    const code = joined.charCodeAt(i);
    if (
      code === 0xfffd ||
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f)
    ) {
      garbledCount += 1;
    }
  }

  const garbledRatio = totalChars > 0 ? Math.round((garbledCount / totalChars) * 10000) / 10000 : 0;
  // Garbled if > 5% non-printable or replacement characters
  const isGarbled = garbledRatio > 0.05;
  const flags: FullTextHygieneFlag[] = [];
  if (isShortText) flags.push('SHORT_FULLTEXT');
  if (isGarbled) flags.push('GARBLED_TEXT');

  return {
    totalChars,
    pageCount: pages.length,
    garbledRatio,
    isShortText,
    isGarbled,
    needsHumanReview: flags.length > 0,
    flags,
  };
}

export function assembleFullTextForPrompt(
  pages: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>
): string {
  const sorted = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  return sorted.map((p) => `[Page ${p.pageNumber}]\n${p.textRaw.trim()}`).join('\n\n');
}

export function computeEffectiveRetrievalState(params: {
  readonly recordId: string;
  readonly events: readonly RetrievalEvent[];
  readonly files: readonly StoredFile[];
  readonly pages: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>;
  readonly latestFileDecision?: { readonly action: FileCheckDecisionAction } | null;
}): EffectiveRetrievalState {
  const recEvents = params.events.filter((e) => e.recordId === params.recordId);
  const recFiles = params.files.filter((f) => f.recordId === params.recordId);
  if (recEvents.length === 0 && recFiles.length === 0 && !params.latestFileDecision) {
    return {
      recordId: params.recordId, status: 'SOUGHT', notRetrievedReason: null,
      latestEvent: null, activeFile: null, hygiene: null,
    };
  }
  const latestEvent = recEvents.length > 0 ? recEvents[recEvents.length - 1]! : null;
  const activeFile = selectActiveFileForRecord({
    recordId: params.recordId,
    files: recFiles,
    getFileDecision: () => params.latestFileDecision,
  });
  const notRetrievedEvents = recEvents.filter((e) => e.status === 'NOT_RETRIEVED');
  const latestNotRetrieved =
    notRetrievedEvents.length > 0 ? notRetrievedEvents[notRetrievedEvents.length - 1]! : null;
  const retrievedEvents = recEvents.filter((e) => e.status === 'RETRIEVED');
  const latestRetrieved =
    retrievedEvents.length > 0 ? retrievedEvents[retrievedEvents.length - 1]! : null;
  const manualSoughtEvents = recEvents.filter((e) => e.status === 'SOUGHT' && e.source === 'MANUAL');
  const latestManualSought =
    manualSoughtEvents.length > 0 ? manualSoughtEvents[manualSoughtEvents.length - 1]! : null;

  const isMarkedNotRetrieved =
    latestNotRetrieved !== null &&
    (latestManualSought === null || latestNotRetrieved.createdAt > latestManualSought.createdAt) &&
    (latestRetrieved === null || latestNotRetrieved.createdAt >= latestRetrieved.createdAt);

  if (isMarkedNotRetrieved) {
    return {
      recordId: params.recordId,
      status: 'NOT_RETRIEVED',
      notRetrievedReason: latestNotRetrieved.notRetrievedReason ?? 'OTHER',
      latestEvent,
      activeFile: null,
      hygiene: null,
    };
  }

  if (activeFile) {
    return {
      recordId: params.recordId,
      status: 'RETRIEVED',
      notRetrievedReason: null,
      latestEvent,
      activeFile,
      hygiene: params.pages.length > 0 ? assessFullTextHygiene(params.pages) : null,
    };
  }

  const isRejected =
    params.latestFileDecision?.action === 'REJECT' || params.latestFileDecision?.action === 'REPLACE';
  return {
    recordId: params.recordId,
    status: 'SOUGHT',
    notRetrievedReason: null,
    latestEvent,
    activeFile: isRejected && recFiles.length > 0 ? recFiles[recFiles.length - 1]! : null,
    hygiene: null,
  };
}

export function computePrismaFullTextCounts(
  states: readonly EffectiveRetrievalState[]
): PrismaFullTextCounts {
  const byReason: Record<NotRetrievedReason, number> = {
    NO_ACCESS: 0, BROKEN_DOI: 0, RETRACTED: 0, UNLOCATABLE: 0, OTHER: 0,
  };
  let reportsAssessed = 0;
  let reportsNotRetrieved = 0;
  let reportsPendingRetrieval = 0;
  for (const st of states) {
    if (st.status === 'RETRIEVED') reportsAssessed += 1;
    else if (st.status === 'NOT_RETRIEVED') {
      reportsNotRetrieved += 1;
      byReason[st.notRetrievedReason ?? 'OTHER'] += 1;
    } else reportsPendingRetrieval += 1;
  }
  return {
    reportsSought: states.length,
    reportsNotRetrieved,
    reportsPendingRetrieval,
    notRetrievedByReason: byReason,
    reportsAssessed,
  };
}

export function validateNotRetrievedReason(rawReason: string): Result<NotRetrievedReason> {
  const norm = rawReason.trim().toUpperCase() as NotRetrievedReason;
  if (!VALID_NOT_RETRIEVED_REASONS.includes(norm)) {
    return err(
      'VALIDATION_ERROR',
      "Not-retrieved reason must be 'NO_ACCESS', 'BROKEN_DOI', 'RETRACTED', 'UNLOCATABLE', or 'OTHER'."
    );
  }
  return ok(norm);
}
