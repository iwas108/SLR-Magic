import fs from 'node:fs';
import path from 'node:path';

export const IGNORED_DIRS = new Set([
  'node_modules',
  '.next',
  '.next-build',
  '.next-e2e',
  'dist',
  'coverage',
  '__tests__',
]);

export function getFilesRecursively(dir, filter) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) {
        files.push(...getFilesRecursively(fullPath, filter));
      }
    } else if (!filter || filter(fullPath)) {
      files.push(fullPath);
    }
  }
  return files;
}

export const isCodeFile = (f) =>
  /\.(ts|tsx|js|jsx|mjs)$/.test(f) &&
  !f.includes('__tests__') &&
  !/\.(test|spec)\.(ts|tsx|js|jsx|mjs)$/.test(f);
