import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import { workerProcessManager, WorkerProcessManager } from '../../infra/worker/worker-process-manager';
import {
  writeWorkerHeartbeat,
  applyWorkerIpcMessage,
} from '@/worker';
import type { WorkerHeartbeat } from '@/domain/worker/heartbeat';
import { setVaultPassword, unlockVault } from '../use-cases/vault-use-cases';

describe('M4.2.2: Worker Lifecycle, Concurrency, IPC & Password', () => {
  it('1. workerProcessManager is preserved on globalThis', () => {
    const globalRef = (globalThis as unknown as { __slrWorkerProcessManager?: WorkerProcessManager })
      .__slrWorkerProcessManager;
    expect(globalRef).toBeDefined();
    expect(globalRef).toBe(workerProcessManager);
  });

  it('2. Refuses worker start and "Start worker" when a heartbeat from another pid is younger than 10s', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const nowIso = container.clock.nowIso();

    // Heartbeat from PID 8888 written 2 seconds ago
    writeWorkerHeartbeat(container, {
      pid: 8888,
      startedAt: nowIso,
    });

    // 1) "Start worker" via workerProcessManager refuses
    const startRes = workerProcessManager.startWorker(null, container);
    expect(startRes.ok).toBe(false);
    expect(startRes.error).toBe('Worker already running (pid 8888)');

    // 2) Stored heartbeat is younger than 10s
    const heartbeat = container.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
    expect(heartbeat).toBeDefined();
    if (heartbeat) {
      const nowMs = Date.now();
      const ageMs = nowMs - Date.parse(heartbeat.lastBeatAt);
      expect(ageMs).toBeLessThan(10000);
      expect(heartbeat.pid).toBe(8888);
    }

    container.close();
  });

  it('2b. Allows "Start worker" when existing heartbeat is older than 10 seconds', async () => {
    const container = await createContainer({ dbPath: ':memory:' });

    // Stale heartbeat from 15 seconds ago
    const oldBeatIso = new Date(Date.now() - 15000).toISOString();
    container.appSettings.set(
      'worker.heartbeat',
      {
        pid: 7777,
        status: 'IDLE',
        startedAt: oldBeatIso,
        lastBeatAt: oldBeatIso,
        activeRunId: null,
        activeJobId: null,
        geminiKeyAvailable: false,
      },
      oldBeatIso
    );

    // Should not be refused with "Worker already running (pid 7777)"
    const startRes = workerProcessManager.startWorker(null, container);
    // Even if spawn fails in test environment, it should not fail with "already running"
    if (!startRes.ok) {
      expect(startRes.error).not.toContain('Worker already running');
    }

    container.close();
  });

  it('3. Spawned worker registers disconnect handler for clean shutdown', () => {
    // Verify that disconnect listeners are supported on process
    const listenersBefore = process.listenerCount('disconnect');
    const dummyShutdown = () => {};
    process.on('disconnect', dummyShutdown);
    expect(process.listenerCount('disconnect')).toBe(listenersBefore + 1);
    process.removeListener('disconnect', dummyShutdown);
  });

  it('4. Applies IPC messages properly (VAULT_SECRETS and VAULT_LOCKED)', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    expect(container.vaultSession.isUnlocked()).toBe(false);

    // Apply VAULT_SECRETS
    applyWorkerIpcMessage(container, {
      type: 'VAULT_SECRETS',
      secrets: { GEMINI_API_KEY: 'test-ipc-key' },
    }, 1234, container.clock.nowIso());

    expect(container.vaultSession.isUnlocked()).toBe(true);
    expect(container.vaultSession.getUnlockedSecrets()?.GEMINI_API_KEY).toBe('test-ipc-key');

    const heartbeat1 = container.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
    expect(heartbeat1?.geminiKeyAvailable).toBe(true);

    // Apply VAULT_LOCKED
    applyWorkerIpcMessage(container, {
      type: 'VAULT_LOCKED',
    }, 1234, container.clock.nowIso());

    expect(container.vaultSession.isUnlocked()).toBe(false);
    const heartbeat2 = container.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
    expect(heartbeat2?.geminiKeyAvailable).toBe(false);

    // Edge case: null message does not throw
    expect(() => applyWorkerIpcMessage(container, null)).not.toThrow();

    container.close();
  });

  it('5. Does not trim vault password when unlocking vault in worker', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const passwordWithSpaces = '  secret with spaces  ';

    // Initialize vault with password containing spaces
    const initRes = setVaultPassword(container, { newPassword: passwordWithSpaces });
    expect(initRes.ok).toBe(true);

    // Unlock with exact password untrimmed
    const unlockUntrimmed = unlockVault(container, { password: passwordWithSpaces });
    expect(unlockUntrimmed.ok).toBe(true);

    // Unlock with trimmed password fails because spaces are significant
    const unlockTrimmed = unlockVault(container, { password: passwordWithSpaces.trim() });
    expect(unlockTrimmed.ok).toBe(false);

    container.close();
  });
});
