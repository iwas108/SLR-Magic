import { err, ok, type Result } from '../shared/result';
import { enrichCanonicalRecord } from './dedupe-engine';
import { extractFirstAuthorSurname } from './dedupe-record-ops';
import type { CanonicalRecord, DedupeDecision } from './types';

export function computeTitleSimilarity(
  titleNormA: string,
  titleNormB: string
): number {
  if (!titleNormA || !titleNormB) return 0;
  if (titleNormA === titleNormB) return 1;
  if (titleNormA.length < 2 || titleNormB.length < 2) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < titleNormA.length - 1; i += 1) {
    const bg = titleNormA.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1); // invariant-ok: bigram frequency counter initialization
  }

  let intersection = 0;
  for (let i = 0; i < titleNormB.length - 1; i += 1) {
    const bg = titleNormB.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0; // invariant-ok: bigram frequency lookup default
    if (count > 0) {
      intersection += 1;
      bigramsA.set(bg, count - 1);
    }
  }

  const totalBigrams = titleNormA.length - 1 + (titleNormB.length - 1);
  return Math.round(((2 * intersection) / totalBigrams) * 10000) / 10000;
}

export interface FuzzyCandidatePair {
  readonly recordAId: string;
  readonly recordBId: string;
  readonly similarityScore: number;
}

export function findFuzzyDuplicateCandidates(
  records: ReadonlyArray<CanonicalRecord>,
  existingDecisions: ReadonlyArray<DedupeDecision>,
  threshold = 0.82
): ReadonlyArray<FuzzyCandidatePair> {
  const active = records.filter(
    (r) => r.canonicalIntoId === null && r.titleNorm.length >= 4
  );

  const pairKey = (a: string, b: string): string =>
    a < b ? `${a}::${b}` : `${b}::${a}`;

  const decidedSet = new Set<string>();
  for (const d of existingDecisions) {
    decidedSet.add(pairKey(d.recordAId, d.recordBId));
  }

  const candidates: FuzzyCandidatePair[] = [];
  for (let i = 0; i < active.length; i += 1) {
    const a = active[i]!;
    for (let j = i + 1; j < active.length; j += 1) {
      const b = active[j]!;

      // Never merge records with two different non-empty DOIs
      if (a.doiNorm !== null && b.doiNorm !== null && a.doiNorm !== b.doiNorm) {
        continue;
      }

      // Skip if years are both present and more than 1 year apart
      if (
        a.year !== null &&
        b.year !== null &&
        Math.abs(a.year - b.year) > 1
      ) {
        continue;
      }

      // Quick length ratio filter before bigram calculation
      const minLen = Math.min(a.titleNorm.length, b.titleNorm.length);
      const maxLen = Math.max(a.titleNorm.length, b.titleNorm.length);
      if (minLen / maxLen < threshold * 0.85) {
        continue;
      }

      if (decidedSet.has(pairKey(a.id, b.id))) {
        continue;
      }

      if (a.titleNorm.length < 20 || b.titleNorm.length < 20) {
        if (a.year === null || b.year === null || a.year !== b.year) continue;
        const sA = extractFirstAuthorSurname(a.authors);
        const sB = extractFirstAuthorSurname(b.authors);
        if (sA.length < 2 || sA !== sB) continue;
      }

      const score = computeTitleSimilarity(a.titleNorm, b.titleNorm);
      if (score >= threshold) {
        candidates.push({
          recordAId: a.id,
          recordBId: b.id,
          similarityScore: score,
        });
      }
    }
  }

  return candidates.sort((x, y) => y.similarityScore - x.similarityScore);
}

export interface ResolveDedupeDecisionInput {
  readonly projectId: string;
  readonly recordA: CanonicalRecord;
  readonly recordB: CanonicalRecord;
  readonly action: 'MERGE_B_INTO_A' | 'MERGE_A_INTO_B' | 'KEEP_SEPARATE' | 'SPLIT';
  readonly reason: string;
  readonly nowIso: string;
  readonly decisionId: string;
}

export interface ResolveDedupeDecisionOutput {
  readonly decision: DedupeDecision;
  readonly updatedRecordA: CanonicalRecord | null;
  readonly updatedRecordB: CanonicalRecord | null;
}

export function resolveHumanDedupeDecision(
  input: ResolveDedupeDecisionInput
): Result<ResolveDedupeDecisionOutput> {
  if (input.recordA.projectId !== input.projectId || input.recordB.projectId !== input.projectId) {
    return err('VALIDATION_ERROR', 'Records do not belong to this project.');
  }
  if (input.recordA.id === input.recordB.id) {
    return err('VALIDATION_ERROR', 'Cannot merge or compare a record with itself.');
  }
  const trimmedReason = input.reason.trim();
  if (!trimmedReason) {
    return err(
      'VALIDATION_ERROR',
      `A reason is required for deduplication action ${input.action} (records ${input.recordA.id}, ${input.recordB.id}).`
    );
  }

  const similarityScore = computeTitleSimilarity(
    input.recordA.titleNorm,
    input.recordB.titleNorm
  );

  if (input.action === 'MERGE_B_INTO_A' || input.action === 'MERGE_A_INTO_B') {
    const keepA = input.action === 'MERGE_B_INTO_A';
    const target = keepA ? input.recordA : input.recordB;
    const dup = keepA ? input.recordB : input.recordA;
    if (target.canonicalIntoId !== null) {
      return err(
        'CONFLICT',
        `Target record ${target.id} is already merged into ${target.canonicalIntoId}.`
      );
    }
    if (
      target.doiNorm !== null &&
      dup.doiNorm !== null &&
      target.doiNorm !== dup.doiNorm
    ) {
      return err(
        'CONFLICT',
        `Cannot merge records ${target.id} and ${dup.id} because they have different DOIs (${target.doiNorm} vs ${dup.doiNorm}).`
      );
    }

    const enrichedTarget = enrichCanonicalRecord(target, dup, input.nowIso);
    const mergedDup: CanonicalRecord = {
      ...dup,
      canonicalIntoId: target.id,
      updatedAt: input.nowIso,
    };

    return ok({
      decision: {
        id: input.decisionId,
        projectId: input.projectId,
        recordAId: input.recordA.id,
        recordBId: input.recordB.id,
        similarityScore,
        action: input.action,
        actor: 'HUMAN',
        reason: trimmedReason,
        createdAt: input.nowIso,
      },
      updatedRecordA: keepA ? (enrichedTarget.changed ? enrichedTarget.record : null) : mergedDup,
      updatedRecordB: keepA ? mergedDup : (enrichedTarget.changed ? enrichedTarget.record : null),
    });
  }

  if (input.action === 'SPLIT') {
    const bMergedIntoA = input.recordB.canonicalIntoId === input.recordA.id;
    const aMergedIntoB = input.recordA.canonicalIntoId === input.recordB.id;
    if (!bMergedIntoA && !aMergedIntoB) {
      return err(
        'CONFLICT',
        `Records ${input.recordA.id} and ${input.recordB.id} are not currently merged into each other.`
      );
    }
    return ok({
      decision: {
        id: input.decisionId,
        projectId: input.projectId,
        recordAId: input.recordA.id,
        recordBId: input.recordB.id,
        similarityScore,
        action: 'SPLIT',
        actor: 'HUMAN',
        reason: trimmedReason,
        createdAt: input.nowIso,
      },
      updatedRecordA: aMergedIntoB ? { ...input.recordA, canonicalIntoId: null, updatedAt: input.nowIso } : null,
      updatedRecordB: bMergedIntoA ? { ...input.recordB, canonicalIntoId: null, updatedAt: input.nowIso } : null,
    });
  }

  return ok({
    decision: {
      id: input.decisionId,
      projectId: input.projectId,
      recordAId: input.recordA.id,
      recordBId: input.recordB.id,
      similarityScore,
      action: 'KEEP_SEPARATE',
      actor: 'HUMAN',
      reason: trimmedReason,
      createdAt: input.nowIso,
    },
    updatedRecordA: null,
    updatedRecordB: null,
  });
}
