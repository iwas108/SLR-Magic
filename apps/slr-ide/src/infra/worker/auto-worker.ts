import { evaluateOtherWorkerHeartbeat, type WorkerHeartbeat } from '@/domain/worker/heartbeat';
import type { AppContainer } from '../container';
import { workerProcessManager } from './worker-process-manager';

const globalForAutoWorker = globalThis as unknown as {
  __slrLastAutoWorkerAttemptMs?: number;
};

const AUTO_START_DEBOUNCE_MS = 10_000;

export function ensureAutoManagedWorkerStarted(container: AppContainer): void {
  if (
    process.env.VITEST === 'true' ||
    process.env.VITEST === '1' ||
    process.env.NODE_ENV === 'test' ||
    process.env.SLR_DISABLE_AUTO_WORKER === '1' ||
    process.env.PLAYWRIGHT === '1'
  ) {
    return;
  }

  if (workerProcessManager.isManuallyStopped() || workerProcessManager.isWorkerRunning()) {
    return;
  }

  const nowMs = container.clock ? container.clock.nowMs() : Date.now();
  const lastAttempt = globalForAutoWorker.__slrLastAutoWorkerAttemptMs ?? 0;
  if (nowMs - lastAttempt < AUTO_START_DEBOUNCE_MS) {
    return;
  }
  globalForAutoWorker.__slrLastAutoWorkerAttemptMs = nowMs;

  const heartbeat = container.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
  const other = evaluateOtherWorkerHeartbeat(heartbeat, nowMs, undefined, 10_000);
  if (other.running) {
    return;
  }

  const secrets = container.vaultSession.isUnlocked()
    ? container.vaultSession.getUnlockedSecrets()
    : null;
  const res = workerProcessManager.startWorker(secrets, container);
  if (!res.ok && res.error) {
    console.warn('[AutoWorker] Could not start background worker:', res.error);
  }
}
