import fs from 'node:fs';
import path from 'node:path';
import { getIdeRoot } from '../paths/workspace-paths';
import { describe, expect, it } from 'vitest';

function getFilesRecursively(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...getFilesRecursively(fullPath));
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('Invariant: No Gemini imports in src/app or src/api', () => {
  it('ensures web app routes and api handlers never import Gemini SDK or providers directly', () => {
    const ideRoot = getIdeRoot();
    const targetDirs = [
      path.join(ideRoot, 'src', 'app'),
      path.join(ideRoot, 'src', 'api'),
    ];

    const violations: Array<{ file: string; line: number; match: string }> = [];

    for (const dir of targetDirs) {
      const files = getFilesRecursively(dir);
      for (const file of files) {
        const content = fs.readFileSync(file, 'utf-8');
        const lines = content.split('\n');
        lines.forEach((line, idx) => {
          // Detect imports of Google GenAI SDK or Gemini provider implementations
          if (
            /(?:import|export)\s+.*from\s+['"]@google\/(?:genai|generative-ai)['"]/.test(line) ||
            /(?:import|export)\s+.*from\s+['"][^'"]*(?:infra\/llm\/gemini|gemini-interactions-provider|gemini-models-api)['"]/.test(line)
          ) {
            violations.push({
              file: path.relative(process.cwd(), file),
              line: idx + 1,
              match: line.trim(),
            });
          }
        });
      }
    }

    expect(violations).toEqual([]);
  });
});
