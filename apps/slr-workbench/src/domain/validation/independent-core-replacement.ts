import { err, ok, type Result } from '../shared/result';
import { computeSeededPermutation } from './sampling';
import type { ReplacementPopulationSource, SampleMemberRecord } from './types';

export type { ReplacementPopulationSource };

export interface SampleMemberWithdrawalEvent {
  readonly recordId: string;
  readonly sampleOrder: number;
  readonly status: 'WITHDRAWN_INELIGIBLE';
  readonly reason: string;
  readonly withdrawnAt: string;
}

export interface SampleMemberReplacementEvent {
  readonly recordId: string;
  readonly sampleOrder: number;
  readonly replacesSampleOrder: number | null;
  readonly replacesRecordId: string | null;
  readonly populationSource: ReplacementPopulationSource | null;
  readonly reason: string;
  readonly permutationIndex: number;
  readonly drawnAt: string;
}

export interface IndependentCoreRosterEntry {
  readonly sampleOrder: number;
  readonly recordId: string;
  readonly shortId: string;
  readonly title: string;
  readonly drawRole: 'ORIGINAL' | 'REPLACEMENT';
  readonly drawStatus: 'ACTIVE' | 'WITHDRAWN_INELIGIBLE';
  readonly replacesSampleOrder: number | null;
  readonly replacesRecordId: string | null;
  readonly populationSource: ReplacementPopulationSource | null;
  readonly reason: string | null;
  readonly drawnAt: string;
  readonly withdrawnAt: string | null;
}

export function verifiesOriginalDrawOrder(params: {
  readonly candidatePopulationIds: readonly string[];
  readonly seed: string;
  readonly originalDrawnMembers: readonly Pick<SampleMemberRecord, 'recordId' | 'sampleOrder'>[];
}): boolean {
  const sorted = [...params.originalDrawnMembers].sort((a, b) => a.sampleOrder - b.sampleOrder);
  if (sorted.length === 0) return false;
  const perm = computeSeededPermutation(params.candidatePopulationIds, params.seed);
  if (!perm.ok || perm.value.length < sorted.length) return false;
  for (let i = 0; i < sorted.length; i += 1) {
    if (perm.value[i] !== sorted[i]!.recordId) return false;
  }
  return true;
}

export function buildIndependentCoreRoster(params: {
  readonly members: readonly SampleMemberRecord[];
  readonly withdrawals: readonly SampleMemberWithdrawalEvent[];
  readonly replacements: readonly SampleMemberReplacementEvent[];
  readonly titleByRecordId: ReadonlyMap<string, string>;
}): IndependentCoreRosterEntry[] {
  const withdrawalByRecord = new Map(params.withdrawals.map((w) => [w.recordId, w]));
  const replacementByRecord = new Map(params.replacements.map((r) => [r.recordId, r]));

  return [...params.members]
    .sort((a, b) => a.sampleOrder - b.sampleOrder)
    .map((m) => {
      const w = withdrawalByRecord.get(m.recordId);
      const rep = replacementByRecord.get(m.recordId);
      return {
        sampleOrder: m.sampleOrder,
        recordId: m.recordId,
        shortId: m.recordId.slice(-8),
        title: params.titleByRecordId.get(m.recordId) ?? m.recordId,
        drawRole: rep ? 'REPLACEMENT' : 'ORIGINAL',
        drawStatus: w ? 'WITHDRAWN_INELIGIBLE' : 'ACTIVE',
        replacesSampleOrder: rep?.replacesSampleOrder ?? null,
        replacesRecordId: rep?.replacesRecordId ?? null,
        populationSource: rep?.populationSource ?? null,
        reason: w ? w.reason : (rep ? rep.reason : null),
        drawnAt: m.createdAt,
        withdrawnAt: w?.withdrawnAt ?? null,
      };
    });
}

export interface PlannedReplacementMember {
  readonly recordId: string;
  readonly sampleOrder: number;
  readonly replacesSampleOrder: number | null;
  readonly replacesRecordId: string | null;
  readonly reason: string;
  readonly permutationIndex: number;
}

export interface PlanIndependentCoreReplacementsResult {
  readonly withdrawals: ReadonlyArray<{
    readonly recordId: string;
    readonly sampleOrder: number;
    readonly reason: string;
  }>;
  readonly replacements: readonly PlannedReplacementMember[];
  readonly activeCountAfter: number;
  readonly shortfall: number;
}

function collectSeededReplacementCandidates(params: {
  readonly seed: string;
  readonly basePopulationRecordIds: readonly string[];
  readonly currentStage2IncludeIds: readonly string[];
  readonly alreadyUsedIds: ReadonlySet<string>;
  readonly excludedIds: ReadonlySet<string>;
  readonly neededCount: number;
}): Result<ReadonlyArray<{ readonly recordId: string; readonly permutationIndex: number }>> {
  const perm = computeSeededPermutation(params.basePopulationRecordIds, params.seed);
  if (!perm.ok) return err(perm.code, perm.error);

  const includeSet = new Set(params.currentStage2IncludeIds);
  const picked: Array<{ recordId: string; permutationIndex: number }> = [];
  const pickedSet = new Set<string>();

  const isEligible = (id: string): boolean =>
    includeSet.has(id) &&
    !params.alreadyUsedIds.has(id) &&
    !params.excludedIds.has(id) &&
    !pickedSet.has(id);

  perm.value.forEach((id, idx) => {
    if (picked.length >= params.neededCount) return;
    if (isEligible(id)) {
      picked.push({ recordId: id, permutationIndex: idx });
      pickedSet.add(id);
    }
  });

  if (picked.length < params.neededCount) {
    const baseSet = new Set(params.basePopulationRecordIds);
    const overflow = params.currentStage2IncludeIds.filter((id) => !baseSet.has(id) && isEligible(id));
    if (overflow.length > 0) {
      const overflowPerm = computeSeededPermutation(overflow, `${params.seed}:overflow`);
      if (overflowPerm.ok) {
        overflowPerm.value.forEach((id, idx) => {
          if (picked.length >= params.neededCount) return;
          if (isEligible(id)) {
            picked.push({ recordId: id, permutationIndex: perm.value.length + idx });
            pickedSet.add(id);
          }
        });
      }
    }
  }

  return ok(picked);
}

export function planIndependentCoreReplacements(input: {
  readonly seed: string;
  readonly targetSize: number;
  readonly existingMembers: readonly SampleMemberRecord[];
  readonly existingWithdrawals: readonly SampleMemberWithdrawalEvent[];
  readonly existingReplacements: readonly SampleMemberReplacementEvent[];
  readonly basePopulationRecordIds: readonly string[];
  readonly currentStage2IncludeIds: readonly string[];
  readonly pilotExcludedRecordIds: readonly string[];
  readonly manualExcludedRecordIds: readonly string[];
  readonly ineligibilityReasonByRecordId: ReadonlyMap<string, string>;
}): Result<PlanIndependentCoreReplacementsResult> {
  const withdrawnSet = new Set(input.existingWithdrawals.map((w) => w.recordId));
  const includeSet = new Set(input.currentStage2IncludeIds);
  const activeMembers = input.existingMembers.filter((m) => !withdrawnSet.has(m.recordId));

  const newWithdrawals = activeMembers
    .filter((m) => !includeSet.has(m.recordId))
    .sort((a, b) => a.sampleOrder - b.sampleOrder)
    .map((m) => ({
      recordId: m.recordId,
      sampleOrder: m.sampleOrder,
      reason: input.ineligibilityReasonByRecordId.get(m.recordId) ?? 'No longer a current Stage 2 include',
    }));

  const replacedOrders = new Set(
    input.existingReplacements
      .map((r) => r.replacesSampleOrder)
      .filter((ord): ord is number => ord !== null)
  );
  const unreplacedSlots = [
    ...input.existingWithdrawals
      .filter((w) => !replacedOrders.has(w.sampleOrder))
      .map((w) => ({ sampleOrder: w.sampleOrder, recordId: w.recordId, reason: w.reason })),
    ...newWithdrawals.map((w) => ({ sampleOrder: w.sampleOrder, recordId: w.recordId, reason: w.reason })),
  ].sort((a, b) => a.sampleOrder - b.sampleOrder);

  const remainingActiveCount = activeMembers.length - newWithdrawals.length;
  const neededCount = Math.max(0, input.targetSize - remainingActiveCount);

  let selected: ReadonlyArray<{ readonly recordId: string; readonly permutationIndex: number }> = [];
  if (neededCount > 0) {
    const alreadyUsedIds = new Set(input.existingMembers.map((m) => m.recordId));
    const excludedIds = new Set([...input.pilotExcludedRecordIds, ...input.manualExcludedRecordIds]);
    const candRes = collectSeededReplacementCandidates({
      seed: input.seed,
      basePopulationRecordIds: input.basePopulationRecordIds,
      currentStage2IncludeIds: input.currentStage2IncludeIds,
      alreadyUsedIds,
      excludedIds,
      neededCount,
    });
    if (!candRes.ok) return candRes;
    selected = candRes.value;
  }

  let maxOrder = 0;
  for (const m of input.existingMembers) {
    if (m.sampleOrder > maxOrder) maxOrder = m.sampleOrder;
  }
  const replacements: PlannedReplacementMember[] = selected.map((pick, idx) => {
    const slot = unreplacedSlots[idx];
    return {
      recordId: pick.recordId,
      sampleOrder: maxOrder + 1 + idx,
      replacesSampleOrder: slot ? slot.sampleOrder : null,
      replacesRecordId: slot ? slot.recordId : null,
      reason: slot ? slot.reason : 'Replacement to restore target sample size',
      permutationIndex: pick.permutationIndex,
    };
  });

  return ok({
    withdrawals: newWithdrawals,
    replacements,
    activeCountAfter: remainingActiveCount + replacements.length,
    shortfall: Math.max(0, neededCount - replacements.length),
  });
}
