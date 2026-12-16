import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { exportCodingLongCsv, exportCodingWideCsv } from '@/application/use-cases/coding-amendment-use-cases';
import { attachManualFullText } from '@/application/use-cases/fulltext-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import {
  exportEvidenceQuotes,
  exportMethodsLog,
  exportRmnSynthesis,
  exportScreeningLong,
  getPrismaFlowDiagram,
} from '@/application/use-cases/reporting-use-cases';
import { rederiveStage1Run } from '@/application/use-cases/run-rederive-use-cases';
import { retryFailedJobsForRun } from '@/application/use-cases/run-retry-failed-use-cases';
import { createStageDecisionsExportStream, formatStageDecisionRow } from '@/application/use-cases/stage-decisions-export-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';

async function readStreamToString(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

function insertHuman(container: AppContainer, projectId: string, recordId: string, stage: 'STAGE_1' | 'STAGE_2', decision: 'INCLUDE' | 'EXCLUDE' = 'INCLUDE') {
  container.screening.insertHumanDecision(projectId, {
    id: `hd-${stage}-${recordId}-${container.clock.nowMs()}`,
    projectId, recordId, stage, mode: 'STANDARD', sampleId: null, decision,
    primaryCode: decision === 'EXCLUDE' ? 'EC-4' : 'NONE',
    allCodes: decision === 'EXCLUDE' ? ['EC-4'] : [],
    qaScoresJson: null, qaTotal: null, qaBand: null, rationale: `Human ${stage}`, protocolVersionId: null, createdAt: container.clock.nowIso(),
  });
}

describe('M5.32 PRISMA Option (a)+(b), exports, retry, and re-derive', () => {
  let tempDir: string;
  let prevPdfRoot: string | undefined;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m532-exp-'));
    prevPdfRoot = process.env.SLR_PDF_ROOT;
    process.env.SLR_PDF_ROOT = tempDir;
    container = await createContainer({ dbPath: path.join(tempDir, 'test.db'), backupDir: path.join(tempDir, 'backups') });
  });

  afterEach(() => {
    container.close();
    if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
    else process.env.SLR_PDF_ROOT = prevPdfRoot;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  async function setupFrozenProject(name: string) {
    const p = createProject(container, { name, description: 'M5.32' });
    if (!p.ok) throw new Error('project failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');
    return { projectId: p.value.id, protocol: frozen.value };
  }

  it('computes PRISMA Option (a)+(b) and exports NOT_ASSESSED consistently while excluding INVALID coding rows', async () => {
    const { projectId, protocol } = await setupFrozenProject('PRISMA & Exports');
    const recIds = ['Rec Included', 'Rec Resolved Excl', 'Rec NeedsHuman Excl', 'Rec S2 NotAssessed', 'Rec Legacy Invalid S4'].map((title) => {
      const res = createManualRecord(container, projectId, { title, abstract: 'Abstract', year: '2026', searchArm: 'S1' });
      if (!res.ok || !res.value.recordId) throw new Error('rec failed');
      return res.value.recordId;
    });
    const [rInc, rExclOk, rExclNh, rS2Na, rInvS4] = recIds as [string, string, string, string, string];

    const pdf = await createSimpleTestPdf('Paper', 'Body quote text here.');
    for (const rid of recIds) {
      insertHuman(container, projectId, rid, 'STAGE_1', 'INCLUDE');
      await attachManualFullText(container, projectId, { recordId: rid, fileName: `${rid}.pdf`, rawContent: pdf });
    }

    const nowIso = '2026-11-15T10:00:00.000Z';
    const runS2 = 'run-s2-exp';
    const runS3 = 'run-s3-exp';
    const s2JobMap = [
      ['job-c-inc', rInc], ['job-c-ex1', rExclOk], ['job-c-ex2', rExclNh], ['job-c-na2', rS2Na], ['job-c-inv', rInvS4],
    ] as const;
    for (const [id, stage, jobs] of [
      [runS2, 'STAGE_2', s2JobMap.map(([jid, rid]) => ({ id: jid, projectId, runId: runS2, recordId: rid, status: 'SUCCEEDED' as const, attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso }))],
      [runS3, 'STAGE_3', [{ id: 'job-c-s3', projectId, runId: runS3, recordId: rInc, status: 'SUCCEEDED' as const, attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso }]],
    ] as const) {
      container.screening.insertRunWithJobs(projectId, {
        id, projectId, protocolVersionId: protocol.id, stage, runKind: 'PRODUCTION', provider: 'MOCK',
        modelId: 'mock', thinkingLevel: 'LOW', temperature: 1, serviceTier: 'flex', maxOutputTokens: 8192, stream: false,
        concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, totalJobs: jobs.length, completedJobs: jobs.length, failedJobs: 0, status: 'COMPLETED',
        promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
      }, [...jobs]);
    }

    const mkCall = (id: string, runId: string, recordId: string, errorCode: string | null = null) =>
      container.screening.insertLlmCall(projectId, {
        id, projectId, runId, jobId: `job-${id}`, recordId, attemptNumber: 1, provider: 'MOCK', modelId: 'mock',
        thinkingLevel: 'LOW', status: errorCode ? 'error' : 'completed', errorCode, errorMessage: errorCode,
        interactionId: null, serviceTier: 'flex', temperature: 1, maxOutputTokens: 8192, inputMethod: 'inline',
        pdfSha256: 'sha', fileUri: null, requestHash: id, rawResponseText: '{}', rawRequestJson: null,
        inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0, usageJson: null, costUsd: 0, durationMs: 10, sdkVersion: '2.30.0', createdAt: nowIso,
      });

    mkCall('c-inc', runS2, rInc);
    mkCall('c-ex1', runS2, rExclOk);
    mkCall('c-ex2', runS2, rExclNh);
    mkCall('c-na2', runS2, rS2Na, 'PDF_LIMIT_EXCEEDED');
    mkCall('c-inv', runS2, rInvS4);
    mkCall('c-s3', runS3, rInc, 'OUTPUT_TOKEN_CUTOFF');

    insertHuman(container, projectId, rInc, 'STAGE_2', 'INCLUDE');
    insertHuman(container, projectId, rInvS4, 'STAGE_2', 'INCLUDE');

    container.screening.insertStageResult(projectId, {
      id: 'sr-ex-ok', projectId, runId: runS2, llmCallId: 'c-ex1', recordId: rExclOk, stage: 'STAGE_2',
      payload: { criteria: {} }, derived: { decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
      decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [],
      quoteChecks: [{ criterionCode: 'EC-4', quote: 'Verified quote', quoteVerified: true, matchType: 'EXACT', similarityScore: 1, page: 1 }], createdAt: nowIso,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-ex-nh', projectId, runId: runS2, llmCallId: 'c-ex2', recordId: rExclNh, stage: 'STAGE_2',
      payload: { criteria: {} }, derived: { decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], needsHuman: true, needsHumanReasons: ['UNVERIFIED_QUOTE'], quoteChecks: [] },
      decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], qaTotal: null, qaBand: null, needsHuman: true, needsHumanReasons: ['UNVERIFIED_QUOTE'], quoteChecks: [], createdAt: nowIso,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-s2-na', projectId, runId: runS2, llmCallId: 'c-na2', recordId: rS2Na, stage: 'STAGE_2',
      payload: { absent: true, outcome: 'NOT_ASSESSED', reason: 'PDF_LIMIT_EXCEEDED', errorCode: 'PDF_LIMIT_EXCEEDED' },
      derived: { decision: null, primaryCode: null, allCodes: [], needsHuman: true, needsHumanReasons: ['PDF_LIMIT_EXCEEDED'], quoteChecks: [] },
      decision: null, primaryCode: null, allCodes: [], qaTotal: null, qaBand: null, needsHuman: true, needsHumanReasons: ['PDF_LIMIT_EXCEEDED'],
      quoteChecks: [{ criterionCode: 'EC-4', quote: 'Stale hidden quote', quoteVerified: true, matchType: 'EXACT', similarityScore: 1, page: 1 }],
      outcomeStatus: 'NOT_ASSESSED', errorCode: 'PDF_LIMIT_EXCEEDED', createdAt: nowIso,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-s3-na', projectId, runId: runS3, llmCallId: 'c-s3', recordId: rInc, stage: 'STAGE_3',
      payload: { absent: true, outcome: 'NOT_ASSESSED', reason: 'OUTPUT_TOKEN_CUTOFF', errorCode: 'OUTPUT_TOKEN_CUTOFF' },
      derived: { qaTotal: null, qaBand: null, numericScores: {} as never, thresholdsUsed: { highMin: 6, moderateMin: 4 }, needsHuman: true, needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'], quoteChecks: [] },
      decision: null, primaryCode: null, allCodes: [], qaTotal: null, qaBand: null, needsHuman: true, needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'],
      quoteChecks: [], outcomeStatus: 'NOT_ASSESSED', errorCode: 'OUTPUT_TOKEN_CUTOFF', createdAt: nowIso,
    });

    container.coding.insertCodingRecord(projectId, {
      id: 'cr-invalid-legacy', projectId, recordId: rInvS4, protocolVersionId: protocol.id, coderType: 'AI', coderId: 'mock',
      codebookVersion: protocol.codebook.version ?? '1.0.0', codebookSha256: protocol.codebook.content_sha256 ?? 'sha',
      promptTemplateId: 'stage4_system', promptHash: 'ph', llmAuditLogId: null,
      payload: { evidence: [{ id: 'E1', quote: 'Invalid S4 quote', location: 'p.1' }], fields: {} },
      validation: { status: 'INVALID', flags: [{ rule: 'OUTPUT_TOKEN_CUTOFF', message: 'Cutoff', severity: 'ERROR' }], unverifiedQuotes: [] },
      derived: {
        status_LATENCY: 'N', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
        status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N', lowest_twin_tier: 'NR', agri_label: 'NR', hil_flag: false,
      },
      status: 'INVALID', supersededBy: null, createdAt: nowIso,
    });

    const prisma = getPrismaFlowDiagram(container, projectId, protocol.id);
    expect(prisma.ok).toBe(true);
    if (prisma.ok) {
      expect(prisma.value.metrics.fulltextReportsAssessed).toBe(3);
      expect(prisma.value.metrics.fulltextReportsExcluded).toBe(1);
      expect(prisma.value.metrics.awaitingStage2Assessment).toBe(2);
      expect(prisma.value.metrics.qaBandCounts.unassessed).toBe(2);
    }

    const s2Csv = await readStreamToString(createStageDecisionsExportStream(container, projectId, 'STAGE_2', protocol.id));
    expect(s2Csv).toContain('NOT_ASSESSED,PDF_LIMIT_EXCEEDED');
    const s3Batch = container.screening.queryStageDecisionsExportBatch(projectId, 'STAGE_3', protocol.id, { limit: 10 });
    expect(s3Batch).toHaveLength(1);
    expect(formatStageDecisionRow(s3Batch[0]!, 'STAGE_3')).toContain('NOT_ASSESSED');

    const sLong = exportScreeningLong(container, projectId);
    expect(sLong.ok).toBe(true);
    if (sLong.ok) {
      expect(sLong.value.csv).toContain('Outcome_Status,Technical_Error_Code');
      expect(sLong.value.csv).toContain('AWAITING_STAGE_2');
      expect(sLong.value.csv).toContain('PDF_LIMIT_EXCEEDED');
    }
    const rmn = exportRmnSynthesis(container, projectId);
    if (rmn.ok) expect(rmn.value.csv).not.toContain(rInvS4);
    expect(exportCodingWideCsv(container, projectId)).not.toContain(rInvS4);
    expect(exportCodingLongCsv(container, projectId)).not.toContain(rInvS4);

    const quotes = exportEvidenceQuotes(container, projectId);
    expect(quotes.ok).toBe(true);
    if (quotes.ok) {
      expect(quotes.value.csv).toContain('Verified quote');
      expect(quotes.value.csv).not.toContain('Stale hidden quote');
      expect(quotes.value.csv).not.toContain('Invalid S4 quote');
    }
    const methodsLog = exportMethodsLog(container, projectId);
    expect(methodsLog.ok).toBe(true);
    if (methodsLog.ok) {
      const s2Log = JSON.parse(methodsLog.value.json).methodsLog.find((m: { runId: string }) => m.runId === runS2);
      expect(s2Log.notAssessedByReason).toEqual({ PDF_LIMIT_EXCEEDED: 1 });
    }
  });

  it('retries un-overridden NOT_ASSESSED jobs (skipping human-resolved ones) and preserves NOT_ASSESSED in re-derive', async () => {
    const { projectId, protocol } = await setupFrozenProject('Retry & Rederive');
    const recA = createManualRecord(container, projectId, { title: 'Unresolved Cutoff', abstract: 'Abs 1', year: '2026' });
    const recB = createManualRecord(container, projectId, { title: 'Human Resolved Cutoff', abstract: 'Abs 2', year: '2026' });
    if (!recA.ok || !recB.ok) throw new Error('records failed');
    const [idA, idB] = [recA.value.recordId!, recB.value.recordId!];

    const nowIso = '2026-11-15T10:00:00.000Z';
    const runId = 'run-retry-tech';
    container.screening.insertRunWithJobs(projectId, {
      id: runId, projectId, protocolVersionId: protocol.id, stage: 'STAGE_1', runKind: 'PRODUCTION', provider: 'MOCK',
      modelId: 'mock', thinkingLevel: 'LOW', temperature: 1, serviceTier: 'flex', maxOutputTokens: 4096, stream: false,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, totalJobs: 2, completedJobs: 2, failedJobs: 0, status: 'COMPLETED',
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
    }, [
      { id: 'job-a', projectId, runId, recordId: idA, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso },
      { id: 'job-b', projectId, runId, recordId: idB, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso },
    ]);

    for (const [idx, recId] of [[0, idA], [1, idB]] as const) {
      container.screening.insertLlmCall(projectId, {
        id: `call-${idx}`, projectId, runId, jobId: idx === 0 ? 'job-a' : 'job-b', recordId: recId, attemptNumber: 1,
        provider: 'MOCK', modelId: 'mock', thinkingLevel: 'LOW', status: 'incomplete', errorCode: 'MAX_TOKENS',
        errorMessage: null, interactionId: null, serviceTier: 'flex', temperature: 1, maxOutputTokens: 4096,
        inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: `req-${idx}`, rawResponseText: '{"criteria":',
        rawRequestJson: null, inputTokens: 100, outputTokens: 4096, thinkingTokens: 0, cachedTokens: 0, usageJson: null,
        costUsd: 0, durationMs: 50, sdkVersion: '2.30.0', createdAt: nowIso,
      });
      container.screening.insertStageResult(projectId, {
        id: `sr-${idx}`, projectId, runId, llmCallId: `call-${idx}`, recordId: recId, stage: 'STAGE_1',
        payload: { absent: true, outcome: 'NOT_ASSESSED', reason: 'OUTPUT_TOKEN_CUTOFF', errorCode: 'OUTPUT_TOKEN_CUTOFF' },
        derived: { decision: null, primaryCode: null, allCodes: [], needsHuman: true, needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'], quoteChecks: [] },
        decision: null, primaryCode: null, allCodes: [], qaTotal: null, qaBand: null, needsHuman: true,
        needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'], quoteChecks: [], outcomeStatus: 'NOT_ASSESSED', errorCode: 'OUTPUT_TOKEN_CUTOFF', createdAt: nowIso,
      });
    }

    insertHuman(container, projectId, idB, 'STAGE_1', 'INCLUDE');
    const retryRes = retryFailedJobsForRun(container, projectId, runId, { includeTechnicalErrors: true, maxOutputTokens: 16384 });
    expect(retryRes.ok).toBe(true);
    if (retryRes.ok) {
      expect(retryRes.value.status).toBe('RUNNING');
      expect(retryRes.value.maxOutputTokens).toBe(16384);
      expect(retryRes.value.completedJobs).toBe(1);
    }
    const jobsAfter = container.screening.listJobsByRun(projectId, runId);
    expect(jobsAfter.find((j) => j.recordId === idA)?.status).toBe('QUEUED');
    expect(jobsAfter.find((j) => j.recordId === idB)?.status).toBe('SUCCEEDED');

    const rederiveRes = rederiveStage1Run(container, projectId, runId);
    expect(rederiveRes.ok).toBe(true);
    if (rederiveRes.ok) expect(rederiveRes.value.stageResultsCreated).toBe(2);
    const latest = container.screening.listStageResultsByRun(projectId, runId).slice(-2);
    expect(latest.every((sr) => sr.outcomeStatus === 'NOT_ASSESSED' && sr.errorCode === 'OUTPUT_TOKEN_CUTOFF' && sr.decision === null)).toBe(true);
  });
});
