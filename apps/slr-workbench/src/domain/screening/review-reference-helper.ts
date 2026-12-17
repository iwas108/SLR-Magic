import type { ReferenceDecision } from '@/domain/identification/types';

export function normalizeDecision(
  raw: string | null | undefined
): 'INCLUDE' | 'EXCLUDE' | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  if (['INCLUDE', 'INCLUDED', 'PASS', 'KEEP'].includes(upper)) return 'INCLUDE';
  if (['EXCLUDE', 'EXCLUDED', 'REJECT', 'DROP'].includes(upper)) return 'EXCLUDE';
  return null;
}

export function findReferenceDecisionForStage(
  refs: readonly ReferenceDecision[],
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3'
): ReferenceDecision | null {
  const exact = refs.find((r) => r.stage === stage);
  if (exact) return exact;

  if (stage === 'STAGE_1') {
    const s2OrS3 = refs.find((r) => r.stage === 'STAGE_2' || r.stage === 'STAGE_3');
    if (s2OrS3) {
      return {
        ...s2OrS3,
        stage: 'STAGE_1',
        decision: 'INCLUDE',
        exclusionCode: null,
      };
    }
  }

  return null;
}
