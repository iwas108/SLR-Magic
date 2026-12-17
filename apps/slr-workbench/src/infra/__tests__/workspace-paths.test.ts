import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  getBackupRoot,
  getDataRoot,
  getIdeRoot,
  getWorkspaceRoot,
  resolveNodeModuleFile,
} from '../paths/workspace-paths';

describe('workspace-paths', () => {
  it('resolves monorepo workspace root and apps/slr-workbench root cleanly', () => {
    const wsRoot = getWorkspaceRoot();
    const ideRoot = getIdeRoot();
    expect(fs.existsSync(path.join(wsRoot, 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(ideRoot, 'src', 'infra', 'db', 'schema.ts'))).toBe(true);
  });

  it('resolves data root, backup root, and hoisted node_modules files', () => {
    const wsRoot = getWorkspaceRoot();
    expect(getDataRoot()).toBe(path.join(wsRoot, 'data'));
    expect(getBackupRoot()).toBe(path.join(wsRoot, 'backups'));
    const zodPkg = resolveNodeModuleFile('zod/package.json');
    expect(fs.existsSync(zodPkg)).toBe(true);
  });
});
