import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { remediateTechnicalErrorOutcomes } from '@/application/use-cases/remediate-technical-errors-use-cases';
import { exportMethodsLog } from '@/application/use-cases/reporting-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';

function insertHumanOverride(container: AppContainer, projectId: string, recordId: string) {
  const nowIso = container.clock.nowIso();
  container.screening.insertHumanDecision(projectId, {
    id: `hd-s1-${recordId}`, projectId, recordId, stage: 'STAGE_1', mode: 'STANDARD', sampleId: null,
    decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
    rationale: 'Human S1 include', protocolVersionId: null, createdAt: nowIso,
  });
  container.screening.insertHumanDecision(projectId, {
    id: `hd-s2-${recordId}`, projectId, recordId, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
    decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], qaScoresJson: null, qaTotal: null, qaBand: null,
    rationale: 'Human S2 exclude', protocolVersionId: null, createdAt: nowIso,
  });
}

describe('M5.32 Technical error remediation (DRY_RUN -> backup -> append-only APPLY -> idempotent replay)', () => {
  let tempDir: string;
  let prevPdfRoot: string | undefined;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m532-rem-'));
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

  it('remediates poisoned technical rows with backup verification while leaving GARBLED_FULLTEXT and human-resolved rows untouched', async () => {
    const p = createProject(container, { name: 'Remediation Project', description: 'M5.32' });
    if (!p.ok) throw new Error('project creation failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');
    const projectId = p.value.id;
    const protocol = frozen.value;

    const titles = ['Poisoned S2 PDF Limit', 'Poisoned S1 Cutoff', 'Poisoned S3 Limit', 'Genuine Garbled Fulltext EC5', 'Human Overridden Limit'];
    const [rS2Lim, rS1Cut, rS3Lim, rGarbled, rHuman] = titles.map((title) => {
      const r = createManualRecord(container, projectId, { title, abstract: 'Abstract', year: '2026' });
      if (!r.ok || !r.value.recordId) throw new Error('rec failed');
      return r.value.recordId;
    }) as [string, string, string, string, string];

    const nowIso = '2026-11-15T09:00:00.000Z';
    const jobRows = {
      r1: [['j-lc-2', rS1Cut]],
      r2: [['j-lc-1', rS2Lim], ['j-lc-4', rGarbled], ['j-lc-5', rHuman]],
      r3: [['j-lc-3', rS3Lim]],
    } as const;
    for (const [id, stage] of [['r1', 'STAGE_1'], ['r2', 'STAGE_2'], ['r3', 'STAGE_3']] as const) {
      const jobs = jobRows[id].map(([jid, rid]) => ({
        id: jid, projectId, runId: id, recordId: rid, status: 'SUCCEEDED' as const, attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso,
      }));
      container.screening.insertRunWithJobs(projectId, {
        id, projectId, protocolVersionId: protocol.id, stage, runKind: 'PRODUCTION', provider: 'GEMINI', modelId: 'gemini-3-flash',
        thinkingLevel: 'LOW', temperature: 1, serviceTier: 'flex', maxOutputTokens: 8192, stream: false,
        concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, totalJobs: jobs.length, completedJobs: jobs.length, failedJobs: 0, status: 'COMPLETED',
        promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
      }, jobs);
    }

    const mkCall = (id: string, runId: string, recordId: string, warning: string | null = null, errCode: string | null = null) =>
      container.screening.insertLlmCall(projectId, {
        id, projectId, runId, jobId: `j-${id}`, recordId, attemptNumber: 1, provider: 'GEMINI', modelId: 'gemini-3-flash',
        thinkingLevel: 'LOW', status: warning ? 'incomplete' : 'completed', errorCode: errCode, errorMessage: errCode,
        interactionId: null, serviceTier: 'flex', temperature: 1, maxOutputTokens: 8192, inputMethod: 'files',
        pdfSha256: 'sha', fileUri: null, requestHash: id, rawResponseText: '{}', rawRequestJson: null,
        inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cachedTokens: 0, usageJson: null, costUsd: 0,
        durationMs: 0, warning, sdkVersion: '2.30.0', createdAt: nowIso,
      });

    mkCall('lc-1', 'r2', rS2Lim, null, 'PDF_LIMIT_EXCEEDED');
    mkCall('lc-2', 'r1', rS1Cut, 'OUTPUT_TOKEN_CUTOFF', null);
    mkCall('lc-3', 'r3', rS3Lim, null, 'PDF_LIMIT_EXCEEDED');
    mkCall('lc-4', 'r2', rGarbled, null, null);
    mkCall('lc-5', 'r2', rHuman, null, 'PDF_LIMIT_EXCEEDED');

    container.screening.insertStageResult(projectId, {
      id: 'sr-poison-s2', projectId, runId: 'r2', llmCallId: 'lc-1', recordId: rS2Lim, stage: 'STAGE_2',
      payload: { criteria: { EC4: { status: 'VIOLATED', reasoning: 'PDF limit exceeded', quotes: [] } } },
      derived: { decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], needsHuman: true, needsHumanReasons: ['PDF_LIMIT_EXCEEDED'], quoteChecks: [] },
      decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], qaTotal: null, qaBand: null,
      needsHuman: true, needsHumanReasons: ['PDF_LIMIT_EXCEEDED'], quoteChecks: [], outcomeStatus: 'ASSESSED', createdAt: nowIso,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-poison-s1', projectId, runId: 'r1', llmCallId: 'lc-2', recordId: rS1Cut, stage: 'STAGE_1',
      payload: { absent: true, reason: 'OUTPUT_TOKEN_CUTOFF' },
      derived: { decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], needsHuman: true, needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'], quoteChecks: [] },
      decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], qaTotal: null, qaBand: null,
      needsHuman: true, needsHumanReasons: ['OUTPUT_TOKEN_CUTOFF'], quoteChecks: [], outcomeStatus: 'ASSESSED', createdAt: nowIso,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-poison-s3', projectId, runId: 'r3', llmCallId: 'lc-3', recordId: rS3Lim, stage: 'STAGE_3',
      payload: { absent: true, reason: 'PDF_LIMIT_EXCEEDED' },
      derived: { qaTotal: 0, qaBand: 'LOW', numericScores: {} as never, thresholdsUsed: { highMin: 6, moderateMin: 4 }, needsHuman: true, needsHumanReasons: ['PDF_LIMIT_EXCEEDED'], quoteChecks: [] },
      decision: null, primaryCode: null, allCodes: [], qaTotal: 0, qaBand: 'LOW',
      needsHuman: true, needsHumanReasons: ['PDF_LIMIT_EXCEEDED'], quoteChecks: [], outcomeStatus: 'ASSESSED', createdAt: nowIso,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-garbled', projectId, runId: 'r2', llmCallId: 'lc-4', recordId: rGarbled, stage: 'STAGE_2',
      payload: { criteria: { EC5: { status: 'VIOLATED', reasoning: 'No validation experiment reported.', quotes: [{ quote: 'Short snippet', location: 'p.1' }], needs_human: false } } },
      derived: { decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], needsHuman: true, needsHumanReasons: ['GARBLED_FULLTEXT', 'UNVERIFIED_QUOTE'], quoteChecks: [] },
      decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], qaTotal: null, qaBand: null,
      needsHuman: true, needsHumanReasons: ['GARBLED_FULLTEXT', 'UNVERIFIED_QUOTE'], quoteChecks: [], outcomeStatus: 'ASSESSED', createdAt: nowIso,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-human-done', projectId, runId: 'r2', llmCallId: 'lc-5', recordId: rHuman, stage: 'STAGE_2',
      payload: { absent: true, reason: 'PDF_LIMIT_EXCEEDED' },
      derived: { decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], needsHuman: true, needsHumanReasons: ['PDF_LIMIT_EXCEEDED'], quoteChecks: [] },
      decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], qaTotal: null, qaBand: null,
      needsHuman: true, needsHumanReasons: ['PDF_LIMIT_EXCEEDED'], quoteChecks: [], outcomeStatus: 'ASSESSED', createdAt: nowIso,
    });
    insertHumanOverride(container, projectId, rHuman);

    const dryRes = await remediateTechnicalErrorOutcomes(container, projectId, { mode: 'DRY_RUN' });
    expect(dryRes.ok).toBe(true);
    if (!dryRes.ok) return;
    expect(dryRes.value.candidateCount).toBe(3);
    expect(dryRes.value.candidates.map((c) => c.recordId).sort()).toEqual([rS1Cut, rS2Lim, rS3Lim].sort());

    const missingHash = await remediateTechnicalErrorOutcomes(container, projectId, { mode: 'APPLY' });
    expect(missingHash.ok).toBe(false);
    if (!missingHash.ok) expect(missingHash.code).toBe('VALIDATION_ERROR');

    const badHash = await remediateTechnicalErrorOutcomes(container, projectId, { mode: 'APPLY', expectedDryRunHash: '0000000000000000' });
    expect(badHash.ok).toBe(false);
    if (!badHash.ok) expect(badHash.code).toBe('CONFLICT');

    container.appSettings.set(
      'ui.settings',
      { automaticBackups: 'EVERY_PRODUCTION_RUN' },
      container.clock.nowIso()
    );
    const applyRes = await remediateTechnicalErrorOutcomes(container, projectId, {
      mode: 'APPLY', expectedDryRunHash: dryRes.value.dryRunHash,
    });
    expect(applyRes.ok).toBe(true);
    if (!applyRes.ok) return;
    expect(applyRes.value.remediatedCount).toBe(3);
    expect(fs.existsSync(applyRes.value.backupPath!)).toBe(true);
    const verifyDb = new Database(applyRes.value.backupPath!, { readonly: true });
    expect((verifyDb.pragma('integrity_check', { simple: true }) as string)).toBe('ok');
    verifyDb.close();

    expect(container.screening.listStageResultsByRun(projectId, 'r2').filter((r) => r.recordId === rS2Lim)).toHaveLength(2);
    const s2Latest = container.screening.listStageResultsByRun(projectId, 'r2').filter((r) => r.recordId === rS2Lim).slice(-1)[0];
    expect(s2Latest?.outcomeStatus).toBe('NOT_ASSESSED');
    expect(s2Latest?.decision).toBeNull();
    const s3Latest = container.screening.listStageResultsByRun(projectId, 'r3').filter((r) => r.recordId === rS3Lim).slice(-1)[0];
    expect(s3Latest?.outcomeStatus).toBe('NOT_ASSESSED');
    expect(s3Latest?.qaTotal).toBeNull();
    expect(s3Latest?.qaBand).toBeNull();

    const garbledLatest = container.screening.listStageResultsByRun(projectId, 'r2').filter((r) => r.recordId === rGarbled);
    expect(garbledLatest).toHaveLength(1);
    expect(garbledLatest[0]?.decision).toBe('EXCLUDE');

    expect(container.auditEvents.listByProject(projectId).filter((e) => e.eventType === 'TECHNICAL_RESULT_REMEDIATED')).toHaveLength(3);
    const methodsRes = exportMethodsLog(container, projectId);
    expect(methodsRes.ok).toBe(true);
    if (methodsRes.ok) expect(JSON.parse(methodsRes.value.json).technicalErrorRemediation).toHaveLength(3);

    const countBeforeReplay = container.screening.listStageResults(projectId, 'STAGE_2', protocol.id).length;
    const replayRes = await remediateTechnicalErrorOutcomes(container, projectId, {
      mode: 'APPLY', expectedDryRunHash: dryRes.value.dryRunHash,
    });
    expect(replayRes.ok).toBe(true);
    if (replayRes.ok) {
      expect(replayRes.value.remediatedCount).toBe(0);
      expect(replayRes.value.alreadyRemediatedCount).toBe(3);
    }
    expect(container.screening.listStageResults(projectId, 'STAGE_2', protocol.id)).toHaveLength(countBeforeReplay);
  });
});
