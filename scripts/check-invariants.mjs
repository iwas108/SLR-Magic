import path from 'node:path';
import { runArchitectureGuards } from './invariants/architecture-guards.mjs';
import { runFileAndSizeGuards } from './invariants/file-and-size-guards.mjs';
import { runSecurityAndDocGuards } from './invariants/security-and-doc-guards.mjs';

const rootDir = process.cwd();
const ideDir = path.join(rootDir, 'apps', 'slr-workbench');
const errors = [];
const warnings = [];

runArchitectureGuards(rootDir, ideDir, errors);
runFileAndSizeGuards(rootDir, ideDir, errors, warnings);
runSecurityAndDocGuards(rootDir, ideDir, errors);

for (const w of warnings) {
  console.warn(w);
}

if (errors.length > 0) {
  console.error(`\x1b[31mInvariant check failed with ${errors.length} error(s):\x1b[0m`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
} else {
  console.log('\x1b[32mAll static invariants and architectural guards verified successfully.\x1b[0m');
}
