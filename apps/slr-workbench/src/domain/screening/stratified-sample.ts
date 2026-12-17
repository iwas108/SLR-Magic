import { err, ok, type Result } from '../shared/result';
import { createMulberry32Prng, hashSeedToUint32 } from '../validation/sampling';

export interface StratifiedSampleCandidate {
  readonly id: string;
  readonly searchArm: string;
}

export interface StratumSampleSummary {
  readonly arm: string;
  readonly populationCount: number;
  readonly selectedCount: number;
}

export interface DrawStratifiedRandomSampleInput {
  readonly candidates: readonly StratifiedSampleCandidate[];
  readonly targetSize: number;
  readonly seed: string;
}

export interface DrawStratifiedRandomSampleOutput {
  readonly selectedRecordIds: readonly string[];
  readonly populationSize: number;
  readonly targetSize: number;
  readonly seed: string;
  readonly strata: readonly StratumSampleSummary[];
}

/**
 * Draws a deterministic, search-arm-stratified random sample of records using:
 * 1. Proportional allocation with Largest Remainder (Hamilton) rounding so stratum
 *    sample sizes sum to min(targetSize, populationSize).
 *    Ties in fractional remainders are broken by larger stratum populationCount DESC,
 *    then lexicographically by arm ASC.
 * 2. Within each stratum, candidate record IDs are sorted ascending and shuffled via
 *    Fisher-Yates with a Mulberry32 PRNG seeded from FNV-1a(`${seed}::${arm}`).
 */
export function drawStratifiedRandomSample(
  input: DrawStratifiedRandomSampleInput
): Result<DrawStratifiedRandomSampleOutput> {
  const cleanSeed = input.seed.trim();
  if (!cleanSeed) {
    return err(
      'VALIDATION_ERROR',
      'Sample seed is required for RANDOM_SAMPLE (no silent defaults).'
    );
  }
  if (!Number.isInteger(input.targetSize) || input.targetSize <= 0) {
    return err(
      'VALIDATION_ERROR',
      'Target sample size (N) must be a positive integer.'
    );
  }

  // Deduplicate candidates by id (first seen wins), normalizing empty arm to 'UNASSIGNED'
  const byId = new Map<string, string>();
  for (const c of input.candidates) {
    const cleanId = c.id.trim();
    if (!cleanId || byId.has(cleanId)) continue;
    const arm = c.searchArm.trim() || 'UNASSIGNED';
    byId.set(cleanId, arm);
  }

  const populationSize = byId.size;
  if (populationSize === 0) {
    return ok({
      selectedRecordIds: [],
      populationSize: 0,
      targetSize: 0,
      seed: cleanSeed,
      strata: [],
    });
  }

  // Group sorted IDs by arm
  const armBuckets = new Map<string, string[]>();
  const sortedIds = Array.from(byId.keys()).sort();
  for (const id of sortedIds) {
    const arm = byId.get(id)!;
    const list = armBuckets.get(arm);
    if (list) {
      list.push(id);
    } else {
      armBuckets.set(arm, [id]);
    }
  }

  const sortedArms = Array.from(armBuckets.keys()).sort();
  const effectiveTarget = Math.min(input.targetSize, populationSize);

  // Compute Largest Remainder (Hamilton) quotas per stratum
  const allocations = sortedArms.map((arm) => {
    const ids = armBuckets.get(arm)!;
    const popCount = ids.length;
    if (effectiveTarget === populationSize) {
      return { arm, popCount, floorQuota: popCount, remainder: 0, allocated: popCount };
    }
    const exactQuota = (effectiveTarget * popCount) / populationSize;
    const floorQuota = Math.floor(exactQuota);
    const remainder = exactQuota - floorQuota;
    return { arm, popCount, floorQuota, remainder, allocated: floorQuota };
  });

  if (effectiveTarget < populationSize) {
    const currentSum = allocations.reduce((acc, a) => acc + a.floorQuota, 0);
    const remainingSlots = effectiveTarget - currentSum;
    const rankedByRemainder = [...allocations].sort((a, b) => {
      if (b.remainder !== a.remainder) return b.remainder - a.remainder;
      if (b.popCount !== a.popCount) return b.popCount - a.popCount;
      return a.arm.localeCompare(b.arm);
    });
    for (let i = 0; i < remainingSlots; i += 1) {
      rankedByRemainder[i]!.allocated += 1;
    }
  }

  const selectedSet = new Set<string>();
  const strataSummaries: StratumSampleSummary[] = [];

  for (const alloc of allocations) {
    const pool = [...armBuckets.get(alloc.arm)!];
    const takeCount = alloc.allocated;
    if (takeCount > 0) {
      const prng = createMulberry32Prng(hashSeedToUint32(`${cleanSeed}::${alloc.arm}`));
      for (let i = 0; i < takeCount; i += 1) {
        const remaining = pool.length - i;
        const j = i + Math.floor(prng() * remaining);
        const tmp = pool[i]!;
        pool[i] = pool[j]!;
        pool[j] = tmp;
        selectedSet.add(pool[i]!);
      }
    }
    strataSummaries.push({
      arm: alloc.arm,
      populationCount: alloc.popCount,
      selectedCount: takeCount,
    });
  }

  const selectedRecordIds = sortedIds.filter((id) => selectedSet.has(id));

  return ok({
    selectedRecordIds,
    populationSize,
    targetSize: selectedRecordIds.length,
    seed: cleanSeed,
    strata: strataSummaries,
  });
}
