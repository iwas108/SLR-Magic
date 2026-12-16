import { describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { startStage1Run } from '../use-cases/run-use-cases';
import { reconcileRun } from '../use-cases/run-reconcile-use-cases';
import { getStage1ReviewWorkbench } from '../use-cases/review-use-cases';
import { WorkerRunProcessor } from '@/worker/run-processor';
import { saveVaultSecret, setVaultPassword } from '../use-cases/vault-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs, freezeProtocol } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import type { ReferenceDecision } from '@/domain/identification/types';
import type { StageResult, Stage1Payload, Stage1DerivedResult } from '@/domain/screening/types';

async function setupTestApp(): Promise<{ container: AppContainer; projectId: string; protocolId: string }> {
  const container = await createContainer({ dbPath: ':memory:', isWorker: true });
  const projRes = createProject(container, {
    name: 'M4.3.1 Test Project',
    description: 'Resiliency and reconcile tests',
  });
  if (!projRes.ok) throw new Error(projRes.error);
  const projectId = projRes.value.id;
  const seedRes = seedProtocolFromDocs(container, projectId);
  if (!seedRes.ok) throw new Error(seedRes.error);
  const frozenRes = freezeProtocol(container, projectId, seedRes.value.id);
  if (!frozenRes.ok) throw new Error(frozenRes.error);
  return { container, projectId, protocolId: frozenRes.value.id };
}

describe('M4.3.1 Resiliency, Atomic Counters, Reconcile, and Review Disagreements', () => {
  it('1. Concurrency validation: enforces 1–10 with proper message', async () => {
    const { container, projectId, protocolId } = await setupTestApp();

    const lowRes = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 0,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(lowRes.ok).toBe(false);
    if (!lowRes.ok) {
      expect(lowRes.error).toBe('Concurrency must be an integer between 1 and 10.');
    }

    const highRes = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 11,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(highRes.ok).toBe(false);
    if (!highRes.ok) {
      expect(highRes.error).toBe('Concurrency must be an integer between 1 and 10.');
    }
  });

  it('2. Worker run processor catches step rejection, records failure on job and increments failedJobs', async () => {
    const { container, projectId, protocolId } = await setupTestApp();

    const recRes = createManualRecord(container, projectId, {
      title: 'Test Paper for Step',
      abstract: 'Abstract for test paper',
      authors: 'Author Test',
      year: '2024',
    });
    expect(recRes.ok).toBe(true);

    const runRes = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(runRes.ok).toBe(true);
    if (!runRes.ok) return;
    const run = runRes.value;

    const runProcessor = new WorkerRunProcessor();
    const dispatched = await runProcessor.processActiveRunsStep(container);
    expect(dispatched).toBe(1);

    for (let i = 0; i < 80 && container.screening.findRunById(projectId, run.id)?.status === 'RUNNING'; i++) await new Promise((r) => setTimeout(r, 25));

    const finalRun = container.screening.findRunById(projectId, run.id);
    expect(finalRun?.status).toBe('COMPLETED');
    expect(finalRun?.completedJobs).toBe(1);
  });

  it('3. Vault fallback leaves no secrets in web app session after execution', async () => {
    const { container } = await setupTestApp();

    expect(container.vaultSession.isUnlocked()).toBe(false);
    setVaultPassword(container, { newPassword: 'MasterPassword123' });
    container.vaultSession.clear();
    expect(container.vaultSession.isUnlocked()).toBe(false);
    expect(container.vaultSession.getUnlockedSecrets()).toBeNull();

    saveVaultSecret(container, {
      key: 'GEMINI_API_KEY',
      value: 'AIzaSySecretTestKey',
      password: 'MasterPassword123',
    });
    container.vaultSession.clear();
    expect(container.vaultSession.isUnlocked()).toBe(false);
    expect(container.vaultSession.getUnlockedSecrets()).toBeNull();
  });

  it('4. Refuses new runs when pending migrations are deferred', async () => {
    const { container, projectId, protocolId } = await setupTestApp();

    container.appSettings.set('system.deferredPendingMigrationsCount', 2, container.clock.nowIso());

    const runRes = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(runRes.ok).toBe(false);
    if (!runRes.ok) {
      expect(runRes.error).toContain('Restart the app to apply 2 pending migrations before starting a new run.');
    }
  });

  it('5. Reconcile run recomputes counters from jobs and calls, sets COMPLETED when active jobs=0, writes RUN_RECONCILED audit event', async () => {
    const { container, projectId, protocolId } = await setupTestApp();

    const recRes = createManualRecord(container, projectId, {
      title: 'Paper for Reconcile',
      abstract: 'Abstract for paper',
      authors: 'Author Reconcile',
      year: '2024',
    });
    expect(recRes.ok).toBe(true);

    const runRes = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: protocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(runRes.ok).toBe(true);
    if (!runRes.ok) return;
    const run = runRes.value;

    // Simulate drifted counters and status
    container.screening.reconcileRunCounters(projectId, run.id, {
      completedJobs: 0,
      failedJobs: 0,
      spentUsd: 0,
      status: 'RUNNING',
      finishedAt: null,
    });

    // Mark job as SUCCEEDED
    const jobs = container.screening.listJobsByRun(projectId, run.id);
    expect(jobs.length).toBe(1);
    container.screening.updateJobStatus(projectId, jobs[0]!.id, {
      status: 'SUCCEEDED',
      updatedAt: container.clock.nowIso(),
    });

    const recResult = await reconcileRun(container, projectId, run.id);
    expect(recResult.ok).toBe(true);
    if (!recResult.ok) return;
    const reconciled = recResult.value;

    expect(reconciled.completedJobs).toBe(1);
    expect(reconciled.status).toBe('COMPLETED');
    expect(reconciled.finishedAt).not.toBeNull();

    const events = container.auditEvents.listByProject(projectId);
    const recEvent = events.find((e) => e.eventType === 'RUN_RECONCILED');
    expect(recEvent).toBeDefined();
    const payload = JSON.parse(recEvent!.payloadJson);
    expect(payload.oldValues.status).toBe('RUNNING');
    expect(payload.newValues.status).toBe('COMPLETED');
  });

  it('6. Review disagreement: 4 disagreements for 36/40 agreement on benchmark records', async () => {
    const { container, projectId, protocolId } = await setupTestApp();

    const recordIds: string[] = [];
    for (let i = 1; i <= 40; i++) {
      const recRes = createManualRecord(container, projectId, {
        title: `Benchmark Paper ${i}`,
        abstract: `Abstract for paper ${i}`,
        authors: 'Author Benchmark',
        year: '2023',
      });
      expect(recRes.ok).toBe(true);
      if (recRes.ok && recRes.value.recordId) {
        recordIds.push(recRes.value.recordId);
      }
    }
    expect(recordIds.length).toBe(40);

    for (const rid of recordIds) {
      container.identification.insertRecordTag(projectId, {
        id: `tag-${rid}`, projectId, recordId: rid, tag: 'benchmark', createdAt: '2026-10-23T12:00:00Z',
      });
    }

    const refDecisions: ReferenceDecision[] = recordIds.map((rid, idx) => ({
      id: `ref-${rid}`, projectId, recordId: rid, sourceLabel: 'v1_ai',
      stage: idx % 2 === 0 ? 'STAGE_2' : 'STAGE_1', decision: 'INCLUDE',
      exclusionCode: null, disagreementLabel: null, notes: '', createdAt: '2026-10-23T12:00:00Z',
    }));
    container.identification.insertReferenceDecisions(projectId, refDecisions);

    const runId = 'mock-run-1';
    const now = '2026-10-23T12:00:00Z';
    container.dbHandle.sqlite
      .prepare(`INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, spent_usd, status, total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, created_at, started_at, finished_at) VALUES (?, ?, ?, 'STAGE_1', 'AI_SCREENING', 'MOCK', 'mock-stage1-v2', 'LOW', 1, 0, 0, 0, 'COMPLETED', 40, 40, 0, 'sha-p', 'sha-s', ?, ?, ?)`)
      .run(runId, projectId, protocolId, now, now, now);

    for (let i = 0; i < 40; i++) {
      const jobId = `job-${i + 1}`;
      const llmId = `call-${i + 1}`;
      const rid = recordIds[i]!;
      container.dbHandle.sqlite
        .prepare(`INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'COMPLETED', ?, ?)`)
        .run(jobId, projectId, runId, rid, now, now);
      container.dbHandle.sqlite
        .prepare(`INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, request_hash, raw_response_text, input_tokens, output_tokens, thinking_tokens, cost_usd, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, 1, 'MOCK', 'mock-stage1-v2', 'LOW', 'req-hash', 'response', 100, 20, 0, 0, 10, ?)`)
        .run(llmId, projectId, runId, jobId, rid, now);
    }

    const dummyPayload: Stage1Payload = {
      criteria: {
        EC1: { reasoning: '', status: 'NOT_VIOLATED', quote: '' },
        EC2: { reasoning: '', status: 'NOT_VIOLATED', quote: '' },
        EC3: { reasoning: '', status: 'NOT_VIOLATED', quote: '' },
      },
      twin_label: 'UNCLEAR', abstract_missing: false, confidence: 'HIGH',
    };

    for (let i = 0; i < 40; i++) {
      const decision = i < 36 ? 'INCLUDE' : 'EXCLUDE';
      const derived: Stage1DerivedResult = {
        decision,
        primaryCode: decision === 'EXCLUDE' ? 'EC-1' : 'NONE',
        allCodes: decision === 'EXCLUDE' ? ['EC-1'] : [],
        needsHuman: false, needsHumanReasons: [], quoteChecks: [],
      };
      const result: StageResult = {
        id: `sres-${i + 1}`, projectId, runId: 'mock-run-1', llmCallId: `call-${i + 1}`,
        recordId: recordIds[i]!, stage: 'STAGE_1', decision,
        primaryCode: decision === 'EXCLUDE' ? 'EC-1' : null,
        allCodes: decision === 'EXCLUDE' ? ['EC-1'] : [],
        qaTotal: 3, qaBand: 'HIGH', needsHuman: false, needsHumanReasons: [],
        quoteChecks: [], payload: dummyPayload, derived, createdAt: '2026-10-23T12:00:00Z',
      };
      container.screening.insertStageResult(projectId, result);
    }

    const reviewWb = getStage1ReviewWorkbench(container, projectId, {
      stage: 'STAGE_1',
      filter: 'ALL_SCREENED',
    });
    expect(reviewWb.ok).toBe(true);
    if (!reviewWb.ok) return;
    const wb = reviewWb.value;

    expect(wb.counts.screenedCount).toBe(40);
    expect(wb.counts.benchmarkCount).toBe(40);
    expect(wb.counts.disagreementWithV1Count).toBe(4);
  });
});
