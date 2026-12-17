import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface VerificationPackWriteResult {
  readonly outputDir: string;
  readonly relativeOutputDir: string;
  readonly files: readonly [
    'includes.json',
    'includes.csv',
    'decisions_since.json',
    'decisions_since.csv',
    'tiebreak_check.json',
  ];
}

function resolveRepoRoot(): string {
  const custom = process.env.SLR_REPO_ROOT;
  if (custom && custom.trim().length > 0) {
    return path.resolve(custom.trim());
  }
  const moduleDir =
    typeof __dirname !== 'undefined'
      ? __dirname
      : path.dirname(fileURLToPath(import.meta.url));
  for (const seed of [moduleDir, process.cwd()]) {
    let cur = path.resolve(/*turbopackIgnore: true*/ seed);
    while (true) {
      if (
        fs.existsSync(path.join(cur, 'package.json')) &&
        fs.existsSync(path.join(cur, '.git'))
      ) {
        return cur;
      }
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  }
  return path.resolve(/*turbopackIgnore: true*/ process.cwd());
}

export function writeVerificationPackFiles(params: {
  readonly dateStamp: string;
  readonly includesJson: string;
  readonly includesCsv: string;
  readonly decisionsSinceJson: string;
  readonly decisionsSinceCsv: string;
  readonly tiebreakCheckJson: string;
  readonly exportsRootDir?: string;
}): VerificationPackWriteResult {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.dateStamp)) {
    throw new Error(`Invalid verification pack date stamp: '${params.dateStamp}'.`);
  }
  const repoRoot = resolveRepoRoot();
  const rootDir =
    params.exportsRootDir ??
    (process.env.SLR_EXPORTS_ROOT?.trim() || path.join(repoRoot, 'exports'));
  const folderName = `verification_${params.dateStamp}`;
  const outputDir = path.join(rootDir, folderName);

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, 'includes.json'), params.includesJson, 'utf8');
  fs.writeFileSync(path.join(outputDir, 'includes.csv'), params.includesCsv, 'utf8');
  fs.writeFileSync(path.join(outputDir, 'decisions_since.json'), params.decisionsSinceJson, 'utf8');
  fs.writeFileSync(path.join(outputDir, 'decisions_since.csv'), params.decisionsSinceCsv, 'utf8');
  fs.writeFileSync(path.join(outputDir, 'tiebreak_check.json'), params.tiebreakCheckJson, 'utf8');

  return {
    outputDir,
    relativeOutputDir: `exports/${folderName}/`,
    files: [
      'includes.json',
      'includes.csv',
      'decisions_since.json',
      'decisions_since.csv',
      'tiebreak_check.json',
    ],
  };
}
