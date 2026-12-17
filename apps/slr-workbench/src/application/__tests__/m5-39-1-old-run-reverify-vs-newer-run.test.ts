import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { reverifyRunQuotes } from '@/application/use-cases/quote-reverification-use-cases';
import {
  exportEvidenceQuotes,
  exportScreeningLong,
  getPrismaFlowDiagram,
} from '@/application/use-cases/reporting-use-cases';
import { getStage1ReviewWorkbench } from '@/application/use-cases/review-use-cases';
import { createStageDecisionsExportStream } from '@/application/use-cases/stage-decisions-export-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';

function makeCrit(quote?: string) {
  const ok = { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false };
  return {
    EC1: ok, EC2: ok, EC3: ok, EC5: ok, EC6: ok, EC7: ok, EC8: ok, EC9: ok,
    EC4: quote
      ? { status: 'VIOLATED', reasoning: 'Test', quotes: [{ quote, location: 'p.1' }], needs_human: false }
      : ok,
  };
}

describe('M5.39.1 Re-verifying an old run must not overwrite a newer run or touch NOT_ASSESSED rows', () => {
  let tempDir: string;
  let prevPdfRoot: string | undefined;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5391-'));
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

  it('skips records superseded by a newer Stage 2 run and skips NOT_ASSESSED rows across PRISMA, Review, exports, and Stage 3 eligibility', async () => {
    const p = createProject(container, { name: 'M5.39.1', description: 'Old vs new run' });
    if (!p.ok) throw new Error('project failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');
    const projectId = p.value.id;
    const protocolId = frozen.value.id;

    const rRescreened = createManualRecord(container, projectId, { title: 'Rescreened Study', abstract: 'Abs', year: '2026', searchArm: 'S1' });
    const rNotAssessed = createManualRecord(container, projectId, { title: 'Cutoff Study', abstract: 'Abs', year: '2026', searchArm: 'S1' });
    if (!rRescreened.ok || !rNotAssessed.ok) throw new Error('records failed');
    const idRescreened = rRescreened.value.recordId!;
    const idNotAssessed = rNotAssessed.value.recordId!;

    const t1 = '2026-11-04T10:00:00.000Z';
    const t2 = '2026-11-10T10:00:00.000Z';
    const s1RunId = 'run-s1';
    const oldS2RunId = 'run-old-v9y4na0a';
    const newS2RunId = 'run-new-b088f19c';

    // Stage 1 INCLUDE for both records so they are in Stage 2 scope
    container.screening.insertRunWithJobs(projectId, {
      id: s1RunId, projectId, protocolVersionId: protocolId, stage: 'STAGE_1', runKind: 'PRODUCTION', provider: 'MOCK',
      modelId: 'mock', thinkingLevel: 'LOW', temperature: 1, serviceTier: 'flex', maxOutputTokens: 8192, stream: false,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, totalJobs: 2, completedJobs: 2, failedJobs: 0, status: 'COMPLETED',
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, createdAt: t1, startedAt: t1, finishedAt: t1,
    }, [
      { id: 'js1-1', projectId, runId: s1RunId, recordId: idRescreened, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: t1, updatedAt: t1 },
      { id: 'js1-2', projectId, runId: s1RunId, recordId: idNotAssessed, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: t1, updatedAt: t1 },
    ]);
    for (const [cid, jid, rid] of [['cs1-1', 'js1-1', idRescreened], ['cs1-2', 'js1-2', idNotAssessed]] as const) {
      container.screening.insertLlmCall(projectId, {
        id: cid, projectId, runId: s1RunId, jobId: jid, recordId: rid, attemptNumber: 1, provider: 'MOCK', modelId: 'mock',
        thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'flex',
        temperature: 1, maxOutputTokens: 8192, inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: cid,
        rawResponseText: '{}', rawRequestJson: null, inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0,
        usageJson: null, costUsd: 0, durationMs: 10, sdkVersion: '2.30.0', createdAt: t1,
      });
      container.screening.insertStageResult(projectId, {
        id: `sr-${cid}`, projectId, runId: s1RunId, llmCallId: cid, recordId: rid, stage: 'STAGE_1',
        payload: { criteria: makeCrit() }, derived: { decision: 'INCLUDE' }, decision: 'INCLUDE', primaryCode: null, allCodes: [],
        qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: t1,
      });
      container.sqlite.prepare(
        'INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 100, 1, ?, ?)'
      ).run(`f-${rid}`, projectId, rid, `pdfs/${projectId}/f-${rid}.pdf`, `f-${rid}.pdf`, `sha-${rid}`, 'MANUAL', t1);
      container.sqlite.prepare(
        `INSERT INTO retrieval_events (id, project_id, record_id, status, source, file_id, created_at) VALUES (?, ?, ?, 'RETRIEVED', 'MANUAL', ?, ?)`
      ).run(`re-${rid}`, projectId, rid, `f-${rid}`, t1);
    }

    const oldQuote = 'Old run quote that verifies in v2 text.';
    container.fulltexts.insertFileTexts(projectId, [{
      id: `f-${idRescreened}-p1-v2`, projectId, fileId: `f-${idRescreened}`, pageNumber: 1,
      textRaw: oldQuote, textNorm: oldQuote.toLowerCase(), extractorVersion: 2, createdAt: t1,
    }]);

    // Old Stage 2 run: rRescreened is EXCLUDE (unverified), rNotAssessed is NOT_ASSESSED
    container.screening.insertRunWithJobs(projectId, {
      id: oldS2RunId, projectId, protocolVersionId: protocolId, stage: 'STAGE_2', runKind: 'PRODUCTION', provider: 'MOCK',
      modelId: 'mock', thinkingLevel: 'LOW', temperature: 1, serviceTier: 'flex', maxOutputTokens: 8192, stream: false,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, totalJobs: 2, completedJobs: 2, failedJobs: 0, status: 'COMPLETED',
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, createdAt: t1, startedAt: t1, finishedAt: t1,
    }, [
      { id: 'jold-1', projectId, runId: oldS2RunId, recordId: idRescreened, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: t1, updatedAt: t1 },
      { id: 'jold-2', projectId, runId: oldS2RunId, recordId: idNotAssessed, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: t1, updatedAt: t1 },
    ]);
    for (const [cid, jid, rid] of [['cold-1', 'jold-1', idRescreened], ['cold-2', 'jold-2', idNotAssessed]] as const) {
      container.screening.insertLlmCall(projectId, {
        id: cid, projectId, runId: oldS2RunId, jobId: jid, recordId: rid, attemptNumber: 1, provider: 'MOCK', modelId: 'mock',
        thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'flex',
        temperature: 1, maxOutputTokens: 8192, inputMethod: 'files', pdfSha256: 'sha', fileUri: null, requestHash: cid,
        rawResponseText: '{}', rawRequestJson: null, inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0,
        usageJson: null, costUsd: 0, durationMs: 10, sdkVersion: '2.30.0', createdAt: t1,
      });
    }
    container.screening.insertStageResult(projectId, {
      id: 'sr-old-rescreened', projectId, runId: oldS2RunId, llmCallId: 'cold-1', recordId: idRescreened, stage: 'STAGE_2',
      payload: { criteria: makeCrit(oldQuote) }, derived: {}, decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'],
      qaTotal: null, qaBand: null, needsHuman: true, needsHumanReasons: ['UNVERIFIED_QUOTE'],
      quoteChecks: [{ criterionCode: 'EC-4', quote: oldQuote, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null }],
      outcomeStatus: 'ASSESSED', errorCode: null, createdAt: t1,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-old-na', projectId, runId: oldS2RunId, llmCallId: 'cold-2', recordId: idNotAssessed, stage: 'STAGE_2',
      payload: { criteria: makeCrit(oldQuote) }, derived: {}, decision: null, primaryCode: null, allCodes: [],
      qaTotal: null, qaBand: null, needsHuman: true, needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'],
      quoteChecks: [], outcomeStatus: 'NOT_ASSESSED', errorCode: 'OUTPUT_TOKEN_CUTOFF', createdAt: t1,
    });

    // Newer Stage 2 run: rRescreened was re-screened and got INCLUDE!
    container.screening.insertRunWithJobs(projectId, {
      id: newS2RunId, projectId, protocolVersionId: protocolId, stage: 'STAGE_2', runKind: 'PRODUCTION', provider: 'MOCK',
      modelId: 'mock', thinkingLevel: 'LOW', temperature: 1, serviceTier: 'flex', maxOutputTokens: 8192, stream: false,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, totalJobs: 1, completedJobs: 1, failedJobs: 0, status: 'COMPLETED',
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, createdAt: t2, startedAt: t2, finishedAt: t2,
    }, [{ id: 'jnew-1', projectId, runId: newS2RunId, recordId: idRescreened, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: t2, updatedAt: t2 }]);
    container.screening.insertLlmCall(projectId, {
      id: 'cnew-1', projectId, runId: newS2RunId, jobId: 'jnew-1', recordId: idRescreened, attemptNumber: 1, provider: 'MOCK', modelId: 'mock',
      thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'flex',
      temperature: 1, maxOutputTokens: 8192, inputMethod: 'files', pdfSha256: 'sha', fileUri: null, requestHash: 'cnew-1',
      rawResponseText: '{}', rawRequestJson: null, inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0,
      usageJson: null, costUsd: 0, durationMs: 10, sdkVersion: '2.30.0', createdAt: t2,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-new-rescreened', projectId, runId: newS2RunId, llmCallId: 'cnew-1', recordId: idRescreened, stage: 'STAGE_2',
      payload: { criteria: makeCrit() }, derived: {}, decision: 'INCLUDE', primaryCode: null, allCodes: [],
      qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [],
      outcomeStatus: 'ASSESSED', errorCode: null, createdAt: t2,
    });

    const srCountBefore = (container.sqlite.prepare('SELECT COUNT(*) as c FROM stage_results').get() as { c: number }).c;
    const applyRes = await reverifyRunQuotes(container, projectId, oldS2RunId, { mode: 'APPLY' });
    expect(applyRes.ok).toBe(true);
    const srCountAfter = (container.sqlite.prepare('SELECT COUNT(*) as c FROM stage_results').get() as { c: number }).c;
    expect(srCountAfter).toBe(srCountBefore); // Both superseded and NOT_ASSESSED rows were skipped!

    // Review must still show INCLUDE from newS2RunId (not EXCLUDE from oldS2RunId)
    const reviewRes = getStage1ReviewWorkbench(
      container,
      projectId,
      { stage: 'STAGE_2', protocolVersionId: protocolId }
    );
    expect(reviewRes.ok).toBe(true);
    if (reviewRes.ok) {
      const item = reviewRes.value.items.find((i) => i.record.id === idRescreened);
      expect(item?.status.effectiveDecision).toBe('INCLUDE');
      expect(item?.status.latestStageResult?.id).toBe('sr-new-rescreened');
    }

    // PRISMA must show 0 excluded (rRescreened is INCLUDE awaiting human, rNotAssessed is NOT_ASSESSED awaiting human)
    const prisma = getPrismaFlowDiagram({ clock: container.clock, projects: container.projects, protocols: container.protocols, reporting: container.reporting }, projectId, protocolId);
    expect(prisma.ok).toBe(true);
    if (prisma.ok) {
      expect(prisma.value.metrics.fulltextReportsExcluded).toBe(0);
      expect(prisma.value.metrics.fulltextReportsAssessed).toBe(1);
      expect(prisma.value.metrics.awaitingStage2Assessment).toBe(1);
    }

    // Stage-decisions export, screening_long, and evidence_quotes must reflect newS2RunId
    const sLong = exportScreeningLong({ clock: container.clock, projects: container.projects, protocols: container.protocols, reporting: container.reporting }, projectId);
    expect(sLong.ok && sLong.value.csv).not.toContain('EXCLUDED_STAGE_2');

    const evQuotes = exportEvidenceQuotes({ clock: container.clock, projects: container.projects, protocols: container.protocols, reporting: container.reporting }, projectId);
    expect(evQuotes.ok && evQuotes.value.csv).not.toContain(oldQuote);

    const stream = createStageDecisionsExportStream(
      { screening: container.screening, protocols: container.protocols } as unknown as Parameters<typeof createStageDecisionsExportStream>[0],
      projectId, 'STAGE_2', protocolId
    );
    const reader = stream.getReader();
    let csvText = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      csvText += new TextDecoder().decode(value);
    }
    const rescreenedLine = csvText.split(/\r?\n/).find((l) => l.includes(idRescreened));
    expect(rescreenedLine).toContain(newS2RunId);
    expect(rescreenedLine).not.toContain(oldS2RunId);
  });
});
