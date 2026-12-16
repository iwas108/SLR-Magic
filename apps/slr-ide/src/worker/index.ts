import { unlockVault } from '@/application/use-cases/vault-use-cases';
import { logResolvedPdfRootOnce } from '@/application/use-cases/pdf-storage-config';
import {
  evaluateOtherWorkerHeartbeat,
  type WorkerHeartbeat,
} from '@/domain/worker/heartbeat';
import { createContainer, type AppContainer } from '@/infra/container';
import { processNextGeminiRequest } from './request-processor';
import { WorkerRunProcessor } from './run-processor';
import {
  recoverAbandonedJobsAndRequests,
  recoverStaleJobsAndRequests,
} from './stale-recovery';
import { promptHiddenPassword } from './worker-cli-prompt';
import {
  applyWorkerIpcMessage,
  handleWorkerIpc,
  writeWorkerHeartbeat,
} from './worker-ipc-and-heartbeat';

const HEARTBEAT_INTERVAL_MS = 2000;
const WORK_LOOP_INTERVAL_MS = 300;

export {
  recoverAbandonedJobsAndRequests,
  recoverStaleJobsAndRequests,
} from './stale-recovery';
export const recoverStaleWorkerJobs = recoverStaleJobsAndRequests;
export { processNextGeminiRequest } from './request-processor';
export { WorkerRunProcessor } from './run-processor';
export { applyWorkerIpcMessage, writeWorkerHeartbeat };

export async function runWorkerMain(): Promise<void> {
  logResolvedPdfRootOnce('Worker');
  let pendingIpcMessage: unknown = null;
  let activeContainer: AppContainer | null = null;
  let workerPid: number | null = null;
  let workerStartedAt: string | null = null;

  if (typeof process.send === 'function') {
    process.on('message', (msg: unknown) => {
      if (!activeContainer) {
        pendingIpcMessage = msg;
      } else {
        handleWorkerIpc(activeContainer, msg, workerPid ?? 0, workerStartedAt ?? '');
      }
    });
  }

  const container = await createContainer({ isWorker: true });
  activeContainer = container;
  const startedAt = container.clock.nowIso();
  const pid = process.pid;
  workerPid = pid;
  workerStartedAt = startedAt;

  const existingHeartbeat = container.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
  const nowMs = container.clock ? Date.parse(container.clock.nowIso()) : Date.now();
  const check = evaluateOtherWorkerHeartbeat(existingHeartbeat, nowMs, pid, 10000);
  if (check.running) {
    console.error(check.error);
    container.close();
    if (process.env.NODE_ENV !== 'test') {
      process.exit(1);
    }
    throw new Error(check.error);
  }

  recoverAbandonedJobsAndRequests(container, pid);
  recoverStaleJobsAndRequests(container);

  if (typeof process.send === 'function') {
    process.send({ type: 'WORKER_ONLINE', pid });
    if (pendingIpcMessage) {
      handleWorkerIpc(container, pendingIpcMessage, pid, startedAt);
    }
  } else if (process.stdin.isTTY) {
    try {
      if (container.vaultRepo.getRow() === null) {
        console.log(
          'No API-key vault initialized yet; worker running in no-key mode (create a vault in the IDE UI for cloud API keys, or continue using local models).'
        );
      } else {
        const password = await promptHiddenPassword(
          'Enter vault password (press Enter for no-key mode): '
        );
        if (password.length > 0) {
          const unlockRes = unlockVault(container, { password });
          if (unlockRes.ok) {
            console.log('Worker vault unlocked.');
          } else {
            console.log(`${unlockRes.error} Worker running in no-key mode.`);
          }
        } else {
          console.log('Worker running in no-key mode.');
        }
      }
    } catch {
      console.log('Worker running in no-key mode.');
    }
  }

  writeWorkerHeartbeat(container, { pid, startedAt });

  let processingRequest = false;
  const runProcessor = new WorkerRunProcessor(() => {
    syncHeartbeat();
  });
  function syncHeartbeat(): void {
    try {
      const inFlight = runProcessor.getInFlightCount();
      const queuedReqs = container.geminiRequests.countQueuedRequests();
      const activeReqs = container.geminiRequests.countActiveRequests();
      const isBusy = inFlight > 0 || queuedReqs > 0 || activeReqs > 0 || processingRequest;
      writeWorkerHeartbeat(container, {
        pid,
        startedAt,
        status: isBusy ? 'BUSY' : 'IDLE',
        activeRunId: runProcessor.getCurrentRunId(),
        inFlightCalls: inFlight,
        queuedRequests: queuedReqs + activeReqs,
      });
    } catch (err: unknown) {
      console.error('[Worker] Heartbeat write failed (transient lock):', err);
    }
  }

  const heartbeatTimer = setInterval(syncHeartbeat, HEARTBEAT_INTERVAL_MS);
  const staleRecoveryTimer = setInterval(() => {
    try {
      recoverStaleJobsAndRequests(container);
    } catch (err: unknown) {
      console.error('[Worker] Periodic stale recovery error:', err);
    }
  }, 60_000);

  let runningWork = false;
  const workTimer = setInterval(async () => {
    if (runningWork) return;
    runningWork = true;
    try {
      if (!processingRequest) {
        processingRequest = true;
        processNextGeminiRequest(container, `worker-${pid}`)
          .catch((err) => {
            console.error('[Worker] Request processing error:', err);
          })
          .finally(() => {
            processingRequest = false;
          });
      }
      await runProcessor.processActiveRunsStep(container);
    } catch (err: unknown) {
      console.error('Worker loop error:', err);
    } finally {
      runningWork = false;
    }
  }, WORK_LOOP_INTERVAL_MS);

  const shutdown = (): void => {
    clearInterval(heartbeatTimer);
    clearInterval(staleRecoveryTimer);
    clearInterval(workTimer);
    container.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('disconnect', shutdown);
  process.on('unhandledRejection', (reason) => {
    console.error('[Worker] Unhandled promise rejection:', reason);
  });
}

const isMain = process.argv.some(
  (arg) =>
    arg.endsWith('worker/index.ts') ||
    arg.endsWith('worker\\index.ts') ||
    arg.endsWith('worker')
);

if (isMain) {
  runWorkerMain().catch((err: unknown) => {
    console.error('Worker process terminated with error:', err);
    process.exit(1);
  });
}
