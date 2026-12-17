import child_process from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

interface CrashedWorker {
  readonly shardDb: string;
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly logPath: string;
}

const workerProcesses: child_process.ChildProcess[] = [];

export default async function globalSetup(): Promise<() => Promise<void>> {
  if (process.env.MOCK_REALISTIC === '1') {
    return async () => {};
  }

  const isParallel = process.env.PLAYWRIGHT_WORKERS !== '1';
  const shards = isParallel
    ? [
        { db: 'data/e2e-test-0.db', backup: 'backups/e2e-test-0', pdfs: 'data/e2e-pdfs-0' },
        { db: 'data/e2e-test-1.db', backup: 'backups/e2e-test-1', pdfs: 'data/e2e-pdfs-1' },
      ]
    : [
        {
          db: process.env.SLR_DB_PATH || 'data/e2e-test.db',
          backup: process.env.SLR_BACKUP_DIR || 'backups/e2e-test',
          pdfs: process.env.SLR_PDF_ROOT || 'data/e2e-pdfs',
        },
      ];

  const tsxCli = path.resolve('node_modules/tsx/dist/cli.mjs');
  const workerScript = path.resolve('app/src/worker/index.ts');
  const testResultsDir = path.resolve('test-results');
  if (!fs.existsSync(testResultsDir)) {
    fs.mkdirSync(testResultsDir, { recursive: true });
  }

  let isTearingDown = false;
  const crashedWorkers: CrashedWorker[] = [];

  for (const [i, shard] of shards.entries()) {
    const e2eBackupDir = path.resolve(shard.backup);
    if (!fs.existsSync(e2eBackupDir)) {
      fs.mkdirSync(e2eBackupDir, { recursive: true });
    }
    const logPath = path.join(testResultsDir, `worker-shard-${i}.log`);
    const outLog = fs.openSync(logPath, 'w');

    const proc = child_process.spawn(
      process.execPath,
      [tsxCli, workerScript],
      {
        env: {
          ...process.env,
          NODE_ENV: 'development',
          PLAYWRIGHT: '1',
          SLR_DB_PATH: shard.db,
          SLR_BACKUP_DIR: e2eBackupDir,
          SLR_PDF_ROOT: path.resolve(shard.pdfs),
        },
        stdio: ['ignore', outLog, outLog],
      }
    );
    proc.on('exit', (code, signal) => {
      const isClean = code === 0 && signal === null;
      if (!isTearingDown && !isClean) {
        crashedWorkers.push({ shardDb: shard.db, code, signal, logPath });
        console.error(
          `[test-worker-setup] Worker for ${shard.db} exited unexpectedly (code: ${code}, signal: ${signal}). Log: ${logPath}`
        );
      }
    });
    workerProcesses.push(proc);
  }

  await new Promise((r) => setTimeout(r, 1500));

  return async () => {
    isTearingDown = true;
    for (const proc of workerProcesses) {
      if (proc && !proc.killed && proc.pid) {
        try {
          if (process.platform === 'win32') {
            child_process.execSync(`taskkill /pid ${proc.pid} /f /t`, { stdio: 'ignore' });
          } else {
            proc.kill('SIGTERM');
          }
        } catch {
          // Already stopped
        }
      }
    }
    if (crashedWorkers.length > 0) {
      const details = crashedWorkers
        .map((c) => `${c.shardDb} (code: ${c.code}, signal: ${c.signal}) -> log: ${c.logPath}`)
        .join('; ');
      throw new Error(
        `Test worker(s) crashed unexpectedly during test run: ${details}`
      );
    }
  };
}
