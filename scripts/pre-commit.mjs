import { execSync, spawnSync } from 'node:child_process';
import path from 'node:path';

console.log('[pre-commit] Checking staged files...');

let stagedFiles = [];
try {
  const output = execSync('git diff --cached --name-only', { encoding: 'utf8' });
  stagedFiles = output
    .split('\n')
    .map((s) => s.trim().replace(/\\/g, '/'))
    .filter(Boolean);
} catch (err) {
  console.error('[pre-commit] Failed to get staged files:', err);
  process.exit(1);
}

const forbiddenPrefixes = ['data/', 'pdf_library/', 'pdfs/', 'v1-codebase/'];
const forbiddenExtensions = ['.db', '.db-wal', '.db-shm', '.sqlite', '.sqlite3', '.slr', '.slr-archive', '.slr-review', '.slr-viewer'];
const forbiddenErrors = [];

for (const file of stagedFiles) {
  if (path.basename(file).startsWith('.env') && path.basename(file) !== '.env.example') {
    forbiddenErrors.push(`Forbidden secret or environment file staged: ${file}`);
  }
  for (const prefix of forbiddenPrefixes) {
    if (file.startsWith(prefix)) {
      forbiddenErrors.push(`Forbidden directory path staged: ${file}`);
    }
  }
  if (file.startsWith('backups/') && !file.startsWith('backups/e2e-test/')) {
    forbiddenErrors.push(`Forbidden backup path staged: ${file}`);
  }
  if (forbiddenExtensions.some((ext) => file.toLowerCase().endsWith(ext))) {
    forbiddenErrors.push(`Forbidden database or archive artifact staged: ${file}`);
  }
}

if (forbiddenErrors.length > 0) {
  console.error('\x1b[31m[pre-commit] Commit rejected due to safety violations:\x1b[0m');
  for (const err of forbiddenErrors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('[pre-commit] Running static invariant check...');
const checkResult = spawnSync('node', [path.join(process.cwd(), 'scripts', 'check-invariants.mjs')], {
  stdio: 'inherit',
});

if (checkResult.status !== 0) {
  console.error('\x1b[31m[pre-commit] Invariant check failed. Commit aborted.\x1b[0m');
  process.exit(checkResult.status ?? 1);
}

console.log('\x1b[32m[pre-commit] All pre-commit guards passed.\x1b[0m');
process.exit(0);
