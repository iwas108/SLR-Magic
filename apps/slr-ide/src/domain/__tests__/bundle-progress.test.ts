import { describe, expect, it } from 'vitest';
import {
  computeWeightedBundlePercent,
  formatBundleBytes,
  formatBundleElapsed,
  getBundleProgressSteps,
  isBundleProgressActive,
  MANIFEST_BUNDLE_STEPS,
  ZIP_BUNDLE_STEPS,
  type BundleProgressPhase,
  type BundleProgressStepDef,
} from '../reporting/bundle-progress';

describe('bundle-progress domain helpers', () => {
  it('returns weighted step lists summing to 100 for zip and manifest', () => {
    const zipSteps = getBundleProgressSteps('zip');
    const manifestSteps = getBundleProgressSteps('manifest');

    expect(zipSteps).toBe(ZIP_BUNDLE_STEPS);
    expect(manifestSteps).toBe(MANIFEST_BUNDLE_STEPS);
    expect(zipSteps).toHaveLength(13);
    expect(manifestSteps).toHaveLength(10);

    const zipWeight = zipSteps.reduce((acc, s) => acc + s.weight, 0);
    const manifestWeight = manifestSteps.reduce((acc, s) => acc + s.weight, 0);
    expect(zipWeight).toBe(100);
    expect(manifestWeight).toBe(100);
  });

  it('computes weighted bundle percent across all boundary and interpolation cases', () => {
    expect(computeWeightedBundlePercent([], 0, 0.5)).toBe(0);

    const zeroWeightSteps: BundleProgressStepDef[] = [
      { key: 'prisma_diagram', label: 'A', weight: 0 },
    ];
    expect(computeWeightedBundlePercent(zeroWeightSteps, 0, 0.5)).toBe(0);

    expect(computeWeightedBundlePercent(ZIP_BUNDLE_STEPS, ZIP_BUNDLE_STEPS.length, 0)).toBe(100);
    expect(computeWeightedBundlePercent(ZIP_BUNDLE_STEPS, ZIP_BUNDLE_STEPS.length + 2, 0.5)).toBe(100);
    expect(computeWeightedBundlePercent(ZIP_BUNDLE_STEPS, -3, -0.5)).toBe(0);
    expect(computeWeightedBundlePercent(ZIP_BUNDLE_STEPS, 0, Number.NaN)).toBe(0);

    // Step 0 has weight 6 -> halfway is 3%
    expect(computeWeightedBundlePercent(ZIP_BUNDLE_STEPS, 0, 0.5)).toBe(3);
    // Step 1 starts at 6%
    expect(computeWeightedBundlePercent(ZIP_BUNDLE_STEPS, 1, 0)).toBe(6);
    // Last step even with subFraction > 1 clamps to 99 while active
    expect(computeWeightedBundlePercent(ZIP_BUNDLE_STEPS, ZIP_BUNDLE_STEPS.length - 1, 2)).toBe(99);
  });

  it('identifies active vs terminal phases', () => {
    const phases: ReadonlyArray<{ phase: BundleProgressPhase; active: boolean }> = [
      { phase: 'STARTING', active: true },
      { phase: 'BUILDING', active: true },
      { phase: 'FINALIZING', active: true },
      { phase: 'DONE', active: false },
      { phase: 'CANCELLED', active: false },
      { phase: 'ERROR', active: false },
    ];
    for (const p of phases) {
      expect(isBundleProgressActive(p.phase)).toBe(p.active);
    }
  });

  it('formats elapsed milliseconds as M:SS', () => {
    expect(formatBundleElapsed(-500)).toBe('0:00');
    expect(formatBundleElapsed(Number.NaN)).toBe('0:00');
    expect(formatBundleElapsed(0)).toBe('0:00');
    expect(formatBundleElapsed(999)).toBe('0:00');
    expect(formatBundleElapsed(8000)).toBe('0:08');
    expect(formatBundleElapsed(65000)).toBe('1:05');
  });

  it('formats byte counts in B, KB, and MB', () => {
    expect(formatBundleBytes(-10)).toBe('0 B');
    expect(formatBundleBytes(Number.POSITIVE_INFINITY)).toBe('0 B');
    expect(formatBundleBytes(0)).toBe('0 B');
    expect(formatBundleBytes(512)).toBe('512 B');
    expect(formatBundleBytes(1024)).toBe('1.0 KB');
    expect(formatBundleBytes(723996)).toBe('707.0 KB');
    expect(formatBundleBytes(2621440)).toBe('2.50 MB');
  });
});
