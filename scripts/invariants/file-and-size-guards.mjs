import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { getFilesRecursively, isCodeFile } from './fs-helpers.mjs';

export function runFileAndSizeGuards(rootDir, ideDir, errors, warnings) {
  // 5. Check file length <= 300 lines across all 5 workspaces (apps/*/src, packages/*/src) and scripts/
  const appSrcFiles = getFilesRecursively(path.join(rootDir, 'apps'), (f) =>
    f.includes(`${path.sep}src${path.sep}`) && isCodeFile(f)
  );
  const packageSrcFiles = getFilesRecursively(path.join(rootDir, 'packages'), (f) =>
    f.includes(`${path.sep}src${path.sep}`) && isCodeFile(f)
  );
  const scriptFiles = getFilesRecursively(path.join(rootDir, 'scripts'), isCodeFile);

  for (const file of [...appSrcFiles, ...packageSrcFiles, ...scriptFiles]) {
    if (file.endsWith('.generated.txt')) continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).length;
    if (lines > 300) {
      errors.push(`[FILE-LENGTH] ${path.relative(rootDir, file)} has ${lines} lines (exceeds 300 max)`);
    }
  }

  // 6. Check docs/INVARIANTS.md test references (only when apps/slr-workbench exists)
  const invariantsDocPath = path.join(rootDir, 'docs', 'INVARIANTS.md');
  if (fs.existsSync(ideDir)) {
    if (!fs.existsSync(invariantsDocPath)) {
      errors.push('[MISSING-DOC] docs/INVARIANTS.md does not exist');
    } else {
      const content = fs.readFileSync(invariantsDocPath, 'utf8');
      const testRefRegex = /`([^`]+\.test\.ts)`/g;
      let match;
      let refCount = 0;
      while ((match = testRefRegex.exec(content)) !== null) {
        refCount += 1;
        const testRelPath = match[1];
        const testFullPath = path.join(rootDir, testRelPath);
        if (!fs.existsSync(testFullPath)) {
          errors.push(`[INVALID-INVARIANT-REF] Test file referenced in docs/INVARIANTS.md does not exist: ${testRelPath}`);
        } else {
          const testContent = fs.readFileSync(testFullPath, 'utf8');
          if (!/\b(it|test)\s*\(/.test(testContent)) {
            errors.push(`[EMPTY-INVARIANT-TEST] Referenced test file contains no test cases: ${testRelPath}`);
          }
        }
      }
      if (refCount < 10) {
        errors.push(`[INSUFFICIENT-INVARIANTS] Expected at least 10 verified test references in docs/INVARIANTS.md, found ${refCount}`);
      }
    }
  }

  // 7. Check git config core.hooksPath
  try {
    const hooksPath = execSync('git config core.hooksPath', { encoding: 'utf8' }).trim();
    if (hooksPath !== '.githooks') {
      warnings.push(`WARNING: Git core.hooksPath is set to '${hooksPath}' (expected '.githooks'). Run 'npm run setup:hooks' to configure.`);
    }
  } catch {
    warnings.push("WARNING: Git core.hooksPath is not set. Run 'npm run setup:hooks' to enable pre-commit hook.");
  }
}
