import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import {
  seedProtocolFromDocs,
  freezeProtocol,
  createDraftFromParent,
} from '../use-cases/protocol-use-cases';
import { getPreFreezeSummary } from '../use-cases/protocol-lineage-use-cases';
import { getStage1ReviewWorkbench } from '../use-cases/review-use-cases';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { insertTestRecords } from './m5-1-test-helpers';
import type { ExclusionCode, RunKind } from '@/domain/screening/types';

function unwrap<T>(res: { ok: boolean; value?: T; error?: unknown }): T {
  if (!res.ok || res.value === undefined) {
    throw new Error(`Unwrap failed: ${JSON.stringify(res)}`);
  }
  return res.value;
}

function insertStageRunAndJobs(
  container: AppContainer, projectId: string, runId: string,
  protocolVersionId: string, stage: 'STAGE_1' | 'STAGE_2', runKind: RunKind,
  recordIds: readonly string[], nowIso: string
) {
  const run = {
    id: runId, projectId, protocolVersionId, stage, runKind,
    provider: 'MOCK' as const, modelId: 'mock-model', thinkingLevel: 'MINIMAL' as const,
    temperature: null, serviceTier: null, maxOutputTokens: null, concurrency: 1, minDelayMs: 0,
    budgetCapUsd: 10, spentUsd: 0, status: 'COMPLETED' as const,
    totalJobs: recordIds.length, completedJobs: recordIds.length, failedJobs: 0,
    promptSha256: 'p1', schemaSha256: 's1', modelDataSha256: null, pdfTokensPerPage: null,
    startedAt: nowIso, finishedAt: nowIso, createdAt: nowIso,
  };
  const jobs = recordIds.map((recId) => ({
    id: `job-${runId}-${recId}`, projectId, runId, recordId: recId, status: 'SUCCEEDED' as const,
    attempts: 1, lastError: null, claimedBy: null, claimedAt: null, createdAt: nowIso, updatedAt: nowIso,
  }));
  container.screening.insertRunWithJobs(projectId, run, jobs);
}

function insertStageTestResult(
  container: AppContainer, projectId: string,
  params: {
    id: string; runId: string; recordId: string; stage: 'STAGE_1' | 'STAGE_2';
    decision: 'INCLUDE' | 'EXCLUDE'; primaryCode: ExclusionCode | null;
    allCodes: readonly ExclusionCode[]; nowIso: string;
  }
) {
  const callId = `call-${params.id}`;
  container.screening.insertLlmCall(projectId, {
    id: callId, projectId, runId: params.runId, jobId: `job-${params.runId}-${params.recordId}`,
    recordId: params.recordId, provider: 'MOCK', attemptNumber: 1, modelId: 'mock-model',
    thinkingLevel: 'MINIMAL', status: 'completed', errorCode: null, errorMessage: null,
    interactionId: null, serviceTier: null, temperature: null, maxOutputTokens: null,
    inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: 'h',
    rawResponseText: '{}', rawRequestJson: '{}', inputTokens: 10, outputTokens: 10,
    thinkingTokens: 0, cachedTokens: 0, usageJson: '{}', costUsd: 0, warning: null,
    durationMs: 10, sdkVersion: null, createdAt: params.nowIso,
  });

  const isExclude = params.decision === 'EXCLUDE';
  container.screening.insertStageResult(projectId, {
    id: params.id, projectId, stage: params.stage, runId: params.runId, llmCallId: callId,
    recordId: params.recordId, decision: params.decision, primaryCode: params.primaryCode,
    allCodes: params.allCodes,
    derived: {
      decision: params.decision, primaryCode: params.primaryCode ?? 'NONE', allCodes: params.allCodes,
      needsHuman: false, needsHumanReasons: [], quoteChecks: [],
    },
    qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [],
    payload: {
      criteria: {
        EC1: { reasoning: 'EC1 eval', status: isExclude ? 'VIOLATED' : 'NOT_VIOLATED', quote: 'q' },
        EC2: { reasoning: 'EC2 eval', status: 'NOT_VIOLATED', quote: 'q' },
      },
    },
    createdAt: params.nowIso,
  });
}

describe('M5.12 Mandates 1 & 2 Verification', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m512-m12-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('verifies Mandate 1: after migration and lazy backfill, v1.1.0 Stage 1/2 counts, Review queue and PRISMA are identical and do not collapse to v1.0.0', async () => {
    const project = unwrap(createProject(container, { name: 'Mandate 1 Invariance' }));
    const seed = unwrap(seedProtocolFromDocs(container, project.id));
    const v100 = unwrap(freezeProtocol(container, project.id, seed.id));

    const draft110 = unwrap(
      createDraftFromParent(container, project.id, v100.id, {
        bumpKind: 'minor',
        changeNote: 'Legacy v1.1.0 freeze',
      })
    );
    const v110 = unwrap(freezeProtocol(container, project.id, draft110.id));

    expect(v110.parentVersionId).toBeNull();
    expect(v110.stageInheritance?.STAGE_1.status).toBe('own');
    expect(v110.stageInheritance?.STAGE_2.status).toBe('own');

    const recordIds = Array.from({ length: 10 }, (_, i) => `rec-${String(i).padStart(3, '0')}`);
    insertTestRecords(container, project.id, recordIds.map((id) => ({ id, title: `Study ${id}` })));

    for (const rid of recordIds.slice(0, 5)) {
      container.fulltexts.insertFileWithTextsAndEvent(
        project.id,
        {
          id: `file-${rid}`, projectId: project.id, recordId: rid,
          relativePath: `pdfs/${project.id}/${rid}.pdf`, fileName: `${rid}.pdf`,
          fileSha256: `sha-${rid}`, sizeBytes: 50000, pageCount: 10,
          matchedBy: 'MANUAL', createdAt: '2026-10-31T10:00:00.000Z',
        },
        [],
        {
          id: `ev-${rid}`, projectId: project.id, recordId: rid, status: 'RETRIEVED',
          source: 'MANUAL', notRetrievedReason: null, fileId: `file-${rid}`,
          detailJson: '{}', createdAt: '2026-10-31T10:00:00.000Z',
        }
      );
    }

    insertStageRunAndJobs(container, project.id, 'run-v110-s1', v110.id, 'STAGE_1', 'PRODUCTION', recordIds, '2026-10-31T10:00:00.000Z');
    for (const rid of recordIds) {
      insertStageTestResult(container, project.id, {
        id: `res-s1-${rid}`, runId: 'run-v110-s1', recordId: rid, stage: 'STAGE_1',
        decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso: '2026-10-31T10:05:00.000Z',
      });
    }

    insertStageRunAndJobs(container, project.id, 'run-v110-s2-pilot', v110.id, 'STAGE_2', 'PILOT', recordIds.slice(0, 5), '2026-10-31T10:10:00.000Z');
    for (const rid of recordIds.slice(0, 5)) {
      insertStageTestResult(container, project.id, {
        id: `res-s2-${rid}`, runId: 'run-v110-s2-pilot', recordId: rid, stage: 'STAGE_2',
        decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso: '2026-10-31T10:15:00.000Z',
      });
    }

    const wbS1 = unwrap(getStage1ReviewWorkbench(container, project.id, { protocolVersionId: v110.id, stage: 'STAGE_1' }));
    expect(wbS1.counts.screenedCount).toBe(10);
    expect(wbS1.items.length).toBe(10);

    const wbS2 = unwrap(getStage1ReviewWorkbench(container, project.id, { protocolVersionId: v110.id, stage: 'STAGE_2' }));
    expect(wbS2.counts.screenedCount).toBe(5);
    expect(wbS2.items.length).toBe(5);

    const prisma110 = unwrap(getPrismaFlowDiagram(container, project.id, v110.id));
    expect(prisma110.metrics.stage1Screened).toBe(10);
    expect(prisma110.metrics.fulltextReportsAssessed).toBe(5);
    expect(prisma110.metrics.stageSources?.stage1).toBe('1.1.0');
    expect(prisma110.metrics.stageSources?.stage2).toBe('1.1.0');

    const prisma100 = unwrap(getPrismaFlowDiagram(container, project.id, v100.id));
    expect(prisma100.metrics.stage1Screened).toBe(0);
    expect(prisma100.metrics.fulltextReportsAssessed).toBe(0);
  });

  it('verifies Mandate 2: changing project live stage settings after freeze leaves frozen version fingerprints and inheritance untouched', async () => {
    const project = unwrap(createProject(container, { name: 'Mandate 2 Invariance' }));
    const seed = unwrap(seedProtocolFromDocs(container, project.id));
    const v100 = unwrap(freezeProtocol(container, project.id, seed.id));

    const draft110 = unwrap(
      createDraftFromParent(container, project.id, v100.id, {
        bumpKind: 'minor',
        changeNote: 'Baseline v1.1.0',
      })
    );
    const v110 = unwrap(freezeProtocol(container, project.id, draft110.id));

    const origFpS1 = v110.stageFingerprints?.STAGE_1;
    const origFpS2 = v110.stageFingerprints?.STAGE_2;
    expect(origFpS1).toBeDefined();
    expect(origFpS2).toBeDefined();

    container.screening.saveProjectStageSettings(project.id, 'STAGE_1', {
      modelId: 'mutated-stage1-gemini', serviceTier: 'flex', thinkingLevel: 'HIGH', maxOutputTokens: 8192,
    });
    container.screening.saveProjectStageSettings(project.id, 'STAGES_2_4', {
      modelId: 'mutated-stage2-gemini', serviceTier: 'flex', thinkingLevel: 'HIGH', maxOutputTokens: 8192,
    });

    const reloadedV110 = container.protocols.findById(project.id, v110.id);
    expect(reloadedV110?.stageFingerprints?.STAGE_1).toBe(origFpS1);
    expect(reloadedV110?.stageFingerprints?.STAGE_2).toBe(origFpS2);
    expect(reloadedV110?.stageInheritance?.STAGE_1.status).toBe('own');
    expect(reloadedV110?.stageInheritance?.STAGE_2.status).toBe('own');

    const draft120 = unwrap(
      createDraftFromParent(container, project.id, v110.id, {
        bumpKind: 'minor', changeNote: 'Child from frozen snapshot',
      })
    );

    const summary = getPreFreezeSummary(container.protocols, project.id, draft120.id);
    expect(summary?.stages.find((s) => s.stage === 'STAGE_1')?.status).toBe('inherited');
    expect(summary?.stages.find((s) => s.stage === 'STAGE_2')?.status).toBe('inherited');

    const v120 = unwrap(freezeProtocol(container, project.id, draft120.id));
    expect(v120.stageFingerprints?.STAGE_1).toBe(origFpS1);
    expect(v120.stageFingerprints?.STAGE_2).toBe(origFpS2);
    expect(v120.stageInheritance?.STAGE_1.status).toBe('inherited');
    expect(v120.stageInheritance?.STAGE_2.status).toBe('inherited');
  });
});
