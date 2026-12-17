import { err, ok, type Result } from '../shared/result';
import { enrichCanonicalRecord } from './dedupe-engine';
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
    (r) => r.canonicalIntoId === null && r.titleNorm.length >= 20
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
  readonly action: 'MERGE_B_INTO_A' | 'KEEP_SEPARATE' | 'SPLIT';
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

  if (input.action === 'MERGE_B_INTO_A') {
    if (input.recordA.canonicalIntoId !== null) {
      return err(
        'CONFLICT',
        `Target record ${input.recordA.id} is already merged into ${input.recordA.canonicalIntoId}.`
      );
    }
    if (
      input.recordA.doiNorm !== null &&
      input.recordB.doiNorm !== null &&
      input.recordA.doiNorm !== input.recordB.doiNorm
    ) {
      return err(
        'CONFLICT',
        `Cannot merge records ${input.recordA.id} and ${input.recordB.id} because they have different DOIs (${input.recordA.doiNorm} vs ${input.recordB.doiNorm}).`
      );
    }

    const enrichedA = enrichCanonicalRecord(
      input.recordA,
      input.recordB,
      input.nowIso
    );
    const mergedB: CanonicalRecord = {
      ...input.recordB,
      canonicalIntoId: input.recordA.id,
      updatedAt: input.nowIso,
    };

    return ok({
      decision: {
        id: input.decisionId,
        projectId: input.projectId,
        recordAId: input.recordA.id,
        recordBId: input.recordB.id,
        similarityScore,
        action: 'MERGE_B_INTO_A',
        actor: 'HUMAN',
        reason: trimmedReason,
        createdAt: input.nowIso,
      },
      updatedRecordA: enrichedA.changed ? enrichedA.record : null,
      updatedRecordB: mergedB,
    });
  }

  if (input.action === 'SPLIT') {
    if (input.recordB.canonicalIntoId !== input.recordA.id) {
      return err(
        'CONFLICT',
        `Record ${input.recordB.id} is not currently merged into ${input.recordA.id}.`
      );
    }
    const splitB: CanonicalRecord = {
      ...input.recordB,
      canonicalIntoId: null,
      updatedAt: input.nowIso,
    };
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
      updatedRecordA: null,
      updatedRecordB: splitB,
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
