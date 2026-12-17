import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LlmGenerateRequest, LlmGenerateResponse, LlmProviderPort } from '@/application/ports';
import { CodingUseCases as Stage4RunnerUseCases } from '@/application/use-cases/coding-use-cases';
import { attachManualFullText } from '@/application/use-cases/fulltext-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { getStage1ReviewWorkbench } from '@/application/use-cases/review-use-cases';
import { getLatestRunCallDetailForRecord } from '@/application/use-cases/run-call-detail-use-cases';
import { executeStage1RunStep } from '@/application/use-cases/run-executor-use-cases';
import { listProjectRunsOverview, startStage1Run } from '@/application/use-cases/run-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';

function insertHumanDecision(
  container: AppContainer,
  projectId: string,
  recordId: string,
  stage: 'STAGE_1' | 'STAGE_2'
) {
  container.screening.insertHumanDecision(projectId, {
    id: `hd-${stage}-${recordId}`,
    projectId,
    recordId,
    stage,
    mode: 'STANDARD',
    sampleId: null,
    decision: 'INCLUDE',
    primaryCode: 'NONE',
    allCodes: [],
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: `Human ${stage} include`,
    protocolVersionId: null,
    createdAt: container.clock.nowIso(),
  });
}

describe('M5.32 Stages 1-4 technical error handling, Feed, Telemetry, and Review', () => {
  let tempDir: string;
  let prevPdfRoot: string | undefined;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m532-s14-'));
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

  it('stores NOT_ASSESSED with null decision/QA and zero INVALID coding rows across Stages 1-4', async () => {
    const p = createProject(container, { name: 'Stages 1-4 Tech Errors', description: 'M5.32' });
    if (!p.ok) throw new Error('project failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');
    const projectId = p.value.id;
    const protocol = frozen.value;

    const titles = [
      'S1 Cutoff Study', 'S1 Timeout Study', 'S2 Oversized PDF Study', 'S2 Missing PDF Study',
      'S3 Oversized PDF Study', 'S4 Schema Fail Study', 'S4 Limit Study',
    ];
    const [recS1Cut, recS1Timeout, recS2Lim, recS2Miss, recS3Lim, recS4Schema, recS4Lim] = titles.map((title) => {
      const r = createManualRecord(container, projectId, { title, abstract: 'Abstract', year: '2025' });
      if (!r.ok || !r.value.recordId) throw new Error('record failed');
      return r.value.recordId;
    }) as [string, string, string, string, string, string, string];

    const samplePdf = await createSimpleTestPdf('Sample Paper', 'Empirical full text content.');
    for (const rid of [recS2Lim, recS2Miss, recS3Lim, recS4Schema, recS4Lim]) {
      const attached = await attachManualFullText(container, projectId, { recordId: rid, fileName: `${rid}.pdf`, rawContent: samplePdf });
      if (attached.ok) {
        container.fulltexts.insertFileCheckDecision(projectId, {
          id: `fcd-${rid}`, projectId, fileId: attached.value.file.id, action: 'CONFIRM',
          note: 'Confirmed synthetic fixture', actor: 'researcher', createdAt: container.clock.nowIso(),
        });
      }
      insertHumanDecision(container, projectId, rid, 'STAGE_1');
    }
    container.sqlite.prepare('UPDATE files SET size_bytes = 55000000 WHERE project_id = ? AND record_id = ?').run(projectId, recS2Lim);

    const s1Run = await startStage1Run(container, projectId, {
      protocolVersionId: protocol.id, stage: 'STAGE_1', runKind: 'PRODUCTION', targetScope: 'ALL_CANONICAL',
      provider: 'MOCK', modelId: 'mock-model', thinkingLevel: 'LOW', concurrency: 1, minDelayMs: 0, budgetCapUsd: 0, maxOutputTokens: 1000,
    });
    expect(s1Run.ok).toBe(true);
    if (!s1Run.ok) return;

    const s1Provider: LlmProviderPort = {
      generate: async (req: LlmGenerateRequest): Promise<LlmGenerateResponse> => (
        req.recordId === recS1Cut
          ? { status: 'incomplete', rawResponseText: '{"criteria":', inputTokens: 100, outputTokens: 1000, thinkingTokens: 0, finishReason: 'MAX_TOKENS', durationMs: 250 }
          : { status: 'error', errorCode: 'TIMEOUT', errorMessage: 'Upstream timeout exceeded', retryable: false, rawResponseText: '', inputTokens: 0, outputTokens: 0, thinkingTokens: 0, durationMs: 30000 }
      ),
    };
    await executeStage1RunStep({ ...container, llmProvider: s1Provider, sleep: async () => {} }, projectId, s1Run.value.id, 10);

    const cutSr = container.screening.listStageResultsByRun(projectId, s1Run.value.id).find((r) => r.recordId === recS1Cut);
    expect(cutSr?.outcomeStatus).toBe('NOT_ASSESSED');
    expect(cutSr?.errorCode).toBe('OUTPUT_TOKEN_CUTOFF');
    expect(cutSr?.decision).toBeNull();
    expect(cutSr?.allCodes).toEqual([]);
    expect((cutSr?.payload as { absent?: boolean }).absent).toBe(true);
    expect(container.screening.listStageResultsByRun(projectId, s1Run.value.id).find((r) => r.recordId === recS1Timeout)).toBeUndefined();
    expect(container.screening.listJobsByRun(projectId, s1Run.value.id).find((j) => j.recordId === recS1Timeout)?.lastErrorCode).toBe('LLM_TIMEOUT');

    const s2Run = await startStage1Run(container, projectId, {
      protocolVersionId: protocol.id, stage: 'STAGE_2', runKind: 'PRODUCTION', targetScope: 'ALL_CANONICAL',
      provider: 'MOCK', modelId: 'mock-model', thinkingLevel: 'LOW', concurrency: 1, minDelayMs: 0, budgetCapUsd: 0,
    });
    expect(s2Run.ok).toBe(true);
    if (!s2Run.ok) return;
    container.sqlite.prepare('UPDATE files SET relative_path = ? WHERE project_id = ? AND record_id = ?').run(`pdfs/${projectId}/missing-on-disk.pdf`, projectId, recS2Miss);
    await executeStage1RunStep(container, projectId, s2Run.value.id, 10);

    const s2LimSr = container.screening.listStageResultsByRun(projectId, s2Run.value.id).find((r) => r.recordId === recS2Lim);
    expect(s2LimSr?.outcomeStatus).toBe('NOT_ASSESSED');
    expect(s2LimSr?.errorCode).toBe('PDF_LIMIT_EXCEEDED');
    expect(s2LimSr?.decision).toBeNull();
    expect(s2LimSr?.primaryCode).toBeNull();
    const s2MissJob = container.screening.listJobsByRun(projectId, s2Run.value.id).find((j) => j.recordId === recS2Miss);
    expect(s2MissJob?.status).toBe('CANCELLED');
    expect(s2MissJob?.lastErrorCode).toBe('PDF_MISSING_ON_DISK');

    for (const rid of [recS3Lim, recS4Schema, recS4Lim]) insertHumanDecision(container, projectId, rid, 'STAGE_2');
    container.sqlite.prepare('UPDATE files SET size_bytes = 55000000 WHERE project_id = ? AND record_id IN (?, ?)').run(projectId, recS3Lim, recS4Lim);

    const s3Run = await startStage1Run(container, projectId, {
      protocolVersionId: protocol.id, stage: 'STAGE_3', runKind: 'PRODUCTION', targetScope: 'ALL_CANONICAL',
      provider: 'MOCK', modelId: 'mock-model', thinkingLevel: 'LOW', concurrency: 1, minDelayMs: 0, budgetCapUsd: 0,
    });
    expect(s3Run.ok).toBe(true);
    if (!s3Run.ok) return;
    await executeStage1RunStep(container, projectId, s3Run.value.id, 10);
    const s3LimSr = container.screening.listStageResultsByRun(projectId, s3Run.value.id).find((r) => r.recordId === recS3Lim);
    expect(s3LimSr?.outcomeStatus).toBe('NOT_ASSESSED');
    expect(s3LimSr?.errorCode).toBe('PDF_LIMIT_EXCEEDED');
    expect(s3LimSr?.qaTotal).toBeNull();
    expect(s3LimSr?.qaBand).toBeNull();

    const s4Run = await startStage1Run(container, projectId, {
      protocolVersionId: protocol.id, stage: 'STAGE_4', runKind: 'PRODUCTION', targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK', modelId: 'mock-stage4', thinkingLevel: 'HIGH', concurrency: 1, minDelayMs: 0, budgetCapUsd: 0,
    });
    expect(s4Run.ok).toBe(true);
    if (!s4Run.ok) return;
    const brokenProvider: LlmProviderPort = {
      generate: async (): Promise<LlmGenerateResponse> => ({
        status: 'completed', rawResponseText: '{"broken": true}', inputTokens: 200, outputTokens: 20, thinkingTokens: 0, durationMs: 100,
      }),
    };
    await executeStage1RunStep({ ...container, llmProvider: brokenProvider }, projectId, s4Run.value.id, 10);

    expect(container.coding.getCurrentByRecordId(projectId, recS4Schema)).toBeNull();
    expect(container.coding.getCurrentByRecordId(projectId, recS4Lim)).toBeNull();
    expect(container.screening.listJobsByRun(projectId, s4Run.value.id).find((j) => j.recordId === recS4Schema)?.lastErrorCode).toBe('SCHEMA_VALIDATION_FAILED');

    const legacyS4 = await new Stage4RunnerUseCases(container).executeStage4Run({
      projectId, protocolVersionId: protocol.id, provider: 'MOCK', modelId: 'mock', thinkingLevel: 'HIGH', recordIds: [recS4Lim],
    });
    expect(legacyS4.errorCount).toBe(1);
    expect(container.coding.getCurrentByRecordId(projectId, recS4Lim)).toBeNull();
    expect(container.auditEvents.listByProject(projectId).some((e) => e.eventType === 'STAGE4_PDF_LIMIT_EXCEEDED' && e.entityId === recS4Lim)).toBe(true);

    const s2Overview = listProjectRunsOverview(container, projectId, s2Run.value.id);
    expect(s2Overview.ok).toBe(true);
    if (s2Overview.ok) {
      expect(s2Overview.value.activeRunTelemetry?.notAssessedCount).toBe(1);
      expect(s2Overview.value.activeRunTelemetry?.excludeCount).toBe(0);
    }
    const s2Feed = container.screening.listRecentRunFeedItems!(projectId, s2Run.value.id, { filter: 'NOT_ASSESSED' });
    expect(s2Feed.map((f) => f.recordId)).toEqual([recS2Lim]);
    expect(s2Feed[0]?.decision).toBeNull();
    expect(s2Feed[0]?.outcomeStatus).toBe('NOT_ASSESSED');

    const s4Feed = container.screening.listRecentRunFeedItems!(projectId, s4Run.value.id, { filter: 'NOT_ASSESSED' });
    expect(s4Feed).toHaveLength(3);
    expect(s4Feed.every((f) => f.outcomeStatus === 'NOT_ASSESSED' && f.decision === null && f.codingStatus === 'NOT_ASSESSED')).toBe(true);

    const s4Detail = getLatestRunCallDetailForRecord(container, projectId, s4Run.value.id, recS4Schema);
    expect(s4Detail.ok).toBe(true);
    if (s4Detail.ok) {
      expect(s4Detail.value.decision).toBeNull();
      expect(s4Detail.value.outcomeStatus).toBe('NOT_ASSESSED');
      expect(s4Detail.value.codingStatus).toBe('NOT_ASSESSED');
    }

    const s2Review = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_2', protocolVersionId: protocol.id, filter: 'NEEDS_HUMAN' });
    expect(s2Review.ok).toBe(true);
    if (s2Review.ok) {
      expect(s2Review.value.counts.excludedCount).toBe(0);
      const item = s2Review.value.items.find((i) => i.record.id === recS2Lim);
      expect(item?.status.outcomeStatus).toBe('NOT_ASSESSED');
      expect(item?.status.errorCode).toBe('PDF_LIMIT_EXCEEDED');
      expect(item?.status.effectiveDecision).toBeNull();
    }

    const s3Review = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_3', protocolVersionId: protocol.id });
    expect(s3Review.ok).toBe(true);
    if (s3Review.ok) {
      const item = s3Review.value.items.find((i) => i.record.id === recS3Lim);
      expect(item?.status.outcomeStatus).toBe('NOT_ASSESSED');
      expect(item?.status.effectiveQaTotal).toBeNull();
      expect(item?.status.effectiveQaBand).toBeNull();
    }
  });
});
