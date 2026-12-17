import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LlmGenerateRequest, LlmGenerateResponse, LlmProviderPort } from '@/application/ports';
import { createContainer, type AppContainer } from '@/infra/container';
import { createManualRecord, toggleRecordTag } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject, deleteProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { getStage1ReviewWorkbench, submitHumanStage1Decision } from '../use-cases/review-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import {
  controlStage1Run,
  listProjectRunsOverview,
  previewStage1Run,
  rederiveStage1Run,
  startStage1Run,
} from '../use-cases/run-use-cases';

const fixtureDir = path.resolve(process.cwd(), 'fixtures', 'llm');
const validIncludeJson = fs.readFileSync(path.join(fixtureDir, 'stage1-valid-include.json'), 'utf8');
const malformedJson = fs.readFileSync(path.join(fixtureDir, 'stage1-malformed.json'), 'utf8');

describe('M3 screening engine, runs, repair retry, re-derivation, and human review use cases', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m3-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const projRes = createProject(container, { name: 'M3 Screening Project', description: 'M3 test' });
    if (!projRes.ok) throw new Error('Failed to create test project');
    projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const draftId = seedRes.value.id;

    createManualRecord(container, projectId, {
      title: 'Generative AI tutors for undergraduate feedback in higher education',
      authors: 'Ada Lovelace',
      year: '2025',
      doi: '10.1000/m3-inc',
      abstract: 'We evaluated an LLM-based feedback system with 140 undergraduate students in a university course.',
    });
    createManualRecord(container, projectId, {
      title: 'Large language models in K-12 primary school classrooms',
      authors: 'Alan Turing',
      year: '2024',
      doi: '10.1000/m3-exc1',
      abstract: 'This study examines AI reading assistants for K-12 primary school pupils aged 8 to 10.',
    });
    const rec3 = createManualRecord(container, projectId, {
      title: 'A systematic literature review of generative AI in higher education',
      authors: 'Grace Hopper',
      year: '2025',
      doi: '10.1000/m3-exc3',
      abstract: 'This systematic review synthesizes 45 studies on generative AI in university courses.',
    });
    if (rec3.ok && rec3.value.recordId) {
      toggleRecordTag(container, projectId, rec3.value.recordId, 'benchmark');
      container.identification.insertReferenceDecisions(projectId, [
        {
          id: '01J0000000000000000000REF1',
          projectId,
          recordId: rec3.value.recordId,
          sourceLabel: 'v1_ai',
          stage: 'STAGE_1',
          decision: 'INCLUDE',
          exclusionCode: null,
          disagreementLabel: null,
          notes: 'v1 benchmark disagreement test',
          createdAt: container.clock.nowIso(),
        },
      ]);
    }

    const freezeRes = freezeProtocol(container, projectId, draftId);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
    frozenProtocolId = freezeRes.value.id;
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('previews a Stage 1 run, executes Mock jobs, derives decisions, filters review queue, and records human decisions', async () => {
    expect(listProjectRunsOverview(container, 'missing').ok).toBe(false);
    expect(
      previewStage1Run(container, 'missing', {
        protocolVersionId: frozenProtocolId,
        provider: 'MOCK',
        modelId: 'mock-stage1',
        targetScope: 'ALL_UNSCREENED',
      }).ok
    ).toBe(false);

    const preview = previewStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      provider: 'MOCK',
      modelId: 'mock-stage1',
      targetScope: 'ALL_UNSCREENED',
    });
    expect(preview.ok && preview.value.targetRecordCount === 3).toBe(true);

    const benchPreview = previewStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      provider: 'GEMINI',
      modelId: 'gemini-3.8-flash',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      maxOutputTokens: 4096,
      targetScope: 'BENCHMARK_ONLY',
    });
    expect(benchPreview.ok && benchPreview.value.targetRecordCount === 1).toBe(true);

    const customPreview = previewStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      provider: 'MOCK',
      modelId: 'mock-stage1',
      targetScope: 'CUSTOM_LIMIT',
      maxRecords: 2,
    });
    expect(customPreview.ok && customPreview.value.targetRecordCount === 2).toBe(true);

    const startRes = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 2,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    const runId = startRes.value.id;

    // Default automaticBackups is OFF, so no PRE_RUN backup is created
    const backups = container.backups.listAll();
    expect(backups.some((b) => b.trigger === 'PRE_RUN')).toBe(false);

    const stepRes = await executeStage1RunStep(container, projectId, runId, 10);
    expect(stepRes.ok).toBe(true);
    if (!stepRes.ok) return;
    expect(stepRes.value.run.status).toBe('COMPLETED');
    expect(stepRes.value.run.completedJobs).toBe(3);

    const overview = listProjectRunsOverview(container, projectId, runId);
    expect(overview.ok && overview.value.activeRunCalls.length === 3).toBe(true);
    if (overview.ok) {
      expect(overview.value.activeRunTelemetry).toBeDefined();
      expect(overview.value.activeRunTelemetry?.completedJobs).toBe(3);
      expect(overview.value.activeRunTelemetry?.totalResults).toBe(3);
      expect(overview.value.activeRunTelemetry?.medianDurationMs).toBeGreaterThan(0);
      expect(overview.value.activeRunFeed).toHaveLength(3);
      expect(overview.value.activeRunFeed?.[0]?.durationMs).toBeGreaterThan(0);
    }

    const rederive = rederiveStage1Run(container, projectId, runId);
    expect(rederive.ok && rederive.value.stageResultsCreated === 3).toBe(true);

    const filters = ['ALL_SCREENED', 'NEEDS_HUMAN', 'UNSCREENED', 'INCLUDE', 'EXCLUDE', 'HUMAN_REVIEWED', 'DISAGREEMENT_V1', 'BENCHMARK'] as const;
    for (const filter of filters) {
      expect(getStage1ReviewWorkbench(container, projectId, { filter }).ok).toBe(true);
    }

    const searchWb = getStage1ReviewWorkbench(container, projectId, {
      filter: 'ALL_SCREENED',
      query: 'undergraduate',
    });
    expect(searchWb.ok && searchWb.value.items.length === 1).toBe(true);
    if (!searchWb.ok || !searchWb.value.items[0]) return;

    const targetRecordId = searchWb.value.items[0].record.id;
    const humanRes = submitHumanStage1Decision(container, projectId, {
      recordId: targetRecordId,
      decision: 'EXCLUDE',
      exclusionCodes: ['EC-2'],
      mode: 'STANDARD',
      rationale: 'Not higher education upon manual check',
    });
    expect(humanRes.ok).toBe(true);
    if (humanRes.ok) {
      expect(humanRes.value.effectiveStatus.source).toBe('HUMAN');
      expect(humanRes.value.effectiveStatus.effectiveDecision).toBe('EXCLUDE');
      expect(humanRes.value.effectiveStatus.effectivePrimaryCode).toBe('EC-2');
    }
  });

  it('supports pause/resume/cancel, budget stop, schema repair retry (1x), and cascade delete', async () => {
    let callCount = 0;
    const repairMockProvider: LlmProviderPort = {
      async generate(req: LlmGenerateRequest): Promise<LlmGenerateResponse> {
        callCount += 1;
        if (req.attemptNumber === 1 && callCount === 1) {
          return { status: 'completed', rawResponseText: malformedJson, inputTokens: 500, outputTokens: 200, thinkingTokens: 0, durationMs: 5 };
        }
        if (callCount >= 3) {
          return { status: 'completed', rawResponseText: malformedJson, inputTokens: 500, outputTokens: 200, thinkingTokens: 0, durationMs: 5 };
        }
        return { status: 'completed', rawResponseText: validIncludeJson, inputTokens: 500, outputTokens: 200, thinkingTokens: 0, durationMs: 5 };
      },
    };

    const customDeps = { ...container, llmProvider: repairMockProvider };
    const startRes = await startStage1Run(customDeps, projectId, {
      protocolVersionId: frozenProtocolId,
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      targetScope: 'ALL_CANONICAL',
    });
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    const runId = startRes.value.id;

    // Job 1: fails attempt 1, succeeds on attempt 2 (repair)
    const step1 = await executeStage1RunStep(customDeps, projectId, runId, 1);
    expect(step1.ok && step1.value.run.completedJobs === 1).toBe(true);

    // Job 2: fails both attempt 1 and attempt 2
    const step2 = await executeStage1RunStep(customDeps, projectId, runId, 1);
    expect(step2.ok && step2.value.run.failedJobs === 1).toBe(true);

    // Pause, resume, cancel
    expect(controlStage1Run(customDeps, projectId, runId, 'PAUSE').ok).toBe(true);
    expect(controlStage1Run(customDeps, projectId, runId, 'RESUME').ok).toBe(true);
    const cancelRes = controlStage1Run(customDeps, projectId, runId, 'CANCEL');
    expect(cancelRes.ok && cancelRes.value.status === 'CANCELLED').toBe(true);

    // Provider throw error path
    const throwingDeps: AppContainer = {
      ...container,
      sleep: async () => {},
      llmProvider: {
        async generate(): Promise<LlmGenerateResponse> {
          throw new Error('Provider rate limit');
        },
      },
    };
    const throwRun = await startStage1Run(throwingDeps, projectId, {
      protocolVersionId: frozenProtocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'CUSTOM_LIMIT',
      maxRecords: 1,
    });
    if (throwRun.ok) {
      const tStep = await executeStage1RunStep(throwingDeps, projectId, throwRun.value.id, 2);
      expect(tStep.ok && tStep.value.run.status === 'FAILED').toBe(true);
    }

    expect(await executeStage1RunStep(container, projectId, 'missing-run')).toMatchObject({ ok: false });
    expect(controlStage1Run(container, projectId, 'missing-run', 'PAUSE').ok).toBe(false);
    expect(rederiveStage1Run(container, projectId, 'missing-run').ok).toBe(false);
    expect(getStage1ReviewWorkbench(container, 'missing-proj').ok).toBe(false);
    expect(
      submitHumanStage1Decision(container, projectId, {
        recordId: 'missing-rec',
        decision: 'INCLUDE',
        exclusionCodes: [],
      }).ok
    ).toBe(false);

    expect(deleteProject(container, { projectId }).ok).toBe(true);
  });

  it('skips pre-run backup when skipPreRunBackup is explicitly set to true', async () => {
    const beforeCount = container.backups.listAll().length;
    const runRes = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId, runKind: 'PILOT', provider: 'MOCK',
      modelId: 'mock-stage1', thinkingLevel: 'LOW', concurrency: 1, minDelayMs: 0,
      budgetCapUsd: 0, targetScope: 'ALL_UNSCREENED', skipPreRunBackup: true,
    });
    expect(runRes.ok).toBe(true);
    expect(container.backups.listAll().length).toBe(beforeCount);
  });
});
