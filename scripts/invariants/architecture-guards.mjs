import fs from 'node:fs';
import path from 'node:path';
import { getFilesRecursively, isCodeFile } from './fs-helpers.mjs';

export function runArchitectureGuards(rootDir, ideDir, errors) {
  // 1. Check ?? 0, || 0, or || <number> in domain and application
  const codeFilesDomainApp = [
    ...getFilesRecursively(path.join(ideDir, 'src', 'domain'), isCodeFile),
    ...getFilesRecursively(path.join(ideDir, 'src', 'application'), isCodeFile),
  ];

  for (const file of codeFilesDomainApp) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      if (/(\?\? 0\b|\|\| 0\b|\|\| \d+\b)/.test(line) && !line.includes('// invariant-ok:')) {
        errors.push(`[INVARIANT-0-FALLBACK] ${path.relative(rootDir, file)}:${idx + 1}: ${line.trim()}`);
      }
    });
  }

  // 2. Check gemini-[0-9] in apps/slr-workbench/src outside tests
  const codeFilesSrc = getFilesRecursively(path.join(ideDir, 'src'), isCodeFile);

  for (const file of codeFilesSrc) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      if (/gemini-[0-9]/.test(line)) {
        errors.push(`[HARDCODED-MODEL] ${path.relative(rootDir, file)}:${idx + 1}: ${line.trim()}`);
      }
    });
  }

  // 3. Check imports of infra/llm/gemini-* outside worker, infra/container.ts, and infra/llm
  for (const file of codeFilesSrc) {
    const relPath = path.relative(rootDir, file).replace(/\\/g, '/');
    if (
      relPath.startsWith('apps/slr-workbench/src/worker/') ||
      relPath.startsWith('apps/slr-workbench/src/infra/llm/') ||
      relPath === 'apps/slr-workbench/src/infra/container.ts'
    ) {
      continue;
    }
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      if (
        /(?:import|export)\s+.*from\s+['"][^'"]*(?:infra\/llm\/gemini|gemini-interactions-provider|gemini-models-api)['"]/.test(line) ||
        /(?:import|export)\s+.*from\s+['"]@google\/(?:genai|generative-ai)['"]/.test(line)
      ) {
        errors.push(`[UNAUTHORIZED-GEMINI-IMPORT] ${relPath}:${idx + 1}: ${line.trim()}`);
      }
    });
  }

  // 3b. Check no mock/demo/test-support imports or 'MOCK'/mock-stage literals in ui, app, or application
  const noMockDirs = ['ui', 'app', 'application'].flatMap((sub) =>
    getFilesRecursively(path.join(ideDir, 'src', sub), isCodeFile)
  );
  for (const file of noMockDirs) {
    const relPath = path.relative(rootDir, file).replace(/\\/g, '/');
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      if (
        /(?:import|export)\s+.*from\s+['"][^'"]*(?:test-support|mock-stage|mock-llm-provider|MockLlmProvider|simulated-|dev-demo-)/.test(line)
      ) {
        errors.push(`[MOCK-OR-DEMO-IMPORT] ${relPath}:${idx + 1}: ${line.trim()}`);
      }
      if (/['"]MOCK['"]|mock-stage/.test(line)) {
        errors.push(`[MOCK-LITERAL] ${relPath}:${idx + 1}: ${line.trim()}`);
      }
    });
  }

  // 3c. Check fileTextsTable or direct file_texts SQL access outside fulltext repository
  for (const file of codeFilesSrc) {
    const relPath = path.relative(rootDir, file).replace(/\\/g, '/');
    if (
      relPath === 'apps/slr-workbench/src/infra/repositories/fulltext-repository.ts' ||
      relPath === 'apps/slr-workbench/src/infra/repositories/fulltext-mappers.ts' ||
      relPath === 'apps/slr-workbench/src/infra/db/schema-fulltext.ts' ||
      relPath === 'apps/slr-workbench/src/infra/db/schema.ts'
    ) {
      continue;
    }
    const content = fs.readFileSync(file, 'utf8');
    if (content.includes('fileTextsTable') || /from\s+file_texts\b/i.test(content)) {
      errors.push(`[UNVERSIONED-FILETEXTS-READ] ${relPath}: direct access to fileTextsTable or file_texts is prohibited. Read through FulltextRepository.`);
    }
  }

  // 4. Check updateRunStatusAndCounters calls with completedJobs or failedJobs
  const allTsFiles = getFilesRecursively(path.join(ideDir, 'src'), (f) => /\.(ts|tsx)$/.test(f));
  for (const file of allTsFiles) {
    const content = fs.readFileSync(file, 'utf8');
    if (content.includes('updateRunStatusAndCounters')) {
      const regex = /updateRunStatusAndCounters\s*\([^,]+,\s*\{[^}]*(?:completedJobs|failedJobs)[^}]*\}/g;
      if (regex.test(content)) {
        errors.push(`[STALE-COUNTER-PATCH] ${path.relative(rootDir, file)} calls updateRunStatusAndCounters with completedJobs/failedJobs`);
      }
    }
  }
}
