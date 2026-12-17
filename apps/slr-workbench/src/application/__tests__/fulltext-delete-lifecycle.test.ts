import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as containerModule from '@/infra/container';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import {
  attachManualFullText,
  deleteFullTextFile,
} from '@/application/use-cases/fulltext-use-cases';
import { getStage1ReviewWorkbench } from '@/application/use-cases/review-use-cases';
import { handleGetCodingWorkbench } from '@/api/coding-handlers';
import type { CodingDerivedVariables } from '@/domain/coding/types';
import { generateUlid } from '@/domain/shared/ulid';

describe('Delete PDF Lifecycle — screened text retention, review queue, and path guard', () => {
  let tmpDir: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;
  let origPdfRoot: string | undefined;

  beforeAll(async () => {
    origPdfRoot = process.env.SLR_PDF_ROOT;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-delete-lifecycle-test-'));
    process.env.SLR_PDF_ROOT = tmpDir;

    container = await createContainer({
      dbPath: path.join(tmpDir, 'test.db'),
      backupDir: path.join(tmpDir, 'backups'),
    });

    const p = createProject(container, { name: 'Delete Lifecycle Test' });
    if (!p.ok) throw new Error('Failed to create project');
    projectId = p.value.id;

    const seed = seedProtocolFromDocs(container, projectId);
    if (!seed.ok) throw new Error('Failed to seed protocol');
    const frz = freezeProtocol(container, projectId, seed.value.id);
    if (!frz.ok) throw new Error('Failed to freeze protocol');
    frozenProtocolId = frz.value.id;
  });

  afterAll(() => {
    container.close();
    if (origPdfRoot !== undefined) {
      process.env.SLR_PDF_ROOT = origPdfRoot;
    } else {
      delete process.env.SLR_PDF_ROOT;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function makeDecision(recordId: string, stage: 'STAGE_1' | 'STAGE_2', createdAt: string) {
    return {
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId, recordId, stage, mode: 'STANDARD' as const, sampleId: null,
      protocolVersionId: null, decision: 'INCLUDE' as const, primaryCode: null,
      allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: `${stage} include`, createdAt,
    };
  }

  function makeCodingRecord(id: string, recordId: string, createdAt: string) {
    return {
      id, projectId, recordId, protocolVersionId: frozenProtocolId,
      coderType: 'HUMAN' as const, coderId: 'reviewer-1', codebookVersion: '1.0.0',
      codebookSha256: 'sha', promptTemplateId: 'stage4_v1', promptHash: 'ph',
      llmAuditLogId: null, payload: { evidence: [], fields: {} },
      validation: { status: 'VALID' as const, flags: [], unverifiedQuotes: [] },
      derived: {} as unknown as CodingDerivedVariables, status: 'VALID' as const, studyStatus: 'VERIFIED' as const,
      supersededBy: null, createdAt,
    };
  }

  it('retains file_texts for Stage 2 screened records and flags PDF_REMOVED_AFTER_SCREENING in review queue', async () => {
    const recRes = createManualRecord(container, projectId, {
      title: 'Screened Paper for Deletion',
      authors: 'Author, A.',
      year: '2026',
    });
    if (!recRes.ok) throw new Error('create record failed');
    const recordId = recRes.value.recordId!;

    container.screening.insertHumanDecision(projectId, makeDecision(recordId, 'STAGE_1', '2026-11-01T00:00:00.000Z'));

    const attach = await attachManualFullText(container, projectId, {
      recordId,
      fileName: 'screened_doc.pdf',
      rawContent: '%PDF-1.4\nScreened text content for fulltext verification',
    });
    expect(attach.ok).toBe(true);
    if (!attach.ok) return;
    const fileId = attach.value.file.id;

    container.sqlite.prepare(
      'INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      'ft-screened-1',
      projectId,
      fileId,
      1,
      1,
      'Screened text content for fulltext verification',
      'screened text content for fulltext verification',
      '2026-11-01T00:00:00.000Z'
    );

    container.screening.insertHumanDecision(projectId, makeDecision(recordId, 'STAGE_2', '2026-11-02T00:00:00.000Z'));

    container.clock.nowIso = () => '2026-11-03T00:00:00.000Z';
    const del = deleteFullTextFile(container, projectId, fileId);
    expect(del.ok).toBe(true);

    // 1. file_texts are RETAINED because record was screened in Stage 2
    const texts = container.fulltexts.listFileTextsByFile(projectId, fileId);
    expect(texts.length).toBe(1);
    expect(texts[0]?.textRaw).toContain('Screened text content');

    // 2. Review workbench derives PDF_REMOVED_AFTER_SCREENING
    const wbRes = getStage1ReviewWorkbench(container, projectId, {
      stage: 'STAGE_2',
      filter: 'ALL_SCREENED',
    });
    expect(wbRes.ok).toBe(true);
    if (!wbRes.ok) return;
    const queueItem = wbRes.value.items.find((item) => item.record.id === recordId);
    expect(queueItem).toBeDefined();
    expect(queueItem?.status.needsHuman).toBe(true);
    expect(wbRes.value.counts.needsHumanByReason?.['PDF_REMOVED_AFTER_SCREENING']).toBe(1);

    // 3. Clear flag after subsequent Stage 2 decision
    container.screening.insertHumanDecision(projectId, makeDecision(recordId, 'STAGE_2', '2026-11-06T12:00:00.000Z'));
    const wbAfter = getStage1ReviewWorkbench(container, projectId, {
      stage: 'STAGE_2',
      filter: 'ALL_SCREENED',
    });
    expect(wbAfter.ok).toBe(true);
    if (!wbAfter.ok) return;
    expect(wbAfter.value.counts.needsHumanByReason?.['PDF_REMOVED_AFTER_SCREENING']).toBeUndefined();
  });

  it('path guard: ignores deletion of files outside project managed folder', () => {
    const recRes = createManualRecord(container, projectId, {
      title: 'External Paper',
      authors: 'Author, E.',
      year: '2026',
    });
    if (!recRes.ok) throw new Error('create record failed');
    const recordId = recRes.value.recordId!;

    const outsideFileId = generateUlid(container.clock.nowMs(), container.clock.randomBytes(10));
    container.sqlite.prepare(
      'INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      outsideFileId,
      projectId,
      recordId,
      'pdf_library/external.pdf',
      'external.pdf',
      'deadbeef',
      100,
      1,
      'MANUAL',
      container.clock.nowIso()
    );

    const delRes = deleteFullTextFile(container, projectId, outsideFileId);
    expect(delRes.ok).toBe(true);
    const fileRow = container.fulltexts.findFileById(projectId, outsideFileId);
    expect(fileRow?.deletedAt).toBeTruthy();
  });

  it('derives pdfRemovedAfterScreening in coding workbench after delete and clears when re-coded', async () => {
    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(container);

    const recRes = createManualRecord(container, projectId, {
      title: 'Coding Record Paper',
      authors: 'Author, C.',
      year: '2026',
    });
    if (!recRes.ok) throw new Error('create record failed');
    const recordId = recRes.value.recordId!;

    for (const stage of ['STAGE_1', 'STAGE_2'] as const) {
      container.screening.insertHumanDecision(projectId, makeDecision(recordId, stage, '2026-11-06T10:00:00.000Z'));
    }

    const attachRes = await attachManualFullText(container, projectId, {
      recordId,
      fileName: 'coding_test.pdf',
      rawContent: '%PDF-1.4 test coding content',
    });
    expect(attachRes.ok).toBe(true);
    if (!attachRes.ok) return;

    container.fulltexts.insertFileCheckDecision(projectId, {
      id: `fcd-${attachRes.value.file.id}`, projectId, fileId: attachRes.value.file.id,
      actor: 'HUMAN', action: 'CONFIRM', note: 'test confirm', createdAt: '2026-11-06T10:05:00.000Z',
    });

    container.sqlite.prepare(
      'INSERT INTO file_texts (id, project_id, file_id, page_number, extractor_version, text_raw, text_norm, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('ft-coding-1', projectId, attachRes.value.file.id, 1, 1, 'Sample extracted page text for coding verification.', 'sample extracted page text for coding verification.', '2026-11-06T10:05:00.000Z');

    container.coding.insertCodingRecord(projectId, makeCodingRecord(`coding-1-${recordId}`, recordId, '2026-11-06T10:10:00.000Z'));

    const res1 = await handleGetCodingWorkbench(projectId, new Request('http://127.0.0.1/api'));
    const body1 = await res1.json();
    const item1 = body1.items.find((i: { record: { id: string } }) => i.record.id === recordId);
    expect(item1.pdfRemovedAfterScreening).toBe(false);
    expect(item1.hasFullText).toBe(true);

    container.clock.nowIso = () => '2026-11-06T10:20:00.000Z';
    const delRes = deleteFullTextFile(container, projectId, attachRes.value.file.id);
    expect(delRes.ok).toBe(true);

    const res2 = await handleGetCodingWorkbench(projectId, new Request(`http://127.0.0.1/api?recordId=${recordId}`));
    const body2 = await res2.json();
    const item2 = body2.items.find((i: { record: { id: string } }) => i.record.id === recordId);
    expect(item2.pdfRemovedAfterScreening).toBe(true);
    expect(item2.hasFullText).toBe(false);
    expect(item2.pages?.length).toBeGreaterThan(0);

    container.coding.supersedeRecord(
      projectId,
      `coding-1-${recordId}`,
      makeCodingRecord(`coding-2-${recordId}`, recordId, '2026-11-06T10:30:00.000Z')
    );

    const res3 = await handleGetCodingWorkbench(projectId, new Request('http://127.0.0.1/api'));
    const body3 = await res3.json();
    const item3 = body3.items.find((i: { record: { id: string } }) => i.record.id === recordId);
    expect(item3.pdfRemovedAfterScreening).toBe(false);
  });

  it('clears PDF_REMOVED_AFTER_SCREENING after newer Stage 2 human decision even when an older AI stage_result exists', async () => {
    const recRes = createManualRecord(container, projectId, { title: 'AI + Delete + Human', authors: 'Author, R.', year: '2026' });
    if (!recRes.ok || !recRes.value.recordId) throw new Error('create record failed');
    const recId = recRes.value.recordId;
    container.screening.insertHumanDecision(projectId, makeDecision(recId, 'STAGE_1', '2026-11-01T00:00:00.000Z'));
    const att1 = await attachManualFullText(container, projectId, { recordId: recId, fileName: 'v1.pdf', rawContent: '%PDF-1.4\nInitial text' });
    if (!att1.ok) throw new Error('attach v1 failed');

    const [runId, callId, jobId] = [1, 2, 3].map(() => generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)));
    container.screening.insertRunWithJobs(projectId, {
      id: runId!, projectId, protocolVersionId: frozenProtocolId, stage: 'STAGE_2', runKind: 'PRODUCTION', provider: 'MOCK',
      modelId: 'mock-stage2-v2', thinkingLevel: 'LOW', serviceTier: 'batch', temperature: 1, maxOutputTokens: 4096, stream: false,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0.01, totalJobs: 1, completedJobs: 1, failedJobs: 0, status: 'COMPLETED',
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, createdAt: '2026-11-02T00:00:00.000Z', startedAt: null, finishedAt: null,
    }, [{ id: jobId!, projectId, runId: runId!, recordId: recId, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: '2026-11-02T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z' }]);
    container.screening.insertLlmCall(projectId, {
      id: callId!, projectId, runId: runId!, jobId: jobId!, recordId: recId, attemptNumber: 1, provider: 'MOCK', modelId: 'mock-stage2-v2',
      thinkingLevel: 'LOW', status: 'completed', errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'batch', temperature: 1,
      maxOutputTokens: 4096, inputMethod: 'files', pdfSha256: null, fileUri: null, requestHash: `rh-${recId}`, rawResponseText: '{}', rawRequestJson: null,
      inputTokens: 100, outputTokens: 20, thinkingTokens: 0, cachedTokens: 0, usageJson: '{}', costUsd: 0.01, durationMs: 1, sdkVersion: '2.30.0', createdAt: '2026-11-02T00:00:00.000Z',
    });
    container.screening.insertStageResult(projectId, {
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)), projectId, runId: runId!, llmCallId: callId!, recordId: recId, stage: 'STAGE_2',
      payload: {} as never, derived: { decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], needsHuman: true, needsHumanReasons: ['UNVERIFIED_QUOTE'], quoteChecks: [] },
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaTotal: null, qaBand: null, needsHuman: true,
      needsHumanReasons: ['UNVERIFIED_QUOTE'], quoteChecks: [], outcomeStatus: 'ASSESSED', errorCode: null, createdAt: '2026-11-02T00:00:00.000Z',
    });

    const baseCountRes = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_2', filter: 'NEEDS_HUMAN' });
    const rawBasePdf = baseCountRes.ok ? baseCountRes.value.counts.needsHumanByReason?.['PDF_REMOVED_AFTER_SCREENING'] : undefined;
    const basePdfRemoved = typeof rawBasePdf === 'number' ? rawBasePdf : 0;
    container.clock.nowIso = () => '2026-11-03T00:00:00.000Z';
    expect(deleteFullTextFile(container, projectId, att1.value.file.id).ok).toBe(true);
    const nh1 = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_2', filter: 'NEEDS_HUMAN', targetRecordId: recId });
    expect(nh1.ok && nh1.value.items.some((i) => i.record.id === recId && i.status.needsHuman)).toBe(true);
    expect(nh1.ok ? nh1.value.counts.needsHumanByReason?.['PDF_REMOVED_AFTER_SCREENING'] : 0).toBe(basePdfRemoved + 1);
    container.screening.insertHumanDecision(projectId, makeDecision(recId, 'STAGE_2', '2026-11-04T00:00:00.000Z'));
    const nh2 = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_2', filter: 'NEEDS_HUMAN' });
    expect(nh2.ok && nh2.value.items.some((i) => i.record.id === recId)).toBe(false);
    const nh2Pdf = nh2.ok ? nh2.value.counts.needsHumanByReason?.['PDF_REMOVED_AFTER_SCREENING'] : -1;
    expect(typeof nh2Pdf === 'number' ? nh2Pdf : 0).toBe(basePdfRemoved);
    const all2 = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_2', filter: 'ALL_SCREENED', targetRecordId: recId });
    expect(all2.ok && all2.value.items.find((i) => i.record.id === recId)?.status.needsHuman).toBe(false);
    const att2 = await attachManualFullText(container, projectId, { recordId: recId, fileName: 'v2.pdf', rawContent: '%PDF-1.4\nSecond text' });
    if (!att2.ok) throw new Error('attach v2 failed');
    container.clock.nowIso = () => '2026-11-05T00:00:00.000Z';
    expect(deleteFullTextFile(container, projectId, att2.value.file.id).ok).toBe(true);
    const nh3 = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_2', filter: 'NEEDS_HUMAN', targetRecordId: recId });
    expect(nh3.ok && nh3.value.items.some((i) => i.record.id === recId && i.status.needsHuman)).toBe(true);
    container.screening.insertHumanDecision(projectId, makeDecision(recId, 'STAGE_2', '2026-11-06T00:00:00.000Z'));
    const nh4 = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_2', filter: 'NEEDS_HUMAN' });
    expect(nh4.ok && nh4.value.items.some((i) => i.record.id === recId)).toBe(false);
  });
});
