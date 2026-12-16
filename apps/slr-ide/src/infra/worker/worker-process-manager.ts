import child_process from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { generateUlid } from '@/domain/shared/ulid';
import type { AppContainer } from '../container';
import { evaluateOtherWorkerHeartbeat, type WorkerHeartbeat } from '@/domain/worker/heartbeat';
import { getIdeRoot, resolveNodeModuleFile } from '../paths/workspace-paths';

export class WorkerProcessManager {
  private child: child_process.ChildProcess | null = null;
  private workerPid: number | null = null;
  private manuallyStopped = false;
  private exitHookRegistered = false;

  private registerExitHook(): void {
    if (this.exitHookRegistered) return;
    this.exitHookRegistered = true;
    process.once('exit', () => {
      this.stopWorker();
    });
  }

  private spawnWorkerProcess(
    unlockedSecrets?: Record<string, string> | null
  ): { readonly ok: boolean; readonly pid?: number; readonly error?: string } {
    const ideRoot = getIdeRoot();
    const tsxCli = resolveNodeModuleFile('tsx/dist/cli.mjs');
    const workerScript = path.resolve(ideRoot, 'src/worker/index.ts');

    if (!fs.existsSync(tsxCli) || !fs.existsSync(workerScript)) {
      return { ok: false, error: 'Worker script or tsx runner not found.' };
    }

    try {
      this.registerExitHook();
      const child = child_process.spawn(process.execPath, [tsxCli, workerScript], {
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
        cwd: ideRoot,
        env: process.env,
      });

      this.child = child;

      child.on('message', (msg: unknown) => {
        if (msg && typeof msg === 'object' && (msg as { type?: string; pid?: number }).type === 'WORKER_ONLINE') {
          this.workerPid = (msg as { pid: number }).pid;
        }
      });

      child.on('exit', () => {
        if (this.child === child) {
          this.child = null;
          this.workerPid = null;
        }
      });

      child.on('error', (err) => {
        console.error('Failed to spawn worker process:', err);
      });

      if (unlockedSecrets && Object.keys(unlockedSecrets).length > 0) {
        child.send({ type: 'VAULT_SECRETS', secrets: unlockedSecrets });
      } else {
        child.send({ type: 'VAULT_LOCKED' });
      }

      return { ok: true, pid: child.pid };
    } catch (err: unknown) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  startWorker(
    unlockedSecrets?: Record<string, string> | null,
    container?: AppContainer
  ): {
    readonly ok: boolean;
    readonly pid?: number;
    readonly error?: string;
  } {
    this.manuallyStopped = false;
    if (container) {
      const heartbeat = container.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
      const nowMs = container.clock ? Date.parse(container.clock.nowIso()) : Date.now();
      const isManaged = Boolean(this.child) && (heartbeat?.pid === this.child?.pid || (this.workerPid !== null && heartbeat?.pid === this.workerPid));
      if (!isManaged) {
        const check = evaluateOtherWorkerHeartbeat(heartbeat, nowMs, this.child?.pid, 10000);
        if (check.running && check.pid !== this.workerPid) {
          return { ok: false, error: check.error };
        }
      }
    }

    if (this.child && !this.child.killed && this.child.exitCode === null) {
      this.syncVaultSecrets(unlockedSecrets ?? null);
      return { ok: true, pid: this.workerPid ?? this.child.pid };
    }

    return this.spawnWorkerProcess(unlockedSecrets);
  }

  async restartWorker(
    unlockedSecrets?: Record<string, string> | null,
    container?: AppContainer
  ): Promise<{
    readonly ok: boolean;
    readonly pid?: number;
    readonly error?: string;
  }> {
    this.manuallyStopped = false;
    if (container) {
      const heartbeat = container.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
      const nowMs = container.clock ? Date.parse(container.clock.nowIso()) : Date.now();

      if (heartbeat && (heartbeat.inFlightCalls ?? 0) > 0) {
        return {
          ok: false,
          error: `Cannot restart worker while ${heartbeat.inFlightCalls} call(s) are in flight.`,
        };
      }

      const hasManagedChild = Boolean(this.child && !this.child.killed && this.child.exitCode === null);
      const isManaged = hasManagedChild && (heartbeat?.pid === this.child?.pid || (this.workerPid !== null && heartbeat?.pid === this.workerPid));
      if (!isManaged) {
        const check = evaluateOtherWorkerHeartbeat(heartbeat, nowMs, this.child?.pid, 10000);
        if (check.running && check.pid !== this.workerPid) {
          return {
            ok: false,
            error: 'Cannot restart a worker started from the terminal. Stop it with Ctrl+C in the terminal.',
          };
        }
      }
    }

    const oldChild = this.child;
    if (oldChild && !oldChild.killed && oldChild.exitCode === null) {
      await new Promise<void>((resolve) => {
        let termTimer: NodeJS.Timeout | null = null;
        let killTimer: NodeJS.Timeout | null = null;
        const onExit = () => {
          if (termTimer) clearTimeout(termTimer);
          if (killTimer) clearTimeout(killTimer);
          resolve();
        };
        oldChild.once('exit', onExit);
        try {
          oldChild.kill('SIGTERM');
        } catch {
          // ignore
        }
        if (process.platform === 'win32' && oldChild.pid) {
          try {
            child_process.execSync(`taskkill /pid ${oldChild.pid} /f /t >nul 2>&1`);
          } catch {
            // Already exited
          }
        }
        termTimer = setTimeout(() => {
          try {
            oldChild.kill('SIGKILL');
          } catch {
            // ignore
          }
          killTimer = setTimeout(onExit, 500);
        }, 10000);
      });
      this.child = null;
    }

    if (container) {
      container.appSettings.set('worker.heartbeat', null, new Date().toISOString());
    }

    return this.spawnWorkerProcess(unlockedSecrets);
  }

  stopWorker(container?: AppContainer): void {
    this.manuallyStopped = true;
    const child = this.child;
    if (child && !child.killed) {
      try {
        child.kill();
      } catch {
        // ignore
      }
      if (process.platform === 'win32' && child.pid) {
        try {
          child_process.execSync(`taskkill /pid ${child.pid} /f /t >nul 2>&1`);
        } catch {
          // Already exited
        }
      }
      this.child = null;
      this.workerPid = null;
    }
    if (container) {
      container.appSettings.set('worker.heartbeat', null, container.clock.nowIso());
    }
  }

  isManuallyStopped(): boolean {
    return this.manuallyStopped;
  }

  syncVaultSecrets(secrets: Record<string, string> | null): void {
    if (this.child && !this.child.killed && typeof this.child.send === 'function') {
      try {
        if (secrets && Object.keys(secrets).length > 0) {
          this.child.send({ type: 'VAULT_SECRETS', secrets });
        } else {
          this.child.send({ type: 'VAULT_LOCKED' });
        }
      } catch (err) {
        console.error('Failed to sync vault secrets over IPC:', err);
      }
    }
  }

  private sendIpcRequest<T extends { ok: boolean; error?: string }>(
    type: string,
    payload: Record<string, unknown>,
    expectedResponseType: string,
    timeoutMs = 10000
  ): Promise<T> {
    const child = this.child;
    if (!child || child.killed || typeof child.send !== 'function') {
      return Promise.resolve({ ok: false, error: 'Worker child process is not running.' } as T);
    }
    const id = generateUlid(Date.now(), crypto.randomBytes(10));
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        child.removeListener('message', onMsg);
        resolve({ ok: false, error: 'Timed out waiting for worker response.' } as T);
      }, timeoutMs);

      const onMsg = (msg: unknown) => {
        const data = msg as { type?: string; id?: string; ok?: boolean; error?: string };
        if (data?.type === expectedResponseType && data?.id === id) {
          clearTimeout(timer);
          child.removeListener('message', onMsg);
          resolve(data as T);
        }
      };

      child.on('message', onMsg);
      child.send({ id, type, ...payload });
    });
  }

  unlockVault(password: string): Promise<{ ok: boolean; error?: string }> {
    return this.sendIpcRequest('UNLOCK_VAULT', { password }, 'UNLOCK_VAULT_RESULT');
  }

  saveSecret(key: string, value: string, password?: string): Promise<{ ok: boolean; error?: string }> {
    return this.sendIpcRequest('SAVE_SECRET', { key, value, password }, 'SAVE_SECRET_RESULT');
  }

  setPassword(newPassword: string, currentPassword?: string): Promise<{ ok: boolean; error?: string }> {
    return this.sendIpcRequest('SET_PASSWORD', { newPassword, currentPassword }, 'SET_PASSWORD_RESULT');
  }

  lockVault(): Promise<{ ok: boolean; error?: string }> {
    return this.sendIpcRequest('LOCK_VAULT', {}, 'LOCK_VAULT_RESULT');
  }

  resetVault(confirmation: string): Promise<{ ok: boolean; error?: string }> {
    return this.sendIpcRequest('RESET_VAULT', { confirmation }, 'RESET_VAULT_RESULT');
  }

  isWorkerRunning(): boolean {
    return Boolean(this.child && !this.child.killed && this.child.exitCode === null);
  }

  getChildProcess(): child_process.ChildProcess | null {
    return this.child;
  }
}


const globalForWorker = globalThis as unknown as {
  __slrWorkerProcessManager?: WorkerProcessManager;
};

export const workerProcessManager =
  globalForWorker.__slrWorkerProcessManager ??
  (globalForWorker.__slrWorkerProcessManager = new WorkerProcessManager());

