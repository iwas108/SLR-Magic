import type { CanonicalRecord } from '@/domain/identification/types';
import { computeEffectiveRetrievalState } from '@/domain/fulltext/fulltext-rules';
import { generateUlid } from '@/domain/shared/ulid';
import type { FulltextUseCaseDeps } from './fulltext-dto';

export type UnpaywallLookupOutcomeKind =
  | 'SUCCESS'
  | 'OA_LANDING_ONLY'
  | 'OA_PREPRINT_ONLY'
  | 'OA_PDF_NOT_DOWNLOADABLE'
  | 'PAYWALLED'
  | 'NOT_FOUND'
  | 'ERROR';

export function writeAttemptEvent(
  deps: FulltextUseCaseDeps,
  projectId: string,
  recordId: string,
  outcome: UnpaywallLookupOutcomeKind,
  reason: string,
  extra?: object
): void {
  const oaStatus = outcome === 'SUCCESS' ? 'OA_PDF' : outcome;
  deps.fulltexts.insertRetrievalEvent(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    projectId,
    recordId,
    status: 'SOUGHT',
    source: 'UNPAYWALL',
    notRetrievedReason: null,
    fileId: null,
    detailJson: JSON.stringify({ outcome, oaStatus, reason, ...extra }),
    createdAt: deps.clock.nowIso(),
  });
}

export function extractHost(urlStr: string | null | undefined): string | null {
  if (!urlStr) return null;
  try { return new URL(urlStr).hostname.toLowerCase(); } catch { return null; }
}

export function isHostNetworkOrHttpError(errorMsg: string, httpStatus?: number): boolean {
  if (httpStatus && (httpStatus >= 500 || httpStatus === 429 || httpStatus === 422)) return true;
  const lower = errorMsg.toLowerCase();
  return (
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed') ||
    lower.includes('network error') ||
    lower.includes('timed out') ||
    lower.includes('server error') ||
    /\b(500|502|503|504|429|422)\b/.test(lower)
  );
}

export function selectEligibleUnpaywallRecords(
  deps: FulltextUseCaseDeps,
  projectId: string,
  sought: readonly CanonicalRecord[]
): { readonly eligible: readonly CanonicalRecord[]; readonly alreadyRetrievedCount: number } {
  const files = deps.fulltexts.listFiles(projectId);
  const events = deps.fulltexts.listRetrievalEvents(projectId);
  const decisions = deps.fulltexts.listFileCheckDecisions(projectId);
  const decisionByFileId = new Map(decisions.map((d) => [d.fileId, d]));

  const filesByRecordId = new Map<string, typeof files>();
  for (const f of files) (filesByRecordId.get(f.recordId) ?? (filesByRecordId.set(f.recordId, []).get(f.recordId)!)).push(f);
  const eventsByRecordId = new Map<string, typeof events>();
  for (const e of events) (eventsByRecordId.get(e.recordId) ?? (eventsByRecordId.set(e.recordId, []).get(e.recordId)!)).push(e);

  let alreadyRetrievedCount = 0;
  const eligible: CanonicalRecord[] = [];

  for (const rec of sought) {
    const recFiles = filesByRecordId.get(rec.id) ?? [];
    const recEvents = eventsByRecordId.get(rec.id) ?? [];
    const latestFile = recFiles.length > 0 ? recFiles[recFiles.length - 1]! : null;
    const fileDecision = latestFile ? (decisionByFileId.get(latestFile.id) ?? null) : null;
    const state = computeEffectiveRetrievalState({
      recordId: rec.id,
      events: recEvents,
      files: recFiles,
      pages: [],
      latestFileDecision: fileDecision,
    });

    if (state.status === 'RETRIEVED') {
      alreadyRetrievedCount += 1;
    } else if (state.status !== 'NOT_RETRIEVED' && rec.doiNorm) {
      eligible.push(rec);
    }
  }

  return { eligible, alreadyRetrievedCount };
}
