import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleExportVerificationPack } from '@/api/reporting-handlers';
import type { VerificationPackTiebreakCheckDocument } from '@/domain/reporting/verification-pack-types';
import { createContainer, type AppContainer } from '@/infra/container';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';

function createS1IncludedRecord(container: AppContainer, projectId: string, pvId: string, title: string): string {
  const recRes = createManualRecord(container, projectId, { title, authors: 'Author, A.', year: '2026' });
  if (!recRes.ok || !recRes.value.recordId) throw new Error('Record creation failed');
  const recordId = recRes.value.recordId;
  container.screening.insertHumanDecision(projectId, {
    id: `s1-${recordId}`, projectId, recordId, stage: 'STAGE_1', mode: 'STANDARD', sampleId: null,
    decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
    rationale: 'Pass T/A', protocolVersionId: pvId, createdAt: '2026-03-01T10:00:00Z',
  });
  return recordId;
}

function insertS2StageResult(
  container: AppContainer,
  projectId: string,
  pvId: string,
  params: { id: string; recordId: string; decision: 'INCLUDE' | 'EXCLUDE'; primaryCode: 'NONE' | 'EC-5' | 'EC-6'; createdAt: string }
): void {
  const runId = `run-${params.id}`;
  const jobId = `job-${params.id}`;
  const llmCallId = `call-${params.id}`;
  container.screening.insertRunWithJobs(
    projectId,
    {
      id: runId, projectId, protocolVersionId: pvId, stage: 'STAGE_2', runKind: 'PRODUCTION',
      provider: 'MOCK', modelId: 'mock-model', thinkingLevel: 'LOW', temperature: 0, serviceTier: 'standard',
      maxOutputTokens: 2048, concurrency: 1, minDelayMs: 0, budgetCapUsd: 1, spentUsd: 0, status: 'COMPLETED',
      totalJobs: 1, completedJobs: 1, failedJobs: 0, promptSha256: 'p', schemaSha256: 's', modelDataSha256: null,
      pdfTokensPerPage: null, createdAt: params.createdAt, startedAt: params.createdAt, finishedAt: params.createdAt,
    },
    [{ id: jobId, projectId, runId, recordId: params.recordId, status: 'SUCCEEDED', attempts: 1, lastError: null, createdAt: params.createdAt, updatedAt: params.createdAt }]
  );
  container.screening.insertLlmCall(projectId, {
    id: llmCallId, projectId, runId, jobId, recordId: params.recordId, attemptNumber: 1,
    provider: 'MOCK', modelId: 'mock-model', thinkingLevel: 'LOW', status: 'completed',
    errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'standard', temperature: 0,
    maxOutputTokens: 2048, inputMethod: 'text_only', pdfSha256: null, fileUri: null,
    requestHash: `req-${params.id}`, rawResponseText: '{}', rawRequestJson: null,
    inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0, usageJson: null,
    costUsd: 0, durationMs: 5, sdkVersion: null, createdAt: params.createdAt,
  });
  container.screening.insertStageResult(projectId, {
    id: params.id, projectId, runId, llmCallId, recordId: params.recordId, stage: 'STAGE_2',
    payload: {}, derived: {}, decision: params.decision, primaryCode: params.primaryCode,
    allCodes: params.decision === 'EXCLUDE' ? [params.primaryCode] : [], qaTotal: null, qaBand: null,
    needsHuman: params.decision === 'INCLUDE', needsHumanReasons: [], quoteChecks: [],
    outcomeStatus: 'ASSESSED', errorCode: null, createdAt: params.createdAt,
  });
}

describe('M5.40.4 Verification Pack tiebreak_check.json export', () => {
  let container: AppContainer;
  let tmpRoot: string;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m540-4-'));
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('reports tied Stage 2 records where tie-break order matters and where it does not, with zero DB writes and no PDF copies', async () => {
    const projRes = createProject(container, { name: 'Tiebreak Check Project' });
    if (!projRes.ok) throw new Error('Project failed');
    const projectId = projRes.value.id;

    const v1 = seedProtocolFromDocs(container, projectId);
    if (!v1.ok) throw new Error('Seed protocol failed');
    freezeProtocol(container, projectId, v1.value.id);
    const pvId = v1.value.id;
    const tiedTs = '2026-11-24T12:00:00.000Z';

    // 1. Order matters: two STANDARD human decisions at identical createdAt (INCLUDE -> EXCLUDE EC-6)
    const rHumanMatters = createS1IncludedRecord(container, projectId, pvId, 'Human Tie Order Matters');
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-m-1', projectId, recordId: rHumanMatters, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'First row', protocolVersionId: pvId, createdAt: tiedTs,
    });
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-m-2', projectId, recordId: rHumanMatters, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Second row', protocolVersionId: pvId, createdAt: tiedTs,
    });

    // 2. Order matters: two AI stage_results at identical createdAt (INCLUDE -> EXCLUDE EC-5), no human decision
    const rAiMatters = createS1IncludedRecord(container, projectId, pvId, 'AI Tie Order Matters');
    insertS2StageResult(container, projectId, pvId, { id: 'sr-m-1', recordId: rAiMatters, decision: 'INCLUDE', primaryCode: 'NONE', createdAt: tiedTs });
    insertS2StageResult(container, projectId, pvId, { id: 'sr-m-2', recordId: rAiMatters, decision: 'EXCLUDE', primaryCode: 'EC-5', createdAt: tiedTs });

    // 3. Order does NOT matter: two STANDARD human decisions at identical createdAt with same decision
    const rHumanBenign = createS1IncludedRecord(container, projectId, pvId, 'Human Tie Benign');
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-b-1', projectId, recordId: rHumanBenign, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Draft note', protocolVersionId: pvId, createdAt: tiedTs,
    });
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-b-2', projectId, recordId: rHumanBenign, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Updated note only', protocolVersionId: pvId, createdAt: tiedTs,
    });

    // 4. Order does NOT matter: tied AI results overridden by a STANDARD human decision
    const rAiOverridden = createS1IncludedRecord(container, projectId, pvId, 'AI Tie Overridden');
    insertS2StageResult(container, projectId, pvId, { id: 'sr-o-1', recordId: rAiOverridden, decision: 'INCLUDE', primaryCode: 'NONE', createdAt: tiedTs });
    insertS2StageResult(container, projectId, pvId, { id: 'sr-o-2', recordId: rAiOverridden, decision: 'EXCLUDE', primaryCode: 'EC-6', createdAt: tiedTs });
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-o-1', projectId, recordId: rAiOverridden, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Human override', protocolVersionId: pvId, createdAt: '2026-11-25T10:00:00.000Z',
    });

    // 5. Controls: BLIND_AUDIT tie ignored; distinct timestamps excluded
    const rBlindOnly = createS1IncludedRecord(container, projectId, pvId, 'Blind Tie Ignored');
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-bl-1', projectId, recordId: rBlindOnly, stage: 'STAGE_2', mode: 'BLIND_AUDIT', sampleId: 'smp-1',
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Blind 1', protocolVersionId: pvId, createdAt: tiedTs,
    });
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-bl-2', projectId, recordId: rBlindOnly, stage: 'STAGE_2', mode: 'BLIND_AUDIT', sampleId: 'smp-1',
      decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Blind 2', protocolVersionId: pvId, createdAt: tiedTs,
    });
    const rDistinct = createS1IncludedRecord(container, projectId, pvId, 'Distinct Timestamps');
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-d-1', projectId, recordId: rDistinct, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Earlier', protocolVersionId: pvId, createdAt: '2026-11-23T10:00:00.000Z',
    });
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-d-2', projectId, recordId: rDistinct, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Later', protocolVersionId: pvId, createdAt: '2026-11-24T10:00:00.000Z',
    });

    const auditBefore = container.auditEvents.listByProject(projectId).length;
    const totalChangesBefore = (container.sqlite.prepare('SELECT total_changes() as c').get() as { c: number }).c;

    const res = await handleExportVerificationPack(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/verification-pack`, { method: 'POST' }),
      { containerOverride: container, exportsRootDir: tmpRoot }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      outputDir: string; files: string[]; tiebreakTiedCount: number; tiebreakDifferingCount: number;
    };
    expect(body.files).toEqual(['includes.json', 'includes.csv', 'decisions_since.json', 'decisions_since.csv', 'tiebreak_check.json']);
    expect(body.tiebreakTiedCount).toBe(4);
    expect(body.tiebreakDifferingCount).toBe(2);
    expect(fs.readdirSync(body.outputDir).sort()).toEqual([
      'decisions_since.csv', 'decisions_since.json', 'includes.csv', 'includes.json', 'tiebreak_check.json',
    ]);
    expect(container.auditEvents.listByProject(projectId).length).toBe(auditBefore);
    expect((container.sqlite.prepare('SELECT total_changes() as c').get() as { c: number }).c).toBe(totalChangesBefore);

    const doc = JSON.parse(fs.readFileSync(path.join(body.outputDir, 'tiebreak_check.json'), 'utf8')) as VerificationPackTiebreakCheckDocument;
    expect(doc.schema_version).toBe('m5.40.4-tiebreak-check-v1');
    expect(doc.tied_record_count).toBe(4);
    expect(doc.differing_status_count).toBe(2);
    expect(doc.records.find((r) => r.record_id === rHumanMatters)).toMatchObject({
      short_id: rHumanMatters.slice(-8),
      tied_human_decision_timestamps: [tiedTs],
      tied_stage_result_timestamps: [],
      status_differs: true,
      status_with_rowid_asc: { source: 'HUMAN', decision: 'EXCLUDE', primary_code: 'EC-6' },
      status_without_tiebreak: { source: 'HUMAN', decision: 'INCLUDE', primary_code: 'NONE' },
    });
    expect(doc.records.find((r) => r.record_id === rAiMatters)).toMatchObject({
      short_id: rAiMatters.slice(-8),
      tied_human_decision_timestamps: [],
      tied_stage_result_timestamps: [tiedTs],
      status_differs: true,
      status_with_rowid_asc: { source: 'AI', decision: 'EXCLUDE', primary_code: 'EC-5' },
      status_without_tiebreak: { source: 'AI', decision: 'INCLUDE', primary_code: 'NONE' },
    });
    expect(doc.records.find((r) => r.record_id === rHumanBenign)).toMatchObject({
      status_differs: false, status_with_rowid_asc: { source: 'HUMAN', decision: 'INCLUDE', primary_code: 'NONE' }, status_without_tiebreak: null,
    });
    expect(doc.records.find((r) => r.record_id === rAiOverridden)).toMatchObject({
      status_differs: false, status_with_rowid_asc: { source: 'HUMAN', decision: 'INCLUDE', primary_code: 'NONE' }, status_without_tiebreak: null,
    });
    expect(doc.records.map((r) => r.record_id)).not.toContain(rBlindOnly);
    expect(doc.records.map((r) => r.record_id)).not.toContain(rDistinct);
  });
});
