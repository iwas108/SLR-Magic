import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { reverifyRunQuotes } from '@/application/use-cases/quote-reverification-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';

describe('M5.39 Quote re-verification edge branches', () => {
  let tempDir: string;
  let prevPdfRoot: string | undefined;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m539-edge-'));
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

  it('handles missing file, malformed payload, and DRY_RUN in-memory v2 extraction', async () => {
    const p = createProject(container, { name: 'M5.39 Edge', description: 'Edge' });
    if (!p.ok) throw new Error('project failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');
    const projectId = p.value.id;
    const protocolId = frozen.value.id;

    const rNoFile = createManualRecord(container, projectId, { title: 'No File', abstract: 'Abs', year: '2026', searchArm: 'S1' });
    const rBadPayload = createManualRecord(container, projectId, { title: 'Bad Payload', abstract: 'Abs', year: '2026', searchArm: 'S1' });
    const rMemV2 = createManualRecord(container, projectId, { title: 'Mem V2', abstract: 'Abs', year: '2026', searchArm: 'S1' });
    if (!rNoFile.ok || !rBadPayload.ok || !rMemV2.ok) throw new Error('records failed');
    const nowIso = '2026-11-23T10:00:00.000Z';
    const runId = 'run-edge-branches';
    container.screening.insertRunWithJobs(projectId, {
      id: runId, projectId, protocolVersionId: protocolId, stage: 'STAGE_2', runKind: 'PRODUCTION', provider: 'MOCK',
      modelId: 'mock', thinkingLevel: 'LOW', temperature: 1, serviceTier: 'flex', maxOutputTokens: 8192, stream: false,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, totalJobs: 3, completedJobs: 3, failedJobs: 0, status: 'COMPLETED',
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, createdAt: nowIso, startedAt: nowIso, finishedAt: nowIso,
    }, [
      { id: 'je-1', projectId, runId, recordId: rNoFile.value.recordId!, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso },
      { id: 'je-2', projectId, runId, recordId: rBadPayload.value.recordId!, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso },
      { id: 'je-3', projectId, runId, recordId: rMemV2.value.recordId!, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: nowIso, updatedAt: nowIso },
    ]);
    for (const [cid, jid, rid] of [['ce-1', 'je-1', rNoFile.value.recordId!], ['ce-2', 'je-2', rBadPayload.value.recordId!], ['ce-3', 'je-3', rMemV2.value.recordId!]] as const) {
      container.screening.insertLlmCall(projectId, {
        id: cid, projectId, runId, jobId: jid, recordId: rid, attemptNumber: 1, provider: 'MOCK', modelId: 'mock',
        thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'flex',
        temperature: 1, maxOutputTokens: 8192, inputMethod: 'files', pdfSha256: 'sha', fileUri: null, requestHash: cid,
        rawResponseText: '{}', rawRequestJson: null, inputTokens: 0, outputTokens: 0, thinkingTokens: 0, cachedTokens: 0,
        usageJson: null, costUsd: 0, durationMs: 10, sdkVersion: '2.30.0', createdAt: nowIso,
      });
    }
    const pdfDir = path.join(tempDir, 'pdfs', projectId);
    fs.mkdirSync(pdfDir, { recursive: true });
    fs.writeFileSync(path.join(pdfDir, 'fe-3.pdf'), '%PDF-1.4\n');
    container.sqlite.prepare(
      'INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 100, 1, ?, ?)'
    ).run('fe-3', projectId, rMemV2.value.recordId!, `pdfs/${projectId}/fe-3.pdf`, 'fe-3.pdf', 'sha-e3', 'MANUAL', nowIso);

    const okCrit = { status: 'NOT_VIOLATED', reasoning: 'Ok', quotes: [], needs_human: false };
    container.screening.insertStageResult(projectId, {
      id: 'sre-1', projectId, runId, llmCallId: 'ce-1', recordId: rNoFile.value.recordId!, stage: 'STAGE_2',
      payload: { criteria: { EC1: okCrit, EC2: okCrit, EC3: okCrit, EC4: { status: 'VIOLATED', reasoning: 'T', quotes: [{ quote: 'missing', location: 'p.1' }], needs_human: false }, EC5: okCrit, EC6: okCrit, EC7: okCrit, EC8: okCrit, EC9: okCrit } },
      derived: {}, decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'],
      qaTotal: null, qaBand: null, needsHuman: true, needsHumanReasons: ['UNVERIFIED_QUOTE'], quoteChecks: [], createdAt: nowIso,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sre-3', projectId, runId, llmCallId: 'ce-3', recordId: rMemV2.value.recordId!, stage: 'STAGE_2',
      payload: { criteria: { EC1: okCrit, EC2: okCrit, EC3: okCrit, EC4: { status: 'VIOLATED', reasoning: 'T', quotes: [{ quote: 'Extracted in memory quote', location: 'p.1' }], needs_human: false }, EC5: okCrit, EC6: okCrit, EC7: okCrit, EC8: okCrit, EC9: okCrit } },
      derived: {}, decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'],
      qaTotal: null, qaBand: null, needsHuman: true, needsHumanReasons: ['UNVERIFIED_QUOTE'], quoteChecks: [], createdAt: nowIso,
    });
    container.sqlite.prepare(
      `INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, needs_human, needs_human_reasons_json, quote_checks_json, outcome_status, created_at)
       VALUES ('sre-2', ?, ?, 'ce-2', ?, 'STAGE_2', '{bad', '{}', 'EXCLUDE', 'EC-4', '[]', 1, '[]', '[]', 'ASSESSED', ?)`
    ).run(projectId, runId, rBadPayload.value.recordId!, nowIso);

    const res = await reverifyRunQuotes(
      { ...container, extractPdfPages: async () => ({ pages: [{ pageNumber: 1, textRaw: 'Extracted in memory quote' }] }) },
      projectId,
      runId,
      { mode: 'DRY_RUN' }
    );
    expect(res.ok && res.value.recordsNeedingReviewBefore).toBe(3);
    expect(res.ok && res.value.unverifiedToVerified).toBe(1);
  });
});
