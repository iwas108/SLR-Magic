import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { validateRuleFrontmatter } from '../rule-checker.mjs';
import { getFilesRecursively, isCodeFile } from './fs-helpers.mjs';

const FORBIDDEN_SCRAPING_PKGS = new Set([
  'puppeteer',
  'puppeteer-core',
  'selenium-webdriver',
  'undetected-chromedriver',
  'playwright-stealth',
  'curl-impersonate',
  'cloudscraper',
  'drissionpage',
]);

export function runSecurityAndDocGuards(rootDir, ideDir, errors) {
  // 8. Check tamper protection on docs/reports/*.md
  const reportsDir = path.join(rootDir, 'docs', 'reports');
  if (fs.existsSync(reportsDir)) {
    const reportFiles = fs.readdirSync(reportsDir).filter((f) => f.endsWith('.md'));
    for (const file of reportFiles) {
      const fullPath = path.join(reportsDir, file);
      const content = fs.readFileSync(fullPath, 'utf8');
      const hashMatch = content.match(/<!-- FACTS-SHA256:\s*([a-f0-9]{64})\s*-->/i);
      if (!hashMatch) continue;
      const expectedHash = hashMatch[1];
      const startMarker = '<!-- FACTS-BLOCK-START -->';
      const endMarker = '<!-- FACTS-BLOCK-END -->';
      const startIdx = content.indexOf(startMarker);
      const endIdx = content.indexOf(endMarker);
      if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
        errors.push(`[TAMPERED-FACTS] docs/reports/${file}: Missing facts block markers`);
        continue;
      }
      const factsBlock = content.slice(startIdx + startMarker.length, endIdx);
      const normalized = factsBlock.replace(/\r\n/g, '\n').split('\n').map((l) => l.trimEnd()).join('\n').trim();
      const actualHash = crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
      if (actualHash !== expectedHash) {
        errors.push(`[TAMPERED-FACTS] docs/reports/${file}: Facts block SHA-256 does not match declared hash.`);
      }
    }
  }

  // 9. Check rule frontmatter in .agents/rules/*.md
  const rulesDir = path.join(rootDir, '.agents', 'rules');
  if (fs.existsSync(rulesDir)) {
    for (const file of fs.readdirSync(rulesDir).filter((f) => f.endsWith('.md'))) {
      const fullPath = path.join(rulesDir, file);
      const res = validateRuleFrontmatter(fs.readFileSync(fullPath, 'utf8'), `.agents/rules/${file}`, fs.statSync(fullPath).size);
      if (!res.valid) errors.push(...res.errors);
    }
  }

  // 10. [FORBIDDEN-SCRAPING-DEP]
  const pkgJsonPaths = [
    path.join(rootDir, 'package.json'),
    ...getFilesRecursively(path.join(rootDir, 'apps'), (f) => path.basename(f) === 'package.json'),
    ...getFilesRecursively(path.join(rootDir, 'packages'), (f) => path.basename(f) === 'package.json'),
  ];
  for (const pkgPath of pkgJsonPaths) {
    if (!fs.existsSync(pkgPath)) continue;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies };
    for (const depName of Object.keys(allDeps)) {
      if (FORBIDDEN_SCRAPING_PKGS.has(depName.toLowerCase())) {
        errors.push(`[FORBIDDEN-SCRAPING-DEP] ${path.relative(rootDir, pkgPath)} declares forbidden scraping package '${depName}'`);
      }
    }
  }

  const pythonFiles = [
    ...getFilesRecursively(path.join(rootDir, 'apps'), (f) => f.endsWith('.py')),
    ...getFilesRecursively(path.join(rootDir, 'packages'), (f) => f.endsWith('.py')),
  ];
  for (const pyFile of pythonFiles) {
    errors.push(`[FORBIDDEN-SCRAPING-DEP] Unexpected Python script in v2 workspace: ${path.relative(rootDir, pyFile)}`);
  }

  // 11. [FORBIDDEN-LEGACY-V1]
  const codeFilesSrc = getFilesRecursively(path.join(ideDir, 'src'), isCodeFile);
  const packageSrcFiles = getFilesRecursively(path.join(rootDir, 'packages'), (f) =>
    f.includes(`${path.sep}src${path.sep}`) && isCodeFile(f)
  );
  for (const file of [...codeFilesSrc, ...packageSrcFiles]) {
    const relPath = path.relative(rootDir, file).replace(/\\/g, '/');
    const content = fs.readFileSync(file, 'utf8');
    if (/umbrellanizer/i.test(content)) errors.push(`[FORBIDDEN-LEGACY-V1] ${relPath} references deprecated Umbrellanizer`);
    if (/CAST\s*\(\s*Project_ID\s+AS\s+TEXT\s*\)/i.test(content)) errors.push(`[FORBIDDEN-LEGACY-V1] ${relPath} uses v1 CAST(Project_ID AS TEXT) shim`);
    if (/v1-sqlite-importer/i.test(content)) errors.push(`[FORBIDDEN-LEGACY-V1] ${relPath} references removed v1-sqlite-importer`);
  }

  // 12. [FORBIDDEN-AI-DECISION-BYPASS]
  for (const file of codeFilesSrc) {
    const relPath = path.relative(rootDir, file).replace(/\\/g, '/');
    const content = fs.readFileSync(file, 'utf8');
    if (
      relPath !== 'apps/slr-workbench/src/infra/repositories/hitl-decision-repository.ts' &&
      relPath !== 'apps/slr-workbench/src/infra/db/schema-hitl.ts' &&
      relPath !== 'apps/slr-workbench/src/infra/db/schema.ts'
    ) {
      if (content.includes('hitlDecisionsTable') || /insert\s+into\s+hitl_decisions\b/i.test(content)) {
        errors.push(`[FORBIDDEN-AI-DECISION-BYPASS] ${relPath}: direct write/reference to hitlDecisionsTable or hitl_decisions is prohibited outside HitlDecisionRepository.`);
      }
    }
    if (
      relPath.startsWith('apps/slr-workbench/src/infra/llm/') ||
      relPath.startsWith('apps/slr-workbench/src/application/use-cases/model-consistency-')
    ) {
      if (/hitl-decision-repository|hitl-track-/.test(content)) {
        errors.push(`[FORBIDDEN-AI-DECISION-BYPASS] ${relPath}: AI runner/consistency modules cannot import HITL decision writers.`);
      }
    }
  }
}
