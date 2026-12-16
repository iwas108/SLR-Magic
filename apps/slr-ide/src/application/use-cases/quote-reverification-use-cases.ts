import { randomUUID } from 'node:crypto';
import type {
  NeedsHumanReason,
  QuoteCheckResult,
  Stage2Payload,
} from '@/domain/screening/types';
import { buildStage2QuoteChecks } from '@/domain/screening/stage2-deriver';
import type { AuditEventRepositoryPort } from '@/application/ports';
import type { FulltextRepositoryPort } from '@/application/ports/fulltext-ports';
import type {
  QuoteVerificationRecord,
  QuoteVerificationRepositoryPort,
} from '@/application/ports/quote-verification-ports';
import { ok, type Result } from '@/domain/shared/result';
import {
  CURRENT_EXTRACTOR_VERSION,
  CURRENT_VERIFIER_VERSION,
  type ReverifyFailureItem,
  type ReverifyMatchBreakdown,
  type ReverifyQuotesPreviewDto,
  type ReverifyQuotesResultDto,
} from './quote-reverification-types';
import {
  backfillV1VerificationsIfMissing,
  buildMonotonicCreatedAt,
  buildUpdatedDerivedJson,
  ensurePagesForReverify,
  hasStageResultChanged,
} from './quote-reverification-helpers';

export {
  CURRENT_EXTRACTOR_VERSION,
  CURRENT_VERIFIER_VERSION,
  type ReverifyFailureItem,
  type ReverifyMatchBreakdown,
  type ReverifyQuotesPreviewDto,
  type ReverifyQuotesResultDto,
};

export interface QuoteReverificationDeps {
  readonly fulltexts: FulltextRepositoryPort;
  readonly quoteVerifications: QuoteVerificationRepositoryPort;
  readonly extractPdfPages?: (
    absPath: string
  ) => Promise<{ pages: ReadonlyArray<{ pageNumber: number; textRaw: string }> }>;
  readonly auditEvents?: AuditEventRepositoryPort;
}

export async function previewRunQuoteReverification(
  deps: QuoteReverificationDeps,
  projectId: string,
  runId: string
): Promise<Result<ReverifyQuotesPreviewDto>> {
  const srRows = deps.quoteVerifications.listStage2ResultsForRun(projectId, runId);
  if (srRows.length === 0) {
    return ok({ totalStageResults: 0, totalPdfs: 0, alreadyReverifiedCount: 0 });
  }
  const recordIds = new Set(srRows.map((r) => r.recordId));
  const pdfCount = deps.fulltexts.listFiles(projectId).filter((f) => recordIds.has(f.recordId)).length;
  const v2FileIds = deps.fulltexts.listFileIdsWithV2Text(projectId);
  const alreadyReverifiedCount = deps.quoteVerifications.countAlreadyReverifiedStageResults(
    projectId,
    runId,
    CURRENT_VERIFIER_VERSION,
    CURRENT_EXTRACTOR_VERSION,
    v2FileIds
  );
  return ok({ totalStageResults: srRows.length, totalPdfs: pdfCount, alreadyReverifiedCount });
}

export async function reverifyRunQuotes(
  deps: QuoteReverificationDeps,
  projectId: string,
  runId: string,
  options?: {
    readonly mode?: 'DRY_RUN' | 'APPLY';
    readonly offset?: number;
    readonly limit?: number;
    readonly shouldCancel?: () => boolean;
    readonly onProgress?: (processed: number, total: number) => void;
  }
): Promise<Result<ReverifyQuotesResultDto>> {
  const mode = options?.mode ?? 'APPLY';
  const isDryRun = mode === 'DRY_RUN';
  const quoteRepo = deps.quoteVerifications;
  const allSrRows = quoteRepo.listStage2ResultsForRun(projectId, runId);
  const offset = typeof options?.offset === 'number' && options.offset > 0 ? options.offset : 0;
  const srRows =
    options?.limit !== undefined && options.limit > 0
      ? allSrRows.slice(offset, offset + options.limit)
      : allSrRows.slice(offset);

  if (srRows.length === 0) {
    return ok({
      mode, totalStageResults: allSrRows.length, processedCount: 0, totalPdfs: 0,
      unverifiedToVerified: 0, verifiedToUnverified: 0, unchanged: 0,
      recordsNeedingReviewBefore: 0, recordsNeedingReviewAfter: 0,
      unverifiedQuoteRowsBefore: 0, unverifiedQuoteRowsVerifiedUnderV4: 0,
      needsHumanTrueToFalseCount: 0, soleUnverifiedQuoteCount: 0, coOccurringUnverifiedQuoteCount: 0,
      matchBreakdown: { exact: 0, normalised: 0, fuzzy: 0, unverified: 0, checkInPdf: 0 },
      failures: [], verifierVersion: CURRENT_VERIFIER_VERSION, fallbackCount: 0,
    });
  }

  const existingVerifications = quoteRepo.findLatestForRun(projectId, runId);
  const supersededRecordIds = quoteRepo.findSupersededRecordIdsInRun?.(projectId, runId) ?? new Set<string>();
  const verificationsBySr = new Map<string, QuoteVerificationRecord[]>();
  for (const v of existingVerifications) {
    const list = verificationsBySr.get(v.stageResultId) ?? [];
    list.push(v);
    verificationsBySr.set(v.stageResultId, list);
  }

  let unverifiedToVerified = 0;
  let verifiedToUnverified = 0;
  let unchanged = 0;
  let recordsNeedingReviewBefore = 0;
  let recordsNeedingReviewAfter = 0;
  let unverifiedQuoteRowsBefore = 0;
  let unverifiedQuoteRowsVerifiedUnderV4 = 0;
  let needsHumanTrueToFalseCount = 0;
  let soleUnverifiedQuoteCount = 0;
  let coOccurringUnverifiedQuoteCount = 0;
  let fallbackCount = 0;
  let appendedCount = 0;
  let totalSavedVerifications = 0;
  let processedIdx = 0;
  const matchCounts = { exact: 0, normalised: 0, fuzzy: 0, unverified: 0, checkInPdf: 0 };
  const failures: ReverifyFailureItem[] = [];
  const processedFiles = new Set<string>();
  const dryRunMemoryV2Cache = new Map<string, ReadonlyArray<{ pageNumber: number; textRaw: string }>>();

  const stageResultsBefore = srRows.map((sr) => ({
    stageResultId: sr.id, recordId: sr.recordId,
    needsHuman: sr.needsHuman, needsHumanReasonsJson: sr.needsHumanReasonsJson,
  }));

  const bumpMatch = (mt: string) => {
    if (mt === 'EXACT') matchCounts.exact += 1; else if (mt === 'NORMALISED') matchCounts.normalised += 1;
    else if (mt === 'FUZZY') matchCounts.fuzzy += 1; else if (mt === 'CHECK_IN_PDF') matchCounts.checkInPdf += 1;
    else matchCounts.unverified += 1;
  };

  for (const sr of srRows) {
    if (options?.shouldCancel?.()) break;
    processedIdx += 1;
    if (processedIdx % 20 === 0) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    if (processedIdx % 10 === 0 || processedIdx === srRows.length) {
      options?.onProgress?.(processedIdx, srRows.length);
    }
    if (sr.needsHuman === 1) recordsNeedingReviewBefore += 1;
    if (sr.outcomeStatus === 'NOT_ASSESSED' || supersededRecordIds.has(sr.recordId)) {
      if (sr.needsHuman === 1) recordsNeedingReviewAfter += 1;
      continue;
    }
    let existingReasons: NeedsHumanReason[] = [];
    try { existingReasons = JSON.parse(sr.needsHumanReasonsJson) as NeedsHumanReason[]; } catch { existingReasons = []; }
    const hadUnverifiedQuoteReason = existingReasons.includes('UNVERIFIED_QUOTE');
    if (hadUnverifiedQuoteReason) unverifiedQuoteRowsBefore += 1;

    let payload: Stage2Payload | null = null;
    try { payload = JSON.parse(sr.payloadJson) as Stage2Payload; } catch { payload = null; }
    if (!payload?.criteria) {
      if (sr.needsHuman === 1) recordsNeedingReviewAfter += 1;
      continue;
    }

    const currentList = verificationsBySr.get(sr.id);
    const storedFile = deps.fulltexts.findLatestFileByRecord(projectId, sr.recordId);
    if (!storedFile) {
      if (currentList && currentList.length > 0) {
        unchanged += currentList.length;
        for (const v of currentList) bumpMatch(v.matchType);
      }
      if (sr.needsHuman === 1) recordsNeedingReviewAfter += 1;
      continue;
    }

    const pageData = await ensurePagesForReverify({
      projectId, storedFile, recordId: sr.recordId, isDryRun, fulltexts: deps.fulltexts,
      processedFiles, dryRunMemoryV2Cache, failures, extractPdfPages: deps.extractPdfPages,
    });

    const hasCurrentVerifier = Boolean(
      currentList && currentList.length > 0 && currentList.every((v) => v.verifierVersion >= CURRENT_VERIFIER_VERSION)
    );
    const usedV1Text = Boolean(currentList && currentList.some((v) => v.extractorVersion < CURRENT_EXTRACTOR_VERSION));

    if (hasCurrentVerifier && (!usedV1Text || !pageData.hasV2Text) && currentList) {
      unchanged += currentList.length;
      for (const v of currentList) bumpMatch(v.matchType);
      if (sr.needsHuman === 1) recordsNeedingReviewAfter += 1;
      continue;
    }

    if (pageData.isFallback) fallbackCount += 1;

    const fullText = pageData.pages.map((p) => `[Page ${p.pageNumber}]\n${p.text}`).join('\n\n');
    let oldQuoteChecks: QuoteCheckResult[] = [];
    try { oldQuoteChecks = JSON.parse(sr.quoteChecksJson) as QuoteCheckResult[]; } catch { oldQuoteChecks = []; }

    if (!isDryRun) {
      backfillV1VerificationsIfMissing(quoteRepo, projectId, sr, oldQuoteChecks);
    }

    const { quoteChecks: newQuoteChecks, perQuoteChecks, hasUnverifiedQuote } = buildStage2QuoteChecks({
      criteria: payload.criteria, fullText, pages: pageData.pages,
    });

    const updatedReasons: NeedsHumanReason[] = existingReasons.filter((r) => r !== 'UNVERIFIED_QUOTE');
    if (hasUnverifiedQuote) updatedReasons.push('UNVERIFIED_QUOTE');
    const needsHuman = updatedReasons.length > 0;
    const stageChanged = hasStageResultChanged(
      sr, needsHuman, existingReasons, updatedReasons, oldQuoteChecks, newQuoteChecks
    );

    const targetStageResultId = isDryRun || !stageChanged ? sr.id : randomUUID();
    const recordVerifications: Array<Omit<QuoteVerificationRecord, 'id' | 'createdAt'>> = [];
    for (const item of perQuoteChecks) {
      const oldCheck = oldQuoteChecks.find((oc) => oc.criterionCode === item.criterionCode && oc.quote === item.check.quote);
      const wasVerified = oldCheck?.quoteVerified ?? false;
      if (!wasVerified && item.check.quoteVerified) unverifiedToVerified += 1;
      else if (wasVerified && !item.check.quoteVerified) verifiedToUnverified += 1;
      else unchanged += 1;
      bumpMatch(item.check.matchType);

      if (!isDryRun) {
        recordVerifications.push({
          projectId, stageResultId: targetStageResultId, criterionCode: item.criterionCode, quoteIndex: item.quoteIndex,
          verifierVersion: CURRENT_VERIFIER_VERSION, extractorVersion: pageData.usedExtractorVersion,
          matchType: item.check.matchType, quoteVerified: item.check.quoteVerified,
          similarityScore: item.check.similarityScore, page: item.check.page,
          matchStart: item.check.matchStart ?? null, matchEnd: item.check.matchEnd ?? null,
        });
      }
    }

    if (needsHuman) recordsNeedingReviewAfter += 1;
    if (hadUnverifiedQuoteReason && !hasUnverifiedQuote) {
      unverifiedQuoteRowsVerifiedUnderV4 += 1;
      if (existingReasons.length === 1) soleUnverifiedQuoteCount += 1;
      else coOccurringUnverifiedQuoteCount += 1;
    }
    if (sr.needsHuman === 1 && !needsHuman) {
      needsHumanTrueToFalseCount += 1;
    }

    if (!isDryRun && stageChanged) {
      const derivedJson = buildUpdatedDerivedJson(sr.derivedJson, needsHuman, updatedReasons, newQuoteChecks);
      quoteRepo.appendStageResultForReverification(projectId, {
        newId: targetStageResultId,
        previousRow: sr,
        needsHuman,
        needsHumanReasons: updatedReasons,
        quoteChecks: newQuoteChecks,
        derivedJson,
        createdAt: buildMonotonicCreatedAt(sr.createdAt),
      });
      appendedCount += 1;
    }
    if (!isDryRun && recordVerifications.length > 0) {
      quoteRepo.saveVerifications(projectId, recordVerifications);
      totalSavedVerifications += recordVerifications.length;
    }
  }

  if (!isDryRun && !options?.shouldCancel?.() && deps.auditEvents && (totalSavedVerifications > 0 || appendedCount > 0)) {
    deps.auditEvents.insertProjectScoped(projectId, {
      id: randomUUID(), eventType: 'QUOTE_REVERIFICATION_RUN', entityType: 'run', entityId: runId,
      payloadJson: JSON.stringify({
        runId,
        verifierVersion: CURRENT_VERIFIER_VERSION,
        beforeAfterCounts: {
          totalStageResults: srRows.length, totalPdfs: processedFiles.size, unverifiedToVerified,
          verifiedToUnverified, unchanged, recordsNeedingReviewBefore, recordsNeedingReviewAfter,
          unverifiedQuoteRowsBefore, unverifiedQuoteRowsVerifiedUnderV4,
          needsHumanTrueToFalseCount, soleUnverifiedQuoteCount, coOccurringUnverifiedQuoteCount,
          appendedStageResults: appendedCount, fallbackCount,
        },
        stageResultsBefore,
      }),
      createdAt: new Date().toISOString(),
    });
  }

  return ok({
    mode, totalStageResults: allSrRows.length, processedCount: srRows.length, totalPdfs: processedFiles.size,
    unverifiedToVerified, verifiedToUnverified, unchanged,
    recordsNeedingReviewBefore, recordsNeedingReviewAfter,
    unverifiedQuoteRowsBefore, unverifiedQuoteRowsVerifiedUnderV4,
    needsHumanTrueToFalseCount, soleUnverifiedQuoteCount, coOccurringUnverifiedQuoteCount,
    matchBreakdown: matchCounts, failures, verifierVersion: CURRENT_VERIFIER_VERSION, fallbackCount,
  });
}
