import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { RcloneExecFn, RcloneExecResult } from '@/domain/sync/rclone-and-hosting';

const execFileAsync = promisify(execFile);

export type { RcloneExecFn, RcloneExecResult };

export const defaultRcloneExec: RcloneExecFn = async (args: string[]): Promise<RcloneExecResult> => {
  try {
    const { stdout, stderr } = await execFileAsync('rclone', args, {
      shell: false,
      timeout: 120_000,
    });
    return {
      ok: true,
      exitCode: 0,
      stdout,
      stderr,
      commandArgs: args,
    };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    const exitCode = typeof e.code === 'number' ? e.code : 1;
    const stderr = e.stderr ?? e.message ?? 'rclone execution failed';
    return {
      ok: false,
      exitCode,
      stdout: e.stdout ?? '',
      stderr,
      commandArgs: args,
    };
  }
};
