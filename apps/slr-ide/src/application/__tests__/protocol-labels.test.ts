import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function getAllSourceFiles(dir: string): string[] {
  const results: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__' && entry.name !== 'node_modules') {
        results.push(...getAllSourceFiles(fullPath));
      }
    } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))) {
      results.push(fullPath);
    }
  }

  return results;
}

describe('Protocol Labels & UI Enum Conformance (Checkpoint C.3 Fix 7)', () => {
  const srcDir = path.resolve(__dirname, '../../');
  const allFiles = getAllSourceFiles(srcDir);
  const uiDir = path.resolve(__dirname, '../../ui');
  const uiFiles = getAllSourceFiles(uiDir);

  it('fails on any EC-\\d or QA-\\d followed by label text in app/src/ outside protocol loader and prompt files', () => {
    // Regex matches EC-N or QA-N followed by colon, or EC-N/QA-N followed by capitalized label title text
    // (excluding ranges like EC-1 to EC-9, EC-1..EC-4, and lowercase prose like "EC-3 for Stage 1")
    const labelRegex = /(?<!(?:to|\.{2})\s*)(?:EC|QA)-\d(?::\s*|\s+)(?!(?:to|through|\.{2})\b)[A-Z]/;
    const allowedFiles = new Set([
      path.resolve(srcDir, 'domain/protocol/protocol-version.ts'),
      path.resolve(srcDir, 'infra/seed/docs-seed-loader.ts'),
      path.resolve(srcDir, 'ui/lib/protocol-criteria.ts'),
    ]);

    const violations: Array<{ file: string; line: number; match: string }> = [];

    for (const file of allFiles) {
      if (allowedFiles.has(path.resolve(file))) continue;
      const content = fs.readFileSync(file, 'utf-8');
      const lines = content.split('\n');

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        if (line.includes('//') && !line.includes('EC-') && !line.includes('QA-')) continue;
        const match = line.match(labelRegex);
        if (match) {
          violations.push({
            file: path.relative(srcDir, file),
            line: i + 1,
            match: match[0],
          });
        }
      }
    }

    expect(
      violations,
      `Found hardcoded EC-\\d or QA-\\d label literals in app/src/: ${JSON.stringify(violations, null, 2)}`
    ).toEqual([]);
  });

  it('fails if raw upper-snake-case enum codes are rendered in JSX in app/src/ui/', () => {
    const rawUpperSnakePattern = />\s*([A-Z0-9]{2,}_[A-Z0-9_]+)\s*</g;
    const violations: Array<{ file: string; line: number; enumFound: string }> = [];

    for (const file of uiFiles) {
      if (!file.endsWith('.tsx')) continue;
      const content = fs.readFileSync(file, 'utf-8');
      const lines = content.split('\n');

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        if (line.includes('//') || line.includes('formatEnumLabel') || line.includes('enum-labels')) {
          continue;
        }

        let match: RegExpExecArray | null;
        while ((match = rawUpperSnakePattern.exec(line)) !== null) {
          const found = match[1]!;
          violations.push({
            file: path.relative(uiDir, file),
            line: i + 1,
            enumFound: found,
          });
        }
      }
    }

    expect(
      violations,
      `Found unformatted enum codes rendered in JSX: ${JSON.stringify(violations, null, 2)}`
    ).toEqual([]);
  });
});
