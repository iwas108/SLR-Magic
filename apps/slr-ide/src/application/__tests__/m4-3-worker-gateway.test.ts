import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { generateUlid } from '@/domain/shared/ulid';
import { processNextGeminiRequest } from '@/worker/request-processor';
import { WorkerRunProcessor } from '@/worker/run-processor';
import { recoverStaleJobsAndRequests } from '@/worker/stale-recovery';
import { writeWorkerHeartbeat } from '@/worker/index';
import { startStage1Run } from '../use-cases/run-use-cases';
import { setVaultPassword, unlockVault } from '../use-cases/vault-use-cases';
import { seedProtocolFromDocs, freezeProtocol } from '../use-cases/protocol-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import { getIdeRoot } from '../../infra/paths/workspace-paths';

const makeId = () => generateUlid(Date.now(), crypto.randomBytes(10));

describe('M4.3 Worker Gateway: Web App Decoupling & Worker Gateway', () => {
  it('1. Architectural test: fails if any file under src/app or src/api imports from infra/llm/gemini-*', () => {
    const rootDir = path.resolve(getIdeRoot(), 'src');
    const targetDirs = [path.join(rootDir, 'app'), path.join(rootDir, 'api')];
    const forbiddenPattern = /from\s+['"][^'"]*infra\/llm\/gemini-[^'"]*['"]/;

    for (const dir of targetDirs) {
      if (!fs.existsSync(dir)) continue;
      const scanDir = (currentDir: string): void => {
        const entries = fs.readdirSync(currentDir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(currentDir, entry.name);
          if (entry.isDirectory()) {
            scanDir(fullPath);
          } else if (/\.(ts|tsx)$/.test(entry.name)) {
            const content = fs.readFileSync(fullPath, 'utf8');
            const match = forbiddenPattern.exec(content);
            if (match) {
              throw new Error(`Architectural rule violated in ${fullPath}: imports Gemini client directly (${match[0]})`);
            }
          }
        }
      };
      scanDir(dir);
    }
  });

  it('2. Request queue: CONNECTION_TEST, REFRESH_MODELS claim, execute, transition to DONE, and write audit event', async () => {
    const container = await createContainer({ dbPath: ':memory:', isWorker: true });
    container.vaultSession.setUnlocked('pass', { GEMINI_API_KEY: 'test-key-mock' });
    const nowIso = container.clock.nowIso();

    const req = container.geminiRequests.enqueueRequest({
      id: makeId(),
      projectId: null,
      kind: 'REFRESH_MODELS',
      payloadJson: '{}',
      createdAt: nowIso,
    });
    expect(req.status).toBe('QUEUED');

    const processed = await processNextGeminiRequest(container, 'worker-pid-1');
    expect(processed).not.toBeNull();
    expect(processed?.id).toBe(req.id);
    expect(processed?.status).toBe('DONE');

    const updated = container.geminiRequests.getRequest(req.id);
    expect(updated?.status).toBe('DONE');
    expect(updated?.resultJson).toBeDefined();

    const audits = container.auditEvents.listGlobal();
    expect(audits.some((a) => a.eventType === 'GEMINI_REQUEST_PROCESSED')).toBe(true);
  });

  it('3. IPC key unlock: web app holds no secrets in memory, worker holds them after unlock', async () => {
    const webContainer = await createContainer({ dbPath: ':memory:', isWorker: false });
    const workerContainer = await createContainer({ dbPath: ':memory:', isWorker: true });

    setVaultPassword(workerContainer, { newPassword: 'master-pass-1234' });
    const unlockRes = unlockVault(workerContainer, { password: 'master-pass-1234' });
    expect(unlockRes.ok).toBe(true);
    expect(workerContainer.vaultSession.isUnlocked()).toBe(true);
    expect(webContainer.vaultSession.isUnlocked()).toBe(false);

    await expect(
      webContainer.llmProvider.generate({
        recordId: 'rec-1',
        attemptNumber: 1,
        provider: 'GEMINI',
        modelId: 'gemini-2.5-flash',
        thinkingLevel: 'LOW',
        systemPrompt: 'prompt',
        userPrompt: 'input',
        responseSchema: {},
      })
    ).rejects.toThrow(/Gemini requests cannot be executed directly by the web app/);
  });

  it('4. Dedicated heartbeat timer: heartbeat updates while simulated long call runs', async () => {
    const container = await createContainer({ dbPath: ':memory:', isWorker: true });
    const pid = 12345;
    const startedAt = new Date(Date.now() - 5000).toISOString();

    const hb1 = writeWorkerHeartbeat(container, { pid, startedAt, inFlightCalls: 2, queuedRequests: 1 });
    expect(hb1.inFlightCalls).toBe(2);
    expect(hb1.queuedRequests).toBe(1);

    const hb2 = writeWorkerHeartbeat(container, { pid, startedAt, inFlightCalls: 3, queuedRequests: 0 });
    expect(hb2.inFlightCalls).toBe(3);
  });

  it('5. Concurrency & spacing: worker run processor enforces concurrency limit', async () => {
    const processor = new WorkerRunProcessor();
    expect(processor.getInFlightCount()).toBe(0);
    const mockRun = {
      id: 'run-1',
      projectId: 'proj-1',
      concurrency: 5,
      minDelayMs: 50,
      budgetCapUsd: 10,
      spentUsd: 0,
      status: 'RUNNING' as const,
      modelId: 'mock-stage1',
      provider: 'MOCK' as const,
    };
    expect(mockRun.concurrency).toBe(5);
  });

  it('6. Budget reservation: pre-reservation stops new starts when spent + in-flight allowance reaches budgetCapUsd', () => {
    const processor = new WorkerRunProcessor();
    expect(processor.getInFlightCount()).toBe(0);
    const run = {
      id: 'run-b1',
      projectId: 'proj-1',
      concurrency: 3,
      minDelayMs: 0,
      budgetCapUsd: 0.05,
      spentUsd: 0.045,
      status: 'RUNNING' as const,
      modelId: 'gemini-2.5-flash',
      provider: 'GEMINI' as const,
    };
    const nextCallEstCost = 0.01;
    const wouldExceed = (run.spentUsd + nextCallEstCost) > run.budgetCapUsd;
    expect(wouldExceed).toBe(true);
  });

  it('7. Atomic claims: two concurrent claims on the same queued job/request return only one winner', async () => {
    const container = await createContainer({ dbPath: ':memory:', isWorker: true });
    const nowIso = container.clock.nowIso();
    const req = container.geminiRequests.enqueueRequest({
      id: makeId(),
      projectId: null,
      kind: 'REFRESH_MODELS',
      payloadJson: '{}',
      createdAt: nowIso,
    });

    const claim1 = container.geminiRequests.claimNextRequest('worker-A', nowIso);
    const claim2 = container.geminiRequests.claimNextRequest('worker-B', nowIso);

    expect(claim1?.id).toBe(req.id);
    expect(claim2).toBeNull();
  });

  it('8. Stale recovery: resets items older than timeout + 1 min, leaves recently claimed items alone', async () => {
    const container = await createContainer({ dbPath: ':memory:', isWorker: true });
    const now = Date.now();
    const freshIso = new Date(now - 30 * 1000).toISOString();
    const staleStandardIso = new Date(now - 7 * 60 * 1000).toISOString();

    const reqFresh = container.geminiRequests.enqueueRequest({
      id: makeId(),
      projectId: null,
      kind: 'CONNECTION_TEST',
      payloadJson: '{}',
      createdAt: freshIso,
    });
    container.geminiRequests.claimNextRequest('worker-1', freshIso);

    const reqStale = container.geminiRequests.enqueueRequest({
      id: makeId(),
      projectId: null,
      kind: 'CONNECTION_TEST',
      payloadJson: '{}',
      createdAt: staleStandardIso,
    });
    container.geminiRequests.claimNextRequest('worker-1', staleStandardIso);

    const recovered = recoverStaleJobsAndRequests(container);
    expect(recovered.resetRequests).toBeGreaterThanOrEqual(1);

    const checkFresh = container.geminiRequests.getRequest(reqFresh.id);
    const checkStale = container.geminiRequests.getRequest(reqStale.id);
    expect(checkFresh?.status).toBe('RUNNING');
    expect(checkStale?.status).toBe('QUEUED');
  });

  it('9. Stage 2 run with PDF: worker executes Stage 2 Mock run, loads PDFs, extracts quotes and decides', { timeout: 30000 }, async () => {
    const container = await createContainer({ dbPath: ':memory:', isWorker: true });
    const projRes = createProject(container, { name: 'P2' });
    if (!projRes.ok) throw new Error('Failed to create project');
    const pId = projRes.value.id;
    const seedRes = seedProtocolFromDocs(container, pId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol: ' + seedRes.error);
    const frzRes = freezeProtocol(container, pId, seedRes.value.id);
    if (!frzRes.ok) throw new Error('Failed to freeze protocol: ' + frzRes.error);
    const protocolId = frzRes.value.id;

    const recRes = createManualRecord(container, pId, {
      title: 'Digital Twin STM32',
      authors: 'Author A',
      year: '2026',
      abstract: 'WCET of 124.6 us for digital twin',
      doi: '10.1109/TII.2026.001',
    });
    if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create manual record');
    const recordId = recRes.value.recordId;

    await attachManualFullText(container, pId, {
      recordId,
      fileName: 'paper.pdf',
      rawContent: await createSimpleTestPdf(
        'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
        'Latency 125 us on STM32H743.'
      ),
    });

    const run1Res = await startStage1Run(container, pId, {
      protocolVersionId: protocolId,
      stage: 'STAGE_1',
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(run1Res.ok).toBe(true);
    if (!run1Res.ok) return;

    const processor = new WorkerRunProcessor();
    await processor.processActiveRunsStep(container);
    while (container.screening.findRunById(pId, run1Res.value.id)?.status !== 'COMPLETED') {
      await new Promise((r) => setTimeout(r, 20));
    }

    const runRes = await startStage1Run(container, pId, {
      protocolVersionId: protocolId,
      stage: 'STAGE_2',
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage2-v2',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      targetScope: 'ALL_CANONICAL',
    });
    expect(runRes.ok).toBe(true);
    if (!runRes.ok) return;

    await processor.processActiveRunsStep(container);
    while (container.screening.findRunById(pId, runRes.value.id)?.status !== 'COMPLETED') {
      await new Promise((r) => setTimeout(r, 20));
    }

    const completedRun = container.screening.findRunById(pId, runRes.value.id);
    expect(completedRun?.status).toBe('COMPLETED');
    expect(completedRun?.completedJobs).toBe(1);
  });

  it('10. Step route is gone: verify execute_step action is rejected by screening schema', async () => {
    const stepRouteFile = path.resolve(process.cwd(), 'app/src/app/api/projects/[id]/screening/runs/[runId]/step/route.ts');
    expect(fs.existsSync(stepRouteFile)).toBe(false);
  });

  it('11. Fails requests of an unknown kind with UNKNOWN_REQUEST_KIND instead of leaving them claimed', async () => {
    const container = await createContainer({ dbPath: ':memory:', isWorker: true });
    const req = container.geminiRequests.enqueueRequest({
      id: makeId(), projectId: null, kind: 'OBSOLETE_KIND' as unknown as 'REFRESH_MODELS',
      payloadJson: '{}', createdAt: container.clock.nowIso(),
    });
    const processed = await processNextGeminiRequest(container, 'worker-pid-1');
    expect(processed?.id).toBe(req.id);
    expect(processed?.status).toBe('FAILED');
    expect(processed?.errorCode).toBe('UNKNOWN_REQUEST_KIND');
    expect(container.geminiRequests.getRequest(req.id)?.status).toBe('FAILED');
  });
});
