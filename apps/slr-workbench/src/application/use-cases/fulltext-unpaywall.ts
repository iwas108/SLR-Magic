import path from 'node:path';
import type { CanonicalRecord } from '@/domain/identification/types';
import { err, ok, type Result } from '@/domain/shared/result';
import type {
  BatchUnpaywallErrorDetail,
  BatchUnpaywallLookupInput,
  BatchUnpaywallSummaryDto,
  FulltextUseCaseDeps,
} from './fulltext-dto';
import { storeFullTextFile } from './fulltext-ingest';
import {
  extractHost,
  isHostNetworkOrHttpError,
  selectEligibleUnpaywallRecords,
  writeAttemptEvent,
  type UnpaywallLookupOutcomeKind,
} from './fulltext-unpaywall-helpers';
import {
  getUnpaywallConfig,
  listStage1IncludedCanonicalRecords,
} from './fulltext-use-cases';

export type { UnpaywallLookupOutcomeKind };

export interface UnpaywallRecordLookupResult {
  readonly retrieved: boolean;
  readonly oaUrl: string | null;
  readonly reason: string;
  readonly outcome: UnpaywallLookupOutcomeKind;
  readonly errorDetail?: BatchUnpaywallErrorDetail;
}

export async function lookupUnpaywallForRecord(
  deps: FulltextUseCaseDeps,
  projectId: string,
  input: { readonly recordId: string; readonly contactEmail?: string; readonly haltedHosts?: ReadonlySet<string> }
): Promise<Result<UnpaywallRecordLookupResult>> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const record = deps.identification.findRecordById(projectId, input.recordId);
  if (!record) return err('NOT_FOUND', `Record not found (id: ${input.recordId}).`);
  if (!record.doiNorm) return err('VALIDATION_ERROR', `Record ${record.id} has no DOI for Unpaywall lookup.`);

  const config = getUnpaywallConfig(deps);
  if (!config.enabled) return err('CONFLICT', 'Unpaywall open-access lookup is currently disabled.');
  const contactEmail = (input.contactEmail ?? config.contactEmail).trim();
  if (!contactEmail || !contactEmail.includes('@')) {
    return err('VALIDATION_ERROR', 'A contact e-mail is required for Unpaywall lookups. Configure Unpaywall in Settings.');
  }

  if (input.haltedHosts?.has('api.unpaywall.org')) {
    const reason = 'Host api.unpaywall.org halted after 3 consecutive errors.';
    const detail: BatchUnpaywallErrorDetail = { recordId: record.id, doi: record.doiNorm, host: 'api.unpaywall.org', message: reason };
    writeAttemptEvent(deps, projectId, record.id, 'ERROR', reason, detail);
    return ok({ retrieved: false, oaUrl: null, reason, outcome: 'ERROR', errorDetail: detail });
  }

  try {
    const outcome = await deps.unpaywallClient.lookupOpenAccessByDoi({ doi: record.doiNorm, contactEmail });
    if (outcome.status === 'ERROR') {
      const detail: BatchUnpaywallErrorDetail = {
        recordId: record.id, doi: record.doiNorm, host: 'api.unpaywall.org', httpStatus: outcome.httpStatus, message: outcome.reason,
      };
      writeAttemptEvent(deps, projectId, record.id, 'ERROR', outcome.reason, detail);
      return ok({ retrieved: false, oaUrl: null, reason: outcome.reason, outcome: 'ERROR', errorDetail: detail });
    }

    if (outcome.oaStatus === 'OA_PREPRINT_ONLY') {
      writeAttemptEvent(deps, projectId, record.id, 'OA_PREPRINT_ONLY', outcome.reason, { preprintUrl: outcome.preprintUrl });
      return ok({ retrieved: false, oaUrl: outcome.preprintUrl ?? null, reason: outcome.reason, outcome: 'OA_PREPRINT_ONLY' });
    }
    if (outcome.oaStatus === 'OA_LANDING_ONLY') {
      writeAttemptEvent(deps, projectId, record.id, 'OA_LANDING_ONLY', outcome.reason, { landingUrl: outcome.landingUrl });
      return ok({ retrieved: false, oaUrl: outcome.landingUrl ?? null, reason: outcome.reason, outcome: 'OA_LANDING_ONLY' });
    }
    if (!outcome.isOpenAccess || outcome.oaStatus === 'CLOSED' || outcome.status === 'NOT_FOUND' || outcome.status === 'PAYWALLED') {
      const outcomeKind = outcome.status === 'NOT_FOUND' ? 'NOT_FOUND' : 'PAYWALLED';
      writeAttemptEvent(deps, projectId, record.id, outcomeKind, outcome.reason);
      return ok({ retrieved: false, oaUrl: null, reason: outcome.reason, outcome: outcomeKind });
    }

    const candidates = outcome.candidates && outcome.candidates.length > 0
      ? outcome.candidates
      : outcome.oaUrl ? [{ urlForPdf: outcome.oaUrl, version: 'publishedVersion', hostType: 'publisher' }] : [];

    if (!deps.unpaywallClient.downloadOpenAccessPdf || candidates.length === 0) {
      writeAttemptEvent(deps, projectId, record.id, 'ERROR', 'PDF downloader unavailable');
      return ok({ retrieved: false, oaUrl: outcome.oaUrl, reason: 'PDF downloader unavailable.', outcome: 'ERROR' });
    }

    let lastErrorDetail: BatchUnpaywallErrorDetail | undefined;
    for (const cand of candidates) {
      const pdfHost = extractHost(cand.urlForPdf) ?? 'unknown';
      if (input.haltedHosts?.has(pdfHost)) continue;

      let pdfBytes: Buffer | null = null;
      try {
        pdfBytes = await deps.unpaywallClient.downloadOpenAccessPdf(cand.urlForPdf);
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'PDF download failed';
        lastErrorDetail = { recordId: record.id, doi: record.doiNorm, host: pdfHost, message: msg };
        continue;
      }

      if (pdfBytes && (pdfBytes.length < 5 || pdfBytes.subarray(0, 5).toString('latin1') !== '%PDF-')) {
        continue;
      }

      if (pdfBytes) {
        const safeDoi = record.doiNorm.replace(/[<>:"/\\|?*]+/g, '_');
        const fileName = `${safeDoi}_oa.pdf`;
        const storeRes = await storeFullTextFile(deps, {
          projectId, recordId: record.id, fileName,
          relativePath: path.posix.join('pdfs', projectId, fileName),
          matchedBy: 'UNPAYWALL_OA', source: 'UNPAYWALL', rawContent: pdfBytes,
          detailJson: JSON.stringify({
            outcome: 'SUCCESS', oaStatus: 'OA_PDF', oaUrl: cand.urlForPdf, reason: outcome.reason,
            version: cand.version, host_type: cand.hostType, license: cand.license,
          }),
        });

        if (!storeRes.ok) {
          writeAttemptEvent(deps, projectId, record.id, 'ERROR', storeRes.error);
          return ok({ retrieved: false, oaUrl: cand.urlForPdf, reason: storeRes.error, outcome: 'ERROR' });
        }
        return ok({ retrieved: true, oaUrl: cand.urlForPdf, reason: outcome.reason, outcome: 'SUCCESS' });
      }
    }

    const topUrl = candidates[0]?.urlForPdf ?? outcome.oaUrl ?? null;
    if (lastErrorDetail) {
      writeAttemptEvent(deps, projectId, record.id, 'ERROR', lastErrorDetail.message, lastErrorDetail);
      return ok({ retrieved: false, oaUrl: topUrl, reason: lastErrorDetail.message, outcome: 'ERROR', errorDetail: lastErrorDetail });
    }
    const unavailReason = 'OA PDF not downloadable';
    writeAttemptEvent(deps, projectId, record.id, 'OA_PDF_NOT_DOWNLOADABLE', unavailReason, { oaUrl: topUrl });
    return ok({ retrieved: false, oaUrl: topUrl, reason: unavailReason, outcome: 'OA_PDF_NOT_DOWNLOADABLE' });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unpaywall lookup failed.';
    writeAttemptEvent(deps, projectId, record.id, 'ERROR', msg);
    return err('VALIDATION_ERROR', msg);
  }
}

export async function batchLookupUnpaywall(
  deps: FulltextUseCaseDeps,
  projectId: string,
  input?: BatchUnpaywallLookupInput,
  options?: {
    readonly signal?: AbortSignal;
    readonly shouldCancel?: () => boolean;
    readonly onProgress?: (done: number, total: number, partialSummary?: BatchUnpaywallSummaryDto) => void;
  }
): Promise<Result<BatchUnpaywallSummaryDto>> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (${projectId}).`);

  const config = getUnpaywallConfig(deps);
  if (!config.enabled) {
    return err('CONFLICT', 'Unpaywall open-access lookup is currently disabled. Enable it in Settings.');
  }
  const contactEmail = (input?.contactEmail ?? config.contactEmail).trim();
  if (!contactEmail || !contactEmail.includes('@')) {
    return err('VALIDATION_ERROR', 'A contact e-mail is required for Unpaywall lookups. Configure Unpaywall in Settings.');
  }

  const sought = listStage1IncludedCanonicalRecords(deps, projectId);
  const { eligible, alreadyRetrievedCount } = selectEligibleUnpaywallRecords(deps, projectId, sought);
  const totalSoughtWithDoi = eligible.length;

  let alreadyCached = 0;
  const excludedSet = new Set(input?.excludeRecordIds ?? []);
  const toProcess: CanonicalRecord[] = [];

  for (const rec of eligible) {
    if (excludedSet.has(rec.id)) continue;
    if (rec.doiNorm && deps.unpaywallClient.isDoiCachedAsClosed?.(rec.doiNorm)) {
      alreadyCached += 1;
      continue;
    }
    toProcess.push(rec);
  }

  const limit = input?.limit ?? toProcess.length;
  const targets = toProcess.slice(0, limit);
  let success = 0, paywalled = 0, notFound = 0, errorCount = 0;
  let foundAndAttached = 0, oaLandingOnly = 0, oaPreprintOnly = 0, oaPdfNotDownloadable = 0;
  let closed = alreadyCached, errors = 0;
  const delayMs = input?.delayMs ?? 2000;
  const processedRecordIds: string[] = [];
  const hostConsecutiveErrors = new Map<string, number>();
  const haltedHosts = new Set<string>();
  const errorDetails: BatchUnpaywallErrorDetail[] = [];

  const recordSuccess = (host: string) => { hostConsecutiveErrors.set(host, 0); };
  const recordHostFailure = (host: string) => {
    const next = (hostConsecutiveErrors.get(host) ?? 0) + 1; // invariant-ok: error frequency counter
    hostConsecutiveErrors.set(host, next);
    if (next >= 3) haltedHosts.add(host);
  };

  const shouldCancel = options?.shouldCancel;
  const signal = options?.signal;
  const onProgress = options?.onProgress;

  for (let i = 0; i < targets.length; i += 1) {
    if (signal?.aborted || shouldCancel?.() || haltedHosts.has('api.unpaywall.org')) break;
    const rec = targets[i]!;
    processedRecordIds.push(rec.id);
    const res = await lookupUnpaywallForRecord(deps, projectId, {
      recordId: rec.id, contactEmail, haltedHosts,
    });

    if (res.ok) {
      if (res.value.outcome === 'SUCCESS') {
        recordSuccess('api.unpaywall.org');
        const pdfHost = extractHost(res.value.oaUrl);
        if (pdfHost) recordSuccess(pdfHost);
        success += 1; foundAndAttached += 1;
      } else if (res.value.outcome === 'OA_LANDING_ONLY') {
        recordSuccess('api.unpaywall.org');
        oaLandingOnly += 1;
      } else if (res.value.outcome === 'OA_PREPRINT_ONLY') {
        recordSuccess('api.unpaywall.org');
        oaPreprintOnly += 1;
      } else if (res.value.outcome === 'OA_PDF_NOT_DOWNLOADABLE') {
        oaPdfNotDownloadable += 1;
        if (res.value.errorDetail) {
          errorDetails.push(res.value.errorDetail);
          if (isHostNetworkOrHttpError(res.value.errorDetail.message, res.value.errorDetail.httpStatus)) {
            recordHostFailure(res.value.errorDetail.host);
          }
        }
      } else if (res.value.outcome === 'PAYWALLED' || res.value.outcome === 'NOT_FOUND') {
        recordSuccess('api.unpaywall.org');
        if (res.value.outcome === 'PAYWALLED') paywalled += 1; else notFound += 1;
        closed += 1;
      } else {
        errorCount += 1; errors += 1;
        if (res.value.errorDetail) {
          errorDetails.push(res.value.errorDetail);
          if (isHostNetworkOrHttpError(res.value.errorDetail.message, res.value.errorDetail.httpStatus)) {
            recordHostFailure(res.value.errorDetail.host);
          }
        }
      }
    } else {
      errorCount += 1; errors += 1;
      const detail: BatchUnpaywallErrorDetail = {
        recordId: rec.id, doi: rec.doiNorm ?? '', host: 'api.unpaywall.org', message: res.error,
      };
      errorDetails.push(detail);
      if (isHostNetworkOrHttpError(res.error)) recordHostFailure('api.unpaywall.org');
    }

    if (onProgress) {
      onProgress(i + 1, targets.length, {
        totalSoughtWithDoi,
        alreadyRetrieved: alreadyRetrievedCount,
        alreadyCached,
        processed: success + paywalled + notFound + errorCount + oaPreprintOnly + oaPdfNotDownloadable,
        success,
        paywalled,
        notFound,
        error: errorCount,
        foundAndAttached,
        oaLandingOnly,
        oaPreprintOnly,
        oaPdfNotDownloadable,
        closed,
        errors,
        processedRecordIds,
        errorDetails: errorDetails.length > 0 ? errorDetails : undefined,
      });
    }
    if (i < targets.length - 1 && !haltedHosts.has('api.unpaywall.org') && !signal?.aborted && !shouldCancel?.()) {
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  const haltedList = Array.from(haltedHosts);
  const message = haltedList.length > 0
    ? `Stopped requesting from host${haltedList.length > 1 ? 's' : ''} (${haltedList.join(', ')}) after 3 consecutive errors.`
    : undefined;

  return ok({
    totalSoughtWithDoi, alreadyRetrieved: alreadyRetrievedCount, alreadyCached,
    processed: success + paywalled + notFound + errorCount + oaPreprintOnly + oaPdfNotDownloadable,
    success, paywalled, notFound, error: errorCount,
    foundAndAttached, oaLandingOnly, oaPreprintOnly, oaPdfNotDownloadable,
    closed, errors, processedRecordIds,
    haltedHosts: haltedList.length > 0 ? haltedList : undefined,
    errorDetails: errorDetails.length > 0 ? errorDetails : undefined,
    message,
  });
}
