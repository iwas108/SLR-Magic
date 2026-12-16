import { execSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getWorkspaceRoot } from '../paths/workspace-paths';

describe('Scripts: check-invariants.mjs', () => {
  it('passes cleanly on current codebase with exit code 0', () => {
    const wsRoot = getWorkspaceRoot();
    const scriptPath = path.join(wsRoot, 'scripts', 'check-invariants.mjs');
    const result = execSync(`node "${scriptPath}"`, {
      cwd: wsRoot,
      encoding: 'utf8',
      env: { ...process.env },
    });
    expect(result).toContain('All static invariants and architectural guards verified successfully');
  }, 30000);
});
