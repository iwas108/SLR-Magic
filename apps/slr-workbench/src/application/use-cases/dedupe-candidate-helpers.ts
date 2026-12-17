import type { IdentificationUseCaseDeps } from './identification-dto';
import type {
  CanonicalRecord,
  DedupeDecision,
} from '@/domain/identification/types';
import {
  findFuzzyDuplicateCandidates,
  type FuzzyCandidatePair,
} from '@/domain/identification/fuzzy-dedupe';

export function resolveOverviewCandidatePairs(
  deps: IdentificationUseCaseDeps,
  projectId: string,
  records: ReadonlyArray<CanonicalRecord>,
  dedupeDecisions: ReadonlyArray<DedupeDecision>
): ReadonlyArray<FuzzyCandidatePair> {
  const cached = deps.appSettings?.get<{
    candidates: readonly FuzzyCandidatePair[];
  }>(`identification.dedupe_candidates.${projectId}`);

  if (cached && Array.isArray(cached.candidates)) {
    const recById = new Map(records.map((r) => [r.id, r]));
    const decidedSet = new Set<string>();
    for (const d of dedupeDecisions) {
      const pairKey =
        d.recordAId < d.recordBId
          ? `${d.recordAId}::${d.recordBId}`
          : `${d.recordBId}::${d.recordAId}`;
      decidedSet.add(pairKey);
    }
    return cached.candidates.filter((cand) => {
      const a = recById.get(cand.recordAId);
      const b = recById.get(cand.recordBId);
      if (!a || !b || a.canonicalIntoId !== null || b.canonicalIntoId !== null) {
        return false;
      }
      const pairKey = a.id < b.id ? `${a.id}::${b.id}` : `${b.id}::${a.id}`;
      return !decidedSet.has(pairKey);
    });
  }

  return findFuzzyDuplicateCandidates(records, dedupeDecisions, 0.72);
}
