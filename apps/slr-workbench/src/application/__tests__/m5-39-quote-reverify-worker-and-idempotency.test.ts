import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import {
  previewRunQuoteReverification,
  reverifyRunQuotes,
} from '@/application/use-cases/quote-reverification-use-cases';
import { hasStageResultChanged } from '@/application/use-cases/quote-reverification-helpers';
import { createContainer, type AppContainer } from '@/infra/container';
import { processNextGeminiRequest } from '@/worker/request-processor';
import { ScreeningRunTelemetryRepository } from '@/infra/repositories/screening-run-telemetry-repository';
import { queryRunFeedItems } from '@/infra/repositories/screening-run-feed-queries';
import { enqueueOrRunViaWorker } from '@/api/worker-request-bridge';

function makeCriteria(quote?: string) {
  const ok = { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false };
  return {
    EC1: ok, EC2: ok, EC3: ok, EC5: ok, EC6: ok, EC7: ok, EC8: ok, EC9: ok,
    EC4: { status: quote ? 'VIOLATED' : 'NOT_VIOLATED', reasoning: 'Test', quotes: quote ? [{ quote, location: 'p.1' }] : [], needs_human: false },
  };
}

describe('M5.39 Quote re-verification worker job, idempotency, and latest-row reads', () => {
  let tempDir: string;
  let prevPdfRoot: string | undefined;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m539-'));
    prevPdfRoot = process.env.SLR_PDF_ROOT;
    process.env.SLR_PDF_ROOT = tempDir;
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      textsDbPath: path.join(tempDir, 'texts.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container.close();
    if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
    else process.env.SLR_PDF_ROOT = prevPdfRoot;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function setupProjectAndProtocol() {
    const p = createProject(container, { name: 'M5.39 Test', description: 'Reverify' });
    if (!p.ok) throw new Error('project failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');
    return { projectId: p.value.id, protocolId: frozen.value.id };
  }

  it('matches DRY_RUN and APPLY counts, makes duplicate APPLY a no-op, and deduplicates telemetry/feed reads', async () => {
    const { projectId, protocolId } = setupProjectAndProtocol();
    const rWithQuote = createManualRecord(container, projectId, {
      title: 'With Quote', abstract: 'Abs', year: '2026', searchArm: 'S1',
    });
    const rNoQuote = createManualRecord(container, projectId, {
      title: 'No Quote', abstract: 'Abs', year: '2026', searchArm: 'S1',
    });
    if (!rWithQuote.ok || !rNoQuote.ok) throw new Error('records failed');
    const idQuote = rWithQuote.value.recordId!;
    const idNoQuote = rNoQuote.value.recordId!;

    const nowIso = '2026-11-23T10:00:00.000Z';
    const runId = 'run-m539-idem';
    container.screening.insertRunWithJobs(projectId, {
      id: runId, projectId, protocolVersionId: protocolId, stage: 'STAGE_2', runKind: 'PRODUCTION', provider: 'MOCK',
      modelId: 'mock', thinkingLevel: 'LOW', temperature: 1, serviceTier: 'flex', maxOutputTokens: 8192, stream: false,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, totalJobs: 2, completedJobs: 2, failedJobs: 0, status: 'COMPLETED',
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
    }, [
      { id: 'j-1', projectId, runId, recordId: idQuote, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso },
      { id: 'j-2', projectId, runId, recordId: idNoQuote, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso },
    ]);

    for (const [cid, jid, rid] of [['c-1', 'j-1', idQuote], ['c-2', 'j-2', idNoQuote]] as const) {
      container.screening.insertLlmCall(projectId, {
        id: cid, projectId, runId, jobId: jid, recordId: rid, attemptNumber: 1, provider: 'MOCK', modelId: 'mock',
        thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'flex',
        temperature: 1, maxOutputTokens: 8192, inputMethod: 'files', pdfSha256: 'sha', fileUri: null, requestHash: cid,
        rawResponseText: '{}', rawRequestJson: null, inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0,
        usageJson: null, costUsd: 0, durationMs: 10, sdkVersion: '2.30.0', createdAt: nowIso,
      });
    }

    const quote = 'Measured edge inference latency remained under 10 ms across trials.';
    container.sqlite.prepare(
      'INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('f-1', projectId, idQuote, `pdfs/${projectId}/f-1.pdf`, 'f-1.pdf', 'sha-1', 1000, 1, 'MANUAL', nowIso);
    container.fulltexts.insertFileTexts(projectId, [{
      id: 'f-1-p1-v2', projectId, fileId: 'f-1', pageNumber: 1, textRaw: quote,
      textNorm: quote.toLowerCase(), extractorVersion: 2, createdAt: nowIso,
    }]);

    container.screening.insertStageResult(projectId, {
      id: 'sr-1', projectId, runId, llmCallId: 'c-1', recordId: idQuote, stage: 'STAGE_2',
      payload: { criteria: makeCriteria(quote) },
      derived: { decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], needsHuman: true, needsHumanReasons: ['UNVERIFIED_QUOTE'], quoteChecks: [] },
      decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], qaTotal: null, qaBand: null, needsHuman: true,
      needsHumanReasons: ['UNVERIFIED_QUOTE'],
      quoteChecks: [{ criterionCode: 'EC-4', quote, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null }],
      createdAt: nowIso,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-2', projectId, runId, llmCallId: 'c-2', recordId: idNoQuote, stage: 'STAGE_2',
      payload: { criteria: makeCriteria() },
      derived: { decision: 'INCLUDE', primaryCode: null, allCodes: [], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
      decision: 'INCLUDE', primaryCode: null, allCodes: [], qaTotal: null, qaBand: null, needsHuman: false,
      needsHumanReasons: [], quoteChecks: [], createdAt: nowIso,
    });

    // Preview must work with sidecar texts.db
    const preview = await previewRunQuoteReverification(container, projectId, runId);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.value.totalStageResults).toBe(2);

    const dryRun = await reverifyRunQuotes(container, projectId, runId, { mode: 'DRY_RUN' });
    expect(dryRun.ok).toBe(true);
    if (!dryRun.ok) return;

    const firstApply = await reverifyRunQuotes(container, projectId, runId, { mode: 'APPLY' });
    expect(firstApply.ok).toBe(true);
    if (!firstApply.ok) return;

    expect(firstApply.value.unverifiedToVerified).toBe(dryRun.value.unverifiedToVerified);
    expect(firstApply.value.recordsNeedingReviewBefore).toBe(dryRun.value.recordsNeedingReviewBefore);
    expect(firstApply.value.recordsNeedingReviewAfter).toBe(dryRun.value.recordsNeedingReviewAfter);
    expect(firstApply.value.unverifiedQuoteRowsBefore).toBe(dryRun.value.unverifiedQuoteRowsBefore);
    expect(firstApply.value.unverifiedQuoteRowsVerifiedUnderV4).toBe(dryRun.value.unverifiedQuoteRowsVerifiedUnderV4);

    const srCountAfterFirst = (container.sqlite.prepare('SELECT COUNT(*) as c FROM stage_results WHERE run_id = ?').get(runId) as { c: number }).c;
    expect(srCountAfterFirst).toBe(3); // 1 appended for sr-1, 0 for sr-2 (no changes)

    const qvCountAfterFirst = (container.sqlite.prepare('SELECT COUNT(*) as c FROM quote_verifications').get() as { c: number }).c;
    const auditCountAfterFirst = container.auditEvents.listByProject(projectId).filter((e) => e.eventType === 'QUOTE_REVERIFICATION_RUN').length;
    expect(auditCountAfterFirst).toBe(1);

    // Telemetry & feed must read only the latest row per record
    const telemetryRepo = new ScreeningRunTelemetryRepository(container.sqlite);
    const telemetry = telemetryRepo.getRunOutcomeCounts(projectId, runId);
    expect(telemetry.totalResults).toBe(2);
    expect(telemetry.needsHumanCount).toBe(0);
    const feed = queryRunFeedItems(container.sqlite, projectId, runId, { limit: 50 });
    expect(feed.length).toBe(2);

    // Second APPLY (duplicate / double-click): must be a complete no-op
    const secondApply = await reverifyRunQuotes(container, projectId, runId, { mode: 'APPLY' });
    expect(secondApply.ok).toBe(true);

    const srCountAfterSecond = (container.sqlite.prepare('SELECT COUNT(*) as c FROM stage_results WHERE run_id = ?').get(runId) as { c: number }).c;
    const qvCountAfterSecond = (container.sqlite.prepare('SELECT COUNT(*) as c FROM quote_verifications').get() as { c: number }).c;
    const auditCountAfterSecond = container.auditEvents.listByProject(projectId).filter((e) => e.eventType === 'QUOTE_REVERIFICATION_RUN').length;

    expect(srCountAfterSecond).toBe(srCountAfterFirst);
    expect(qvCountAfterSecond).toBe(qvCountAfterFirst);
    expect(auditCountAfterSecond).toBe(auditCountAfterFirst);
  });

  it('processes a 1,600-record run in the worker with matching DRY_RUN/APPLY counts and supports cancellation', async () => {
    const { projectId, protocolId } = setupProjectAndProtocol();
    const nowIso = '2026-11-23T10:00:00.000Z';
    const runId = 'run-1600';
    const total = 1600;
    const quote = 'Verified edge latency quote in full text.';

    const tx = container.sqlite.transaction(() => {
      container.sqlite.prepare(
        `INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, status, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, created_at, started_at, finished_at)
         VALUES (?, ?, ?, 'STAGE_2', 'PRODUCTION', 'COMPLETED', 'MOCK', 'mock', 'LOW', 1, 0, 10, ?, ?, 0, 'p', 's', ?, ?, ?)`
      ).run(runId, projectId, protocolId, total, total, nowIso, nowIso, nowIso);

      const insRec = container.sqlite.prepare(
        `INSERT INTO records (id, project_id, title, title_norm, abstract, year, created_at, updated_at) VALUES (?, ?, ?, ?, '', 2026, ?, ?)`
      );
      const insJob = container.sqlite.prepare(
        `INSERT INTO jobs (id, project_id, run_id, record_id, status, attempts, created_at, updated_at) VALUES (?, ?, ?, ?, 'SUCCEEDED', 1, ?, ?)`
      );
      const insCall = container.sqlite.prepare(
        `INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, status, request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cost_usd, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, 1, 'MOCK', 'mock', 'LOW', 'completed', ?, '{}', 0, 0, 0, 0, 10, ?)`
      );
      const insFile = container.sqlite.prepare(
        `INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 100, 1, 'MANUAL', ?)`
      );
      const insSr = container.sqlite.prepare(
        `INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, needs_human, needs_human_reasons_json, quote_checks_json, outcome_status, created_at)
         VALUES (?, ?, ?, ?, ?, 'STAGE_2', ?, ?, 'EXCLUDE', 'EC-4', '["EC-4"]', 1, '["UNVERIFIED_QUOTE"]', ?, 'ASSESSED', ?)`
      );

      const payloadJson = JSON.stringify({ criteria: makeCriteria(quote) });
      const derivedJson = JSON.stringify({ decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], needsHuman: true, needsHumanReasons: ['UNVERIFIED_QUOTE'], quoteChecks: [] });
      const quoteChecksJson = JSON.stringify([{ criterionCode: 'EC-4', quote, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null }]);

      for (let i = 0; i < total; i += 1) {
        const rid = `rec-${String(i).padStart(4, '0')}`;
        const jid = `job-${i}`;
        const cid = `call-${i}`;
        const fid = `file-${i}`;
        insRec.run(rid, projectId, `Title ${i}`, `title${i}`, nowIso, nowIso);
        insJob.run(jid, projectId, runId, rid, nowIso, nowIso);
        insCall.run(cid, projectId, runId, jid, rid, cid, nowIso);
        insFile.run(fid, projectId, rid, `pdfs/${projectId}/${fid}.pdf`, `${fid}.pdf`, `sha-${i}`, nowIso);
        insSr.run(`sr-${i}`, projectId, runId, cid, rid, payloadJson, derivedJson, quoteChecksJson, nowIso);
      }
    });
    tx();

    const textsTx = container.textsDb.transaction(() => {
      const insText = container.textsDb.prepare(
        `INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, created_at) VALUES (?, ?, ?, 1, 2, ?, ?)`
      );
      for (let i = 0; i < total; i += 1) {
        const fid = `file-${i}`;
        insText.run(`${fid}-p1-v2`, projectId, fid, quote, nowIso);
      }
    });
    textsTx();

    // 1) Enqueue DRY_RUN via bridge with async: true (returns 202 and runs via worker)
    const dryRes = await enqueueOrRunViaWorker(container, {
      projectId,
      kind: 'SCREENING_REVERIFY_QUOTES',
      payload: { runId, mode: 'DRY_RUN' },
      isAsync: true,
    });
    expect(dryRes.status).toBe(202);
    const dryBody = (await dryRes.json()) as { accepted: boolean; requestId: string };
    expect(dryBody.accepted).toBe(true);
    const dryReq = container.geminiRequests.getRequest(dryBody.requestId);
    expect(dryReq?.status).toBe('DONE');
    const dryParsed = JSON.parse(dryReq!.resultJson!) as { result: { totalStageResults: number; unverifiedToVerified: number; recordsNeedingReviewBefore: number; recordsNeedingReviewAfter: number } };
    expect(dryParsed.result.totalStageResults).toBe(total);
    expect(dryParsed.result.unverifiedToVerified).toBe(total);
    expect(dryParsed.result.recordsNeedingReviewBefore).toBe(total);
    expect(dryParsed.result.recordsNeedingReviewAfter).toBe(0);

    // 2) Enqueue APPLY via worker request queue directly and process with processNextGeminiRequest
    container.geminiRequests.enqueueRequest({
      id: 'req-apply-1600',
      projectId,
      kind: 'SCREENING_REVERIFY_QUOTES',
      payloadJson: JSON.stringify({ runId, mode: 'APPLY' }),
      createdAt: container.clock.nowIso(),
    });
    const processedApply = await processNextGeminiRequest(container, 'worker-test');
    expect(processedApply?.status).toBe('DONE');
    const applyParsed = JSON.parse(processedApply!.resultJson!) as { result: { totalStageResults: number; unverifiedToVerified: number; recordsNeedingReviewBefore: number; recordsNeedingReviewAfter: number } };
    expect({ ...applyParsed.result, mode: 'DRY_RUN' }).toEqual(dryParsed.result);

    // 3) Cancelled worker job stops cleanly
    container.geminiRequests.enqueueRequest({
      id: 'req-cancel-test',
      projectId,
      kind: 'SCREENING_REVERIFY_QUOTES',
      payloadJson: JSON.stringify({ runId, mode: 'DRY_RUN' }),
      createdAt: container.clock.nowIso(),
    });
    container.geminiRequests.cancelRequest('req-cancel-test', container.clock.nowIso());
    const claimed = await processNextGeminiRequest(container, 'worker-test');
    expect(claimed).toBeNull();

    // 4) Direct shouldCancel mid-run stops early and skips audit event
    let checks = 0;
    const cancelMidRes = await reverifyRunQuotes(container, projectId, runId, {
      mode: 'DRY_RUN',
      shouldCancel: () => { checks += 1; return checks > 5; },
    });
    expect(cancelMidRes.ok && cancelMidRes.value.unchanged).toBe(5);
  }, 120_000);

  it('hasStageResultChanged detects needsHuman, reason length/content, and quoteChecks diffs', () => {
    const baseSr = {
      id: 'sr', projectId: 'p', runId: 'r', llmCallId: 'c', recordId: 'rec', stage: 'STAGE_2',
      payloadJson: '{}', derivedJson: '{}', decision: 'EXCLUDE', primaryCode: 'EC-4',
      allCodesJson: '[]', qaTotal: null, qaBand: null, needsHuman: 1,
      needsHumanReasonsJson: '["UNVERIFIED_QUOTE"]', quoteChecksJson: '[]', outcomeStatus: 'ASSESSED', errorCode: null, createdAt: '2026-11-23T00:00:00Z',
    };
    const q1 = [{ criterionCode: 'EC-4' as const, quote: 'q', quoteVerified: false, matchType: 'UNVERIFIED' as const, similarityScore: 0, page: null }];
    const q2 = [{ criterionCode: 'EC-4' as const, quote: 'q', quoteVerified: true, matchType: 'EXACT' as const, similarityScore: 1, page: 1 }];
    expect(hasStageResultChanged(baseSr, false, ['UNVERIFIED_QUOTE'], ['UNVERIFIED_QUOTE'], q1, q1)).toBe(true);
    expect(hasStageResultChanged(baseSr, true, ['UNVERIFIED_QUOTE'], ['UNVERIFIED_QUOTE', 'GARBLED_FULLTEXT'], q1, q1)).toBe(true);
    expect(hasStageResultChanged(baseSr, true, ['UNVERIFIED_QUOTE'], ['MISSING_EVIDENCE'], q1, q1)).toBe(true);
    expect(hasStageResultChanged(baseSr, true, ['UNVERIFIED_QUOTE'], ['UNVERIFIED_QUOTE'], q1, q2)).toBe(true);
    expect(hasStageResultChanged(baseSr, true, ['UNVERIFIED_QUOTE'], ['UNVERIFIED_QUOTE'], q1, q1)).toBe(false);
  });
});
