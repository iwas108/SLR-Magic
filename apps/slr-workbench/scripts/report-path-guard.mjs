// Path guard rules for L1/L2/L3 close-out levels per docs/W1_PLAN_REVIEW.md

export const FORBIDDEN_L1_PATTERNS = [
  // Migrations and schema
  /^app\/drizzle\//,
  /^app\/src\/infra\/db\//,

  // Worker
  /^app\/src\/worker\//,
  /^app\/src\/infra\/worker\//,

  // LLM
  /^app\/src\/infra\/llm\//,

  // Run start and execution
  /(^|\/)run-use-cases\.ts$/,
  /(^|\/)run-executor.*\.ts$/,
  /(^|\/)run-stage-helper\.ts$/,
  /(^|\/)run-confirmation-tokens\.ts$/,
  /(^|\/)run-cost-guard\.ts$/,
  /(^|\/)run-preview-use-cases\.ts$/,
  /^app\/src\/domain\/screening\/prompt-and-cost\.ts$/,

  // Decisions and status
  /(^|\/)effective-status\.ts$/,
  /(^|\/)stage[1-4]-deriver\.ts$/,
  /(^|\/)quote-verifier\.ts$/,
  /(^|\/)quote-text-normalizer\.ts$/,
  /(^|\/)quote-compact-matcher\.ts$/,
  /(^|\/)quote-table-matcher\.ts$/,

  // PDF text
  /^app\/src\/infra\/fulltext\//,
  /^app\/src\/domain\/fulltext\/pdf-geometry-join\./,

  // Protocol
  /^app\/src\/domain\/shared\/sha256\.ts$/,
  /^app\/src\/domain\/protocol\//,

  // Reporting
  /^app\/src\/domain\/reporting\/prisma-/,
  /(^|\/)reporting-prisma-query\.ts$/,
  /(^|\/)reporting-queries\.ts$/,

  // Prompts
  /^docs\/prompts_v2\//,
];

export function isProductionFile(filePath) {
  const normalized = filePath.replace(/\\/g, '/');
  if (!normalized.startsWith('app/src/')) return false;
  if (normalized.includes('/__tests__/')) return false;
  if (normalized.endsWith('.test.ts') || normalized.endsWith('.test.tsx')) return false;
  if (normalized.endsWith('.spec.ts') || normalized.endsWith('.spec.tsx')) return false;
  return true;
}

export function isPathForbiddenAtL1(filePath) {
  const normalized = filePath.replace(/\\/g, '/');
  return FORBIDDEN_L1_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function checkL1ForbiddenPaths(changedFiles) {
  const violations = [];
  let prodFileCount = 0;

  for (const f of changedFiles) {
    const normalized = f.replace(/\\/g, '/');
    if (isPathForbiddenAtL1(normalized)) {
      violations.push(normalized);
    }
    if (isProductionFile(normalized)) {
      prodFileCount += 1;
    }
  }

  if (prodFileCount > 5) {
    violations.push(`Diff touches ${prodFileCount} production files (max 5 at L1)`);
  }

  return {
    allowed: violations.length === 0,
    violations,
    prodFileCount,
  };
}

export const REALISTIC_E2E_TRIGGER_PATTERNS = [
  /^app\/src\/worker\//,
  /^app\/src\/infra\/worker\//,
  /^app\/src\/infra\/llm\//,
  /(^|\/)run-use-cases\.ts$/,
  /(^|\/)run-executor/,
  /(^|\/)run-confirmation-tokens\.ts$/,
  /(^|\/)run-cost-guard\.ts$/,
  /(^|\/)run-preview-use-cases\.ts$/,
  /(^|\/)run-gemini-validator\.ts$/,
  /^app\/src\/domain\/screening\/prompt-and-cost\.ts$/,
  /^app\/src\/infra\/fulltext\//,
  /(^|\/)pdf-extractor/,
];

export function doesDiffRequireRealisticE2e(changedFiles) {
  for (const f of changedFiles) {
    const normalized = f.replace(/\\/g, '/');
    if (REALISTIC_E2E_TRIGGER_PATTERNS.some((pattern) => pattern.test(normalized))) {
      return true;
    }
  }
  return false;
}
