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
  updateProtocolDraft,
} from '../use-cases/protocol-use-cases';
import { getPreFreezeSummary } from '../use-cases/protocol-lineage-use-cases';
import { previewStage1Run } from '../use-cases/run-preview-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { getModelVsHumanReport, generateModelVsHumanCsv } from '../use-cases/validation-model-vs-human-use-cases';
import { insertTestRecords, createRunAndJobs, insertTestResult } from './m5-1-test-helpers';
import type { ExclusionCode } from '@/domain/screening/types';

function unwrap<T>(res: { ok: boolean; value?: T; error?: unknown }): T {
  if (!res.ok || res.value === undefined) {
    throw new Error(`Unwrap failed: ${JSON.stringify(res)}`);
  }
  return res.value;
}

describe('M5.12 Stage Inheritance Integration & Pilot Re-run Tests', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m512-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('enforces Mandate 1: legacy v1.0.0 and v1.1.0 have no parent and all stages own', async () => {
    const project = unwrap(createProject(container, { name: 'Legacy Invariant Project' }));
    const seed = unwrap(seedProtocolFromDocs(container, project.id));
    const v100 = unwrap(freezeProtocol(container, project.id, seed.id));
    expect(v100.semver).toBe('1.0.0');
    expect(v100.parentVersionId).toBeNull();
    expect(v100.stageInheritance?.STAGE_1.status).toBe('own');
    expect(v100.stageInheritance?.STAGE_2.status).toBe('own');

    const draft = unwrap(createDraftFromParent(container, project.id, v100.id, {
      bumpKind: 'minor',
      changeNote: 'Creating legacy v1.1.0',
    }));
    const v110 = unwrap(freezeProtocol(container, project.id, draft.id));
    expect(v110.semver).toBe('1.1.0');
    expect(v110.parentVersionId).toBeNull();
    expect(v110.stageInheritance?.STAGE_1.status).toBe('own');
    expect(v110.stageInheritance?.STAGE_2.status).toBe('own');
    expect(v110.stageInheritance?.STAGE_3.status).toBe('own');
    expect(v110.stageInheritance?.STAGE_4.status).toBe('own');
  });

  it('creates v1.2.0 inheriting Stage 1, blocks Stage 1 runs, and verifies PRISMA', async () => {
    const project = unwrap(createProject(container, { name: 'Lineage Project' }));
    const seed = unwrap(seedProtocolFromDocs(container, project.id));
    const v100 = unwrap(freezeProtocol(container, project.id, seed.id));

    const draft110 = unwrap(createDraftFromParent(container, project.id, v100.id, { bumpKind: 'minor', changeNote: 'Freeze v1.1.0' }));
    const v110 = unwrap(freezeProtocol(container, project.id, draft110.id));

    const recordIds = Array.from({ length: 10 }, (_, i) => `rec-${String(i).padStart(3, '0')}`);
    insertTestRecords(container, project.id, recordIds.map((id) => ({ id, title: `Paper ${id}` })));

    createRunAndJobs(container, project.id, 'run-s1-prod', v110.id, 'PRODUCTION', recordIds, '2026-10-31T10:05:00.000Z');
    for (const rid of recordIds) {
      insertTestResult(container, project.id, {
        id: `res-s1-${rid}`, runId: 'run-s1-prod', recordId: rid,
        decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso: '2026-10-31T10:06:00.000Z',
      });
    }

    const draft = unwrap(createDraftFromParent(container, project.id, v110.id, { bumpKind: 'minor', changeNote: 'Stage 2 prompt revision' }));

    const updateRes = updateProtocolDraft(container, project.id, draft.id, {
      prompts: {
        ...draft.prompts,
        stage2: {
          systemPrompt: `${v110.prompts.stage2.systemPrompt}\nAdded extra exclusion guidance for full text.`,
          userPrompt: v110.prompts.stage2.userPrompt,
        },
      },
    });
    expect(updateRes.ok).toBe(true);

    const summary = getPreFreezeSummary(container.protocols, project.id, draft.id);
    expect(summary?.parentSemver).toBe('1.1.0');
    expect(summary?.stages.find((s) => s.stage === 'STAGE_1')?.status).toBe('inherited');
    expect(summary?.stages.find((s) => s.stage === 'STAGE_2')?.status).toBe('own');
    expect(summary?.stages.find((s) => s.stage === 'STAGE_2')?.changes).toContain('system prompt');
    expect(summary?.stages.find((s) => s.stage === 'STAGE_3')?.status).toBe('inherited');
    expect(summary?.stages.find((s) => s.stage === 'STAGE_4')?.status).toBe('inherited');

    const v120 = unwrap(freezeProtocol(container, project.id, draft.id));
    expect(v120.semver).toBe('1.2.0');
    expect(v120.parentVersionId).toBe(v110.id);
    expect(v120.stageInheritance?.STAGE_1.status).toBe('inherited');
    expect(v120.stageInheritance?.STAGE_2.status).toBe('own');
    expect(v120.stageInheritance?.STAGE_3.status).toBe('inherited');
    expect(v120.stageInheritance?.STAGE_4.status).toBe('inherited');

    const previewS1 = previewStage1Run(container, project.id, {
      protocolVersionId: v120.id, stage: 'STAGE_1', provider: 'MOCK', modelId: 'mock-stage1', targetScope: 'ALL_UNSCREENED',
    });
    expect(previewS1.ok).toBe(false);
    if (!previewS1.ok) {
      expect(previewS1.error).toContain('Stage 1 is inherited from v1.1.0. Start Stage 1 runs on v1.1.0.');
    }

    const startS1 = await startStage1Run(container, project.id, {
      protocolVersionId: v120.id, stage: 'STAGE_1', runKind: 'PRODUCTION', provider: 'MOCK',
      modelId: 'mock-stage1', thinkingLevel: 'LOW', concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, targetScope: 'ALL_UNSCREENED',
    });
    expect(startS1.ok).toBe(false);
    if (!startS1.ok) {
      expect(startS1.error).toContain('Stage 1 is inherited from v1.1.0. Start Stage 1 runs on v1.1.0.');
    }

    const previewS2 = previewStage1Run(container, project.id, {
      protocolVersionId: v120.id, stage: 'STAGE_2', provider: 'MOCK', modelId: 'mock-stage2', targetScope: 'ALL_CANONICAL',
    });
    expect(previewS2.ok).toBe(true);

    const prisma = unwrap(getPrismaFlowDiagram(container, project.id, v120.id));
    expect(prisma.metrics.stageSources?.stage1).toBe('1.1.0');
    expect(prisma.metrics.stageSources?.stage2).toBe('1.2.0');
    expect(prisma.metrics.stage1Screened).toBe(10);
    expect(prisma.metrics.uncountedProtocolRuns).toBeUndefined();
  });

  it('computes Model vs Human comparison matrix and CSV export correctly', async () => {
    const project = unwrap(createProject(container, { name: 'MvH Project' }));
    const seed = unwrap(seedProtocolFromDocs(container, project.id));
    const pv = unwrap(freezeProtocol(container, project.id, seed.id));

    const recs = [
      { id: 'rec-001', title: 'Paper 1' },
      { id: 'rec-002', title: 'Paper 2' },
      { id: 'rec-003', title: 'Paper 3' },
      { id: 'rec-004', title: 'Paper 4' },
    ];
    insertTestRecords(container, project.id, recs);
    createRunAndJobs(container, project.id, 'run-mvh', pv.id, 'PILOT', recs.map((r) => r.id), '2026-10-31T12:05:00.000Z');

    insertTestResult(container, project.id, {
      id: 'res-mvh-1', runId: 'run-mvh', recordId: 'rec-001', decision: 'INCLUDE', primaryCode: null, allCodes: [], nowIso: '2026-10-31T12:06:00.000Z',
    });
    insertTestResult(container, project.id, {
      id: 'res-mvh-2', runId: 'run-mvh', recordId: 'rec-002', decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], nowIso: '2026-10-31T12:06:00.000Z',
    });
    insertTestResult(container, project.id, {
      id: 'res-mvh-3', runId: 'run-mvh', recordId: 'rec-003', decision: 'EXCLUDE', primaryCode: 'EC-2', allCodes: ['EC-2'], nowIso: '2026-10-31T12:06:00.000Z',
    });

    const callId4 = 'call-res-mvh-4';
    container.screening.insertLlmCall(project.id, {
      id: callId4, projectId: project.id, runId: 'run-mvh', jobId: 'job-run-mvh-rec-004', recordId: 'rec-004',
      provider: 'MOCK', attemptNumber: 1, modelId: 'mock-model', thinkingLevel: 'MINIMAL', status: 'completed',
      errorCode: null, errorMessage: null, interactionId: null, serviceTier: null, temperature: null, maxOutputTokens: null,
      inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: 'h', rawResponseText: '{}', rawRequestJson: '{}',
      inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0, usageJson: '{}', costUsd: 0, warning: null,
      durationMs: 10, sdkVersion: null, createdAt: '2026-10-31T12:06:00.000Z',
    });
    container.screening.insertStageResult(project.id, {
      id: 'res-mvh-4', projectId: project.id, stage: 'STAGE_1', runId: 'run-mvh', llmCallId: callId4, recordId: 'rec-004',
      decision: null, primaryCode: null, allCodes: [], derived: { decision: null, primaryCode: 'NONE', allCodes: [], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
      qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [], payload: {}, createdAt: '2026-10-31T12:06:00.000Z',
    });

    const addHd = (id: string, rid: string, dec: 'INCLUDE' | 'EXCLUDE', code: ExclusionCode | null) =>
      container.screening.insertHumanDecision(project.id, {
        id, projectId: project.id, recordId: rid, stage: 'STAGE_1', protocolVersionId: pv.id, mode: 'STANDARD',
        decision: dec, primaryCode: code, allCodes: code ? [code] : [], qaScoresJson: '{}', qaTotal: null, qaBand: null,
        rationale: 'Reviewer rationale', sampleId: null, createdAt: '2026-10-31T12:10:00.000Z',
      });
    addHd('hd-1', 'rec-001', 'INCLUDE', null);
    addHd('hd-2', 'rec-002', 'EXCLUDE', 'EC-1' as ExclusionCode);
    addHd('hd-3', 'rec-003', 'INCLUDE', null);

    const r = unwrap(getModelVsHumanReport(container, project.id, 'run-mvh'));
    expect(r.totalRecordsInRun).toBe(4);
    expect(r.withHumanDecisionCount).toBe(3);
    expect(r.withoutHumanDecisionCount).toBe(1);
    expect(r.noModelDecisionCount).toBe(1);
    expect(r.evaluatedCount).toBe(3);
    expect(r.agreementCount).toBe(2);
    expect(r.disagreementCount).toBe(1);
    expect(r.jointExclusionsCount).toBe(1);
    expect(r.matchingPrimaryCodeCount).toBe(1);
    expect(r.primaryCodeAgreementRate).toBe(1.0);

    const csv = generateModelVsHumanCsv(r);
    expect(csv).toContain('Record ID,Title,Year,DOI,Model Decision,Model Primary Code,Human Decision,Human Primary Code,Human Protocol Version,Status');
    expect(csv).toContain('rec-001,Paper 1,2024,10.1000/rec-001,INCLUDE,,INCLUDE,,1.0.0,AGREEMENT');
    expect(csv).toContain('rec-002,Paper 2,2024,10.1000/rec-002,EXCLUDE,EC-1,EXCLUDE,EC-1,1.0.0,AGREEMENT');
    expect(csv).toContain('rec-003,Paper 3,2024,10.1000/rec-003,EXCLUDE,EC-2,INCLUDE,,1.0.0,DISAGREEMENT');
    expect(csv).toContain('rec-004,Paper 4,2024,10.1000/rec-004,NONE,,NONE,,,NO_MODEL_DECISION');
  });
});
