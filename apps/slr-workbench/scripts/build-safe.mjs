import { spawnSync } from 'node:child_process';
import path from 'node:path';

const ideDir = path.resolve(import.meta.dirname, '..');
const isWindows = process.platform === 'win32';
const npxCmd = isWindows ? 'npx.cmd' : 'npx';

const env = {
  ...process.env,
  NEXT_DIST_DIR: '.next-build',
};

console.log('[build-safe] Starting Next.js build into NEXT_DIST_DIR=.next-build');
const result = spawnSync(npxCmd, ['next', 'build'], {
  cwd: ideDir,
  stdio: 'inherit',
  env,
  shell: true,
});

process.exit(result.status ?? 0);
