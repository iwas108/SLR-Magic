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
import { remediateTechnicalErrorOutcomes } from '@/application/use-cases/remediate-technical-errors-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';

describe('M5.32.1 Safe quote re-verification (DRY_RUN / append-only APPLY / GET read-only) & remediation', () => {
  let tempDir: string;
  let prevPdfRoot: string | undefined;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5321-'));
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

  it('keeps GET and DRY_RUN strictly read-only, counts sole vs co-occurring UNVERIFIED_QUOTE rows, and appends stage_results on APPLY', async () => {
    const p = createProject(container, { name: 'Safe Reverify', description: 'M5.32.1' });
    if (!p.ok) throw new Error('project failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');
    const projectId = p.value.id;
    const protocolId = frozen.value.id;

    const rSole = createManualRecord(container, projectId, { title: 'Sole Unverified', abstract: 'Abs', year: '2026', searchArm: 'S1' });
    const rCo = createManualRecord(container, projectId, { title: 'Co-occurring Garbled', abstract: 'Abs', year: '2026', searchArm: 'S1' });
    if (!rSole.ok || !rCo.ok) throw new Error('records failed');
    const [idSole, idCo] = [rSole.value.recordId!, rCo.value.recordId!];

    const nowIso = '2026-11-16T09:00:00.000Z';
    const runId = 'run-safe-rev';
    container.screening.insertRunWithJobs(projectId, {
      id: runId, projectId, protocolVersionId: protocolId, stage: 'STAGE_2', runKind: 'PRODUCTION', provider: 'MOCK',
      modelId: 'mock', thinkingLevel: 'LOW', temperature: 1, serviceTier: 'flex', maxOutputTokens: 8192, stream: false,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, totalJobs: 2, completedJobs: 2, failedJobs: 0, status: 'COMPLETED',
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
    }, [
      { id: 'job-sole', projectId, runId, recordId: idSole, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso },
      { id: 'job-co', projectId, runId, recordId: idCo, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso },
    ]);

    for (const [cid, jid, rid] of [['c-sole', 'job-sole', idSole], ['c-co', 'job-co', idCo]] as const) {
      container.screening.insertLlmCall(projectId, {
        id: cid, projectId, runId, jobId: jid, recordId: rid, attemptNumber: 1, provider: 'MOCK', modelId: 'mock',
        thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'flex',
        temperature: 1, maxOutputTokens: 8192, inputMethod: 'files', pdfSha256: 'sha', fileUri: null, requestHash: cid,
        rawResponseText: '{}', rawRequestJson: null, inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0,
        usageJson: null, costUsd: 0, durationMs: 10, sdkVersion: '2.30.0', createdAt: nowIso,
      });
    }

    const qSole = 'Measured control latency remained under 12 ms across all trials.';
    const qCo = 'Embedded hardware accelerated twin inference on edge nodes.';

    for (const [fid, rid, text] of [['f-sole', idSole, qSole], ['f-co', idCo, qCo]] as const) {
      container.sqlite.prepare(
        'INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(fid, projectId, rid, `pdfs/${projectId}/${fid}.pdf`, `${fid}.pdf`, `sha-${fid}`, 1000, 1, 'MANUAL', nowIso);
      container.sqlite.prepare(
        'INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, 1, 2, ?, ?, ?)'
      ).run(`${fid}-p1-v2`, projectId, fid, text, text, nowIso);
    }

    const mkCriteria = (code: string, quote: string) => ({
      EC1: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
      EC2: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
      EC3: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
      EC4: { status: code === 'EC-4' ? 'VIOLATED' : 'NOT_VIOLATED', reasoning: 'Test', quotes: code === 'EC-4' ? [{ quote, location: 'p.1' }] : [], needs_human: false },
      EC5: { status: code === 'EC-5' ? 'VIOLATED' : 'NOT_VIOLATED', reasoning: 'Test', quotes: code === 'EC-5' ? [{ quote, location: 'p.1' }] : [], needs_human: false },
      EC6: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
      EC7: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
      EC8: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
      EC9: { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false },
    });

    container.screening.insertStageResult(projectId, {
      id: 'sr-sole', projectId, runId, llmCallId: 'c-sole', recordId: idSole, stage: 'STAGE_2',
      payload: { criteria: mkCriteria('EC-4', qSole) },
      derived: { decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], needsHuman: true, needsHumanReasons: ['UNVERIFIED_QUOTE'], quoteChecks: [] },
      decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], qaTotal: null, qaBand: null, needsHuman: true,
      needsHumanReasons: ['UNVERIFIED_QUOTE'],
      quoteChecks: [{ criterionCode: 'EC-4', quote: qSole, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null }],
      createdAt: nowIso,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-co', projectId, runId, llmCallId: 'c-co', recordId: idCo, stage: 'STAGE_2',
      payload: { criteria: mkCriteria('EC-5', qCo) },
      derived: { decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], needsHuman: true, needsHumanReasons: ['UNVERIFIED_QUOTE', 'GARBLED_FULLTEXT'], quoteChecks: [] },
      decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], qaTotal: null, qaBand: null, needsHuman: true,
      needsHumanReasons: ['UNVERIFIED_QUOTE', 'GARBLED_FULLTEXT'],
      quoteChecks: [{ criterionCode: 'EC-5', quote: qCo, quoteVerified: false, matchType: 'UNVERIFIED', similarityScore: 0, page: null }],
      createdAt: nowIso,
    });

    const srCountBefore = (container.sqlite.prepare('SELECT COUNT(*) as c FROM stage_results').get() as { c: number }).c;
    const qvCountBefore = (container.sqlite.prepare('SELECT COUNT(*) as c FROM quote_verifications').get() as { c: number }).c;
    const auditCountBefore = container.auditEvents.listByProject(projectId).length;

    const preview = await previewRunQuoteReverification(container, projectId, runId);
    expect(preview.ok && preview.value.totalStageResults).toBe(2);

    const dryRun = await reverifyRunQuotes(container, projectId, runId, { mode: 'DRY_RUN' });
    expect(dryRun.ok).toBe(true);
    if (!dryRun.ok) return;
    expect(dryRun.value.mode).toBe('DRY_RUN');
    expect(dryRun.value.unverifiedQuoteRowsBefore).toBe(2);
    expect(dryRun.value.unverifiedQuoteRowsVerifiedUnderV4).toBe(2);
    expect(dryRun.value.needsHumanTrueToFalseCount).toBe(1);
    expect(dryRun.value.soleUnverifiedQuoteCount).toBe(1);
    expect(dryRun.value.coOccurringUnverifiedQuoteCount).toBe(1);
    expect(dryRun.value.unverifiedToVerified).toBe(2);

    expect((container.sqlite.prepare('SELECT COUNT(*) as c FROM stage_results').get() as { c: number }).c).toBe(srCountBefore);
    expect((container.sqlite.prepare('SELECT COUNT(*) as c FROM quote_verifications').get() as { c: number }).c).toBe(qvCountBefore);
    expect(container.auditEvents.listByProject(projectId)).toHaveLength(auditCountBefore);

    const applyRes = await reverifyRunQuotes(container, projectId, runId, { mode: 'APPLY' });
    expect(applyRes.ok).toBe(true);
    if (!applyRes.ok) return;
    expect(applyRes.value.mode).toBe('APPLY');
    expect(applyRes.value.needsHumanTrueToFalseCount).toBe(1);
    expect((container.sqlite.prepare('SELECT COUNT(*) as c FROM stage_results').get() as { c: number }).c).toBe(srCountBefore + 2);

    const origSole = container.sqlite.prepare('SELECT needs_human, needs_human_reasons_json FROM stage_results WHERE id = ?').get('sr-sole') as { needs_human: number; needs_human_reasons_json: string };
    expect(origSole.needs_human).toBe(1);
    expect(JSON.parse(origSole.needs_human_reasons_json)).toEqual(['UNVERIFIED_QUOTE']);

    const latestSole = container.sqlite.prepare('SELECT id, needs_human, needs_human_reasons_json FROM stage_results WHERE run_id = ? AND record_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(runId, idSole) as { id: string; needs_human: number; needs_human_reasons_json: string };
    expect(latestSole.id).not.toBe('sr-sole');
    expect(latestSole.needs_human).toBe(0);
    expect(JSON.parse(latestSole.needs_human_reasons_json)).toEqual([]);

    const latestCo = container.sqlite.prepare('SELECT needs_human, needs_human_reasons_json FROM stage_results WHERE run_id = ? AND record_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(runId, idCo) as { needs_human: number; needs_human_reasons_json: string };
    expect(latestCo.needs_human).toBe(1);
    expect(JSON.parse(latestCo.needs_human_reasons_json)).toEqual(['GARBLED_FULLTEXT']);

    const revAudit = container.auditEvents.listByProject(projectId).find((e) => e.eventType === 'QUOTE_REVERIFICATION_RUN');
    expect(revAudit).toBeDefined();
    const auditPayload = JSON.parse(revAudit!.payloadJson) as { verifierVersion: number; beforeAfterCounts: { needsHumanTrueToFalseCount: number; soleUnverifiedQuoteCount: number; coOccurringUnverifiedQuoteCount: number } };
    expect(auditPayload.verifierVersion).toBe(4);
    expect(auditPayload.beforeAfterCounts.needsHumanTrueToFalseCount).toBe(1);
    expect(auditPayload.beforeAfterCounts.soleUnverifiedQuoteCount).toBe(1);
    expect(auditPayload.beforeAfterCounts.coOccurringUnverifiedQuoteCount).toBe(1);

    const remDry = await remediateTechnicalErrorOutcomes(container, projectId, { mode: 'DRY_RUN' });
    expect(remDry.ok && remDry.value.candidateCount).toBe(0);
  });
});
