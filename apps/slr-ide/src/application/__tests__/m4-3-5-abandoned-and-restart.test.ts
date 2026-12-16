import { describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { seedProtocolFromDocs, freezeProtocol } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { recoverAbandonedJobsAndRequests } from '@/worker/stale-recovery';
import { WorkerProcessManager } from '@/infra/worker/worker-process-manager';
import { writeWorkerHeartbeat } from '@/worker';

async function setupTestApp(): Promise<{ container: AppContainer; projectId: string; v1Id: string }> {
  const container = await createContainer({ dbPath: ':memory:', isWorker: true });
  const projRes = createProject(container, { name: 'M4.3.5 Test Project' });
  if (!projRes.ok) throw new Error(projRes.error);
  const projectId = projRes.value.id;
  const seedRes = seedProtocolFromDocs(container, projectId);
  if (!seedRes.ok) throw new Error(seedRes.error);
  const v1Res = freezeProtocol(container, projectId, seedRes.value.id);
  if (!v1Res.ok) throw new Error(v1Res.error);

  return { container, projectId, v1Id: v1Res.value.id };
}

describe('M4.3.5: Abandoned Worker Recovery & Worker Restart', () => {
  it('1. Worker startup resets abandoned RUNNING jobs and requests with audit event', async () => {
    const { container, projectId, v1Id } = await setupTestApp();

    const recRes1 = createManualRecord(container, projectId, {
      title: 'Record 1',
      authors: 'Author 1',
      year: '2023',
    });
    const recRes2 = createManualRecord(container, projectId, {
      title: 'Record 2',
      authors: 'Author 2',
      year: '2023',
    });
    expect(recRes1.ok && recRes2.ok).toBe(true);

    const runRes = await startStage1Run(container, projectId, {
      stage: 'STAGE_1',
      protocolVersionId: v1Id,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    if (!runRes.ok) throw new Error(runRes.error);
    const runId = runRes.value.id;

    const jobs = container.screening.listJobsByRun(projectId, runId);
    expect(jobs.length).toBe(2);

    // Simulate dead worker 7777 claiming both jobs and crashing
    const nowIso = container.clock.nowIso();
    for (const job of jobs) {
      container.screening.updateJobStatus(projectId, job.id, {
        status: 'RUNNING',
        attempts: 1,
        updatedAt: nowIso,
      });
      container.dbHandle.sqlite.prepare(
        "UPDATE jobs SET claimed_by = 'worker:7777', claimed_at = ? WHERE id = ?"
      ).run(nowIso, job.id);
    }

    // Seed a running request claimed by dead worker 7777
    const req = container.geminiRequests.enqueueRequest({
      id: 'req-abandoned-1',
      kind: 'REFRESH_MODELS',
      payloadJson: '{}',
      projectId,
      createdAt: nowIso,
    });
    container.geminiRequests.claimNextRequest('worker-7777', nowIso);

    // Worker with PID 9999 starts and performs abandoned recovery
    const recoveryRes = recoverAbandonedJobsAndRequests(container, 9999);
    expect(recoveryRes.resetJobs).toBe(2);
    expect(recoveryRes.resetRequests).toBe(1);

    // Verify jobs reset to QUEUED with claim cleared
    const jobsAfter = container.screening.listJobsByRun(projectId, runId);
    expect(jobsAfter.every((j) => j.status === 'QUEUED')).toBe(true);
    expect(jobsAfter.every((j) => j.claimedBy === null)).toBe(true);

    // Verify gemini request reset to QUEUED
    const reqCheck = container.geminiRequests.getRequest(req.id);
    expect(reqCheck?.status).toBe('QUEUED');
    expect(reqCheck?.claimedBy).toBeNull();

    // Verify audit event recorded with job IDs
    const audits = container.auditEvents.listByProject(projectId);
    const abandonedEvent = audits.find((a) => a.eventType === 'WORKER_ABANDONED_JOBS_RESET');
    expect(abandonedEvent).toBeDefined();
    const parsedDetails = JSON.parse(abandonedEvent!.payloadJson);
    expect(parsedDetails.count).toBe(2);
    expect(parsedDetails.jobIds).toContain(jobs[0]!.id);
    expect(parsedDetails.jobIds).toContain(jobs[1]!.id);

    container.close();
  });

  it('2. Restart worker refuses while calls in flight or for terminal worker', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const manager = new WorkerProcessManager();

    // Refuses when calls are in flight
    writeWorkerHeartbeat(container, {
      pid: 6543,
      startedAt: container.clock.nowIso(),
      inFlightCalls: 2,
    });
    const restartBusy = await manager.restartWorker(null, container);
    expect(restartBusy.ok).toBe(false);
    expect(restartBusy.error).toContain('are in flight');

    // Refuses when worker was started from terminal
    writeWorkerHeartbeat(container, {
      pid: 6543,
      startedAt: container.clock.nowIso(),
      inFlightCalls: 0,
    });
    const restartTerminal = await manager.restartWorker(null, container);
    expect(restartTerminal.ok).toBe(false);
    expect(restartTerminal.error).toContain('Cannot restart a worker started from the terminal');

    container.close();
  });

  it('3. Restart worker terminates existing child and spawns a new process with a new pid', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const manager = new WorkerProcessManager();

    const listeners = new Map<string, Array<() => void>>();
    let killedWith: string | null = null;
    const fakeChild = {
      pid: 8744,
      killed: false,
      exitCode: null as number | null,
      once(event: string, fn: () => void) {
        const arr = listeners.get(event) ?? [];
        arr.push(fn);
        listeners.set(event, arr);
        return this;
      },
      kill(sig: string) {
        killedWith = sig;
        this.killed = true;
        this.exitCode = 0;
        const exitListeners = listeners.get('exit') ?? [];
        for (const l of exitListeners) l();
        return true;
      },
    };

    (manager as unknown as { child: unknown }).child = fakeChild;
    (manager as unknown as { spawnWorkerProcess: (s: unknown) => { ok: boolean; pid: number } }).spawnWorkerProcess = () => ({
      ok: true,
      pid: 9912,
    });

    writeWorkerHeartbeat(container, {
      pid: 8744,
      startedAt: container.clock.nowIso(),
      inFlightCalls: 0,
    });

    const res = await manager.restartWorker(null, container);
    expect(res.ok).toBe(true);
    expect(res.pid).toBe(9912);
    expect(res.pid).not.toBe(8744);
    expect(killedWith).toBe('SIGTERM');

    container.close();
  });
});
