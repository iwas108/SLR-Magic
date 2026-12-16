import { err, ok, type Result } from '../shared/result';
import type { SampleStage, SampleType } from './types';

export interface DrawSampleInput {
  readonly populationRecordIds: readonly string[];
  readonly targetSize: number;
  readonly seed: string;
}

export interface DrawSampleOutput {
  readonly selectedRecordIds: readonly string[];
  readonly populationSize: number;
  readonly targetSize: number;
  readonly seed: string;
}

export function hashSeedToUint32(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function createMulberry32Prng(seedUint32: number): () => number {
  let state = seedUint32 >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function computeSeededPermutation(
  populationRecordIds: readonly string[],
  seed: string
): Result<readonly string[]> {
  const cleanSeed = seed.trim();
  if (!cleanSeed) {
    return err(
      'VALIDATION_ERROR',
      'Sample seed is required (no silent defaults).'
    );
  }
  const uniquePopulation = Array.from(new Set(populationRecordIds)).sort();
  if (uniquePopulation.length === 0) {
    return err(
      'VALIDATION_ERROR',
      'Sample population is empty; cannot draw a sample.'
    );
  }

  const prng = createMulberry32Prng(hashSeedToUint32(cleanSeed));
  const pool = [...uniquePopulation];
  for (let i = 0; i < pool.length; i += 1) {
    const remaining = pool.length - i;
    const j = i + Math.floor(prng() * remaining);
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }
  return ok(pool);
}

export function drawSeededRandomSample(
  input: DrawSampleInput
): Result<DrawSampleOutput> {
  if (!Number.isInteger(input.targetSize) || input.targetSize <= 0) {
    return err(
      'VALIDATION_ERROR',
      'Target sample size must be a positive integer.'
    );
  }
  const perm = computeSeededPermutation(input.populationRecordIds, input.seed);
  if (!perm.ok) return perm;
  if (input.targetSize > perm.value.length) {
    return err(
      'VALIDATION_ERROR',
      `Target sample size (${input.targetSize}) exceeds available population size (${perm.value.length}).`
    );
  }

  return ok({
    selectedRecordIds: perm.value.slice(0, input.targetSize),
    populationSize: perm.value.length,
    targetSize: input.targetSize,
    seed: input.seed.trim(),
  });
}

export function resolveSampleDefaultStage(sampleType: SampleType): SampleStage {
  switch (sampleType) {
    case 'STAGE1_EXCLUSION_AUDIT':
    case 'STAGE1_PILOT':
    case 'REPEAT_RUN':
    case 'INTRA_RATER':
      return 'STAGE_1';
    case 'STAGE2_PILOT':
    case 'STAGE2_EXCLUSION_AUDIT':
      return 'STAGE_2';
    case 'STAGE3_4_PILOT':
      return 'STAGE_3';
    case 'BLIND_CODING':
    case 'STAGE4_INDEPENDENT_CORE':
      return 'STAGE_4';
  }
}

export interface PopulationCandidate {
  readonly recordId: string;
  readonly isCanonical: boolean;
  readonly stage1AiDecision: 'INCLUDE' | 'EXCLUDE' | null;
  readonly stage1EffectiveDecision: 'INCLUDE' | 'EXCLUDE' | null;
  readonly stage2AiDecision: 'INCLUDE' | 'EXCLUDE' | null;
  readonly stage2EffectiveDecision: 'INCLUDE' | 'EXCLUDE' | null;
  readonly hasStage1HumanStandard: boolean;
  readonly hasStage2HumanStandard: boolean;
}

export function filterPopulationForSample(
  sampleType: SampleType,
  stage: SampleStage,
  candidates: readonly PopulationCandidate[]
): string[] {
  const canonical = candidates.filter((c) => c.isCanonical);
  switch (sampleType) {
    case 'STAGE1_EXCLUSION_AUDIT':
      return canonical
        .filter((c) => c.stage1AiDecision === 'EXCLUDE')
        .map((c) => c.recordId);
    case 'STAGE1_PILOT':
      return canonical.map((c) => c.recordId);
    case 'STAGE2_PILOT':
      return canonical
        .filter((c) => c.stage1EffectiveDecision === 'INCLUDE')
        .map((c) => c.recordId);
    case 'STAGE2_EXCLUSION_AUDIT':
      return canonical
        .filter((c) => c.stage2AiDecision === 'EXCLUDE')
        .map((c) => c.recordId);
    case 'STAGE3_4_PILOT':
      return canonical
        .filter(
          (c) =>
            c.hasStage2HumanStandard && c.stage2EffectiveDecision === 'INCLUDE'
        )
        .map((c) => c.recordId);
    case 'BLIND_CODING':
    case 'STAGE4_INDEPENDENT_CORE':
      return canonical
        .filter(
          (c) =>
            c.stage2EffectiveDecision === 'INCLUDE' ||
            (c.stage2EffectiveDecision === null &&
              c.stage1EffectiveDecision === 'INCLUDE')
        )
        .map((c) => c.recordId);
    case 'REPEAT_RUN':
      return canonical
        .filter((c) =>
          stage === 'STAGE_2'
            ? c.stage2AiDecision !== null
            : c.stage1AiDecision !== null
        )
        .map((c) => c.recordId);
    case 'INTRA_RATER':
      return canonical
        .filter((c) =>
          stage === 'STAGE_2'
            ? c.hasStage2HumanStandard
            : c.hasStage1HumanStandard
        )
        .map((c) => c.recordId);
  }
}
