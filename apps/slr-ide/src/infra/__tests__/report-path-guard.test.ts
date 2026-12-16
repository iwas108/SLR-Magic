import { describe, it, expect } from 'vitest';
// @ts-expect-error untyped mjs script
import { checkL1ForbiddenPaths, doesDiffRequireRealisticE2e, isPathForbiddenAtL1 } from '../../../scripts/report-path-guard.mjs';

describe('report-path-guard L1 forbidden paths per W1_PLAN_REVIEW', () => {
  const forbiddenPaths = [
    // Migrations and schema
    'app/drizzle/migrations/0001_initial.sql',
    'app/src/infra/db/connection.ts',
    'app/src/infra/db/schema.ts',

    // Worker
    'app/src/worker/index.ts',
    'app/src/worker/stale-recovery.ts',
    'app/src/infra/worker/worker-process-manager.ts',

    // LLM
    'app/src/infra/llm/llm-provider.ts',
    'app/src/infra/llm/gemini-client.ts',

    // Run start and execution
    'app/src/application/use-cases/run-use-cases.ts',
    'app/src/application/use-cases/run-executor-use-cases.ts',
    'app/src/application/use-cases/run-stage-helper.ts',
    'app/src/application/use-cases/run-confirmation-tokens.ts',
    'app/src/application/use-cases/run-cost-guard.ts',
    'app/src/application/use-cases/run-preview-use-cases.ts',
    'app/src/domain/screening/prompt-and-cost.ts',

    // Decisions and status
    'app/src/domain/screening/effective-status.ts',
    'app/src/domain/screening/stage1-deriver.ts',
    'app/src/domain/screening/stage2-deriver.ts',
    'app/src/domain/screening/stage3-deriver.ts',
    'app/src/domain/screening/stage4-deriver.ts',
    'app/src/domain/screening/quote-verifier.ts',
    'app/src/domain/screening/quote-text-normalizer.ts',
    'app/src/domain/screening/quote-compact-matcher.ts',
    'app/src/domain/screening/quote-table-matcher.ts',

    // PDF text
    'app/src/infra/fulltext/pdf-extractor.ts',
    'app/src/domain/fulltext/pdf-geometry-join.ts',

    // Protocol
    'app/src/domain/shared/sha256.ts',
    'app/src/domain/protocol/protocol-lineage.ts',
    'app/src/domain/protocol/protocol-freeze.ts',

    // Reporting
    'app/src/domain/reporting/prisma-flow.ts',
    'app/src/application/use-cases/reporting-prisma-query.ts',
    'app/src/application/use-cases/reporting-queries.ts',

    // Prompts
    'docs/prompts_v2/stage1.json',
  ];

  for (const path of forbiddenPaths) {
    it(`identifies '${path}' as forbidden at L1`, () => {
      expect(isPathForbiddenAtL1(path)).toBe(true);
      const res = checkL1ForbiddenPaths([path]);
      expect(res.allowed).toBe(false);
      expect(res.violations.length).toBeGreaterThanOrEqual(1);
    });
  }

  it('permits harmless files at L1 (UI adjustments, standalone test helpers)', () => {
    const allowed = [
      'app/src/ui/screens/review/ReviewStatsBar.tsx',
      'app/src/ui/components/SimpleButton.tsx',
      'app/src/application/__tests__/ui-fix.test.ts',
    ];
    for (const p of allowed) {
      expect(isPathForbiddenAtL1(p)).toBe(false);
    }
    const res = checkL1ForbiddenPaths(allowed);
    expect(res.allowed).toBe(true);
    expect(res.violations).toEqual([]);
  });

  it('rejects diff with > 5 production files at L1', () => {
    const sixFiles = [
      'app/src/ui/screens/a.tsx',
      'app/src/ui/screens/b.tsx',
      'app/src/ui/screens/c.tsx',
      'app/src/ui/screens/d.tsx',
      'app/src/ui/screens/e.tsx',
      'app/src/ui/screens/f.tsx',
    ];
    const res = checkL1ForbiddenPaths(sixFiles);
    expect(res.allowed).toBe(false);
    expect(res.violations.some((v: string) => v.includes('max 5'))).toBe(true);
  });

  it('triggers realistic E2E requirement for worker, run, LLM, cost or PDF text paths', () => {
    expect(doesDiffRequireRealisticE2e(['app/src/worker/index.ts'])).toBe(true);
    expect(doesDiffRequireRealisticE2e(['app/src/infra/llm/llm-provider.ts'])).toBe(true);
    expect(doesDiffRequireRealisticE2e(['app/src/domain/screening/prompt-and-cost.ts'])).toBe(true);
    expect(doesDiffRequireRealisticE2e(['app/src/infra/fulltext/pdf-extractor.ts'])).toBe(true);
    expect(doesDiffRequireRealisticE2e(['app/src/application/use-cases/run-cost-guard.ts'])).toBe(true);
    expect(doesDiffRequireRealisticE2e(['app/src/ui/screens/review/ReviewStatsBar.tsx'])).toBe(false);
  });
});
