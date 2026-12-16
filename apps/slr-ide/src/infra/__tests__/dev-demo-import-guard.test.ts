import fs from 'node:fs';
import { getIdeRoot } from '../paths/workspace-paths';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function getFilesRecursively(dir: string, filter?: (f: string) => boolean): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '.next') {
        files.push(...getFilesRecursively(fullPath, filter));
      }
    } else if (!filter || filter(fullPath)) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('Invariant 13: No demo data in production screens', () => {
  it('forbids importing dev-demo-* outside dev screens and DevUiScreen', () => {
    const rootDir = getIdeRoot();
    const uiDir = path.join(rootDir, 'src', 'ui');
    const uiFiles = getFilesRecursively(uiDir, (f) =>
      /\.(ts|tsx)$/.test(f) && !f.includes('__tests__')
    );

    const violations: string[] = [];

    for (const file of uiFiles) {
      const relPath = path.relative(rootDir, file).replace(/\\/g, '/');

      // No production UI file may import dev-demo-* or test-support
      const content = fs.readFileSync(file, 'utf8');
      const lines = content.split('\n');
      lines.forEach((line, idx) => {
        if (/(?:import|export)\s+.*from\s+['"][^'"]*(?:dev-demo-|test-support)/.test(line)) {
          violations.push(`${relPath}:${idx + 1}: ${line.trim()}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
