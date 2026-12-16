import { computeEffectiveScreeningStatus } from '../screening/effective-status';
import type { EffectiveScreeningStatus, HumanDecision, StageResult } from '../screening/types';
import type {
  VerificationPackStage2HistoryInput,
  VerificationPackStage2StatusSnapshot,
  VerificationPackTiebreakCheckDocument,
  VerificationPackTiebreakRecordItem,
} from './verification-pack-types';

function toStatusSnapshot(
  status: EffectiveScreeningStatus
): VerificationPackStage2StatusSnapshot {
  return {
    source: status.source,
    decision: status.effectiveDecision,
    primary_code: status.effectivePrimaryCode,
    all_codes: [...status.effectiveAllCodes],
    needs_human: status.needsHuman,
    outcome_status: status.outcomeStatus ?? 'ASSESSED',
  };
}

function areStatusesEqual(
  a: VerificationPackStage2StatusSnapshot,
  b: VerificationPackStage2StatusSnapshot
): boolean {
  if (
    a.source !== b.source ||
    a.decision !== b.decision ||
    a.primary_code !== b.primary_code ||
    a.needs_human !== b.needs_human ||
    a.outcome_status !== b.outcome_status ||
    a.all_codes.length !== b.all_codes.length
  ) {
    return false;
  }
  return a.all_codes.every((code, idx) => code === b.all_codes[idx]);
}

function sortByCreatedAtStable<T extends { readonly createdAt: string }>(
  items: readonly T[]
): T[] {
  return items
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      if (a.item.createdAt < b.item.createdAt) return -1;
      if (a.item.createdAt > b.item.createdAt) return 1;
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

function findTiedTimestamps(items: readonly { readonly createdAt: string }[]): string[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(item.createdAt, (counts.get(item.createdAt) ?? 0) + 1); // invariant-ok: counter map initialization
  }
  const tied: string[] = [];
  for (const [ts, count] of counts.entries()) {
    if (count >= 2) tied.push(ts);
  }
  return tied.sort();
}

function reverseWithinTiedGroups<T extends { readonly createdAt: string }>(
  sortedItems: readonly T[]
): T[] {
  const out: T[] = [];
  let i = 0;
  while (i < sortedItems.length) {
    let j = i + 1;
    while (j < sortedItems.length && sortedItems[j]!.createdAt === sortedItems[i]!.createdAt) {
      j += 1;
    }
    for (let k = j - 1; k >= i; k -= 1) {
      out.push(sortedItems[k]!);
    }
    i = j;
  }
  return out;
}

function findAlternativeStatusWithoutTiebreak(
  recordId: string,
  srAsc: readonly StageResult[],
  humAsc: readonly HumanDecision[],
  rowidAscStatus: VerificationPackStage2StatusSnapshot
): VerificationPackStage2StatusSnapshot | null {
  const revStatus = toStatusSnapshot(
    computeEffectiveScreeningStatus({
      recordId,
      stageResults: reverseWithinTiedGroups(srAsc),
      humanDecisions: reverseWithinTiedGroups(humAsc),
    })
  );
  if (!areStatusesEqual(rowidAscStatus, revStatus)) return revStatus;

  const effectiveHumans = humAsc.filter(
    (h) => h.recordId === recordId && h.mode === 'STANDARD' && (h.decision !== null || h.qaTotal !== null)
  );
  if (effectiveHumans.length > 0) {
    const latestTs = effectiveHumans[effectiveHumans.length - 1]!.createdAt;
    const tiedLatest = effectiveHumans.filter((h) => h.createdAt === latestTs);
    if (tiedLatest.length >= 2) {
      for (const cand of tiedLatest) {
        const snap = toStatusSnapshot(
          computeEffectiveScreeningStatus({
            recordId,
            stageResults: srAsc,
            humanDecisions: [...effectiveHumans.filter((h) => h !== cand), cand],
          })
        );
        if (!areStatusesEqual(rowidAscStatus, snap)) return snap;
      }
    }
    return null;
  }

  if (srAsc.length > 0) {
    const latestTs = srAsc[srAsc.length - 1]!.createdAt;
    const tiedLatest = srAsc.filter((r) => r.createdAt === latestTs);
    if (tiedLatest.length >= 2) {
      for (const cand of tiedLatest) {
        const snap = toStatusSnapshot(
          computeEffectiveScreeningStatus({
            recordId,
            stageResults: [...srAsc.filter((r) => r !== cand), cand],
            humanDecisions: [],
          })
        );
        if (!areStatusesEqual(rowidAscStatus, snap)) return snap;
      }
    }
  }
  return null;
}

function evaluateRecordTiebreak(
  entry: VerificationPackStage2HistoryInput
): VerificationPackTiebreakRecordItem | null {
  const srAsc = sortByCreatedAtStable(
    entry.stageResults.filter((r) => r.recordId === entry.record.id)
  );
  const standardHumAsc = sortByCreatedAtStable(
    entry.humanDecisions.filter((h) => h.recordId === entry.record.id && h.mode === 'STANDARD')
  );
  const tiedHumanTimestamps = findTiedTimestamps(standardHumAsc);
  const tiedSrTimestamps = findTiedTimestamps(srAsc);
  if (tiedHumanTimestamps.length === 0 && tiedSrTimestamps.length === 0) return null;

  const statusWithRowidAsc = toStatusSnapshot(
    computeEffectiveScreeningStatus({
      recordId: entry.record.id,
      stageResults: srAsc,
      humanDecisions: standardHumAsc,
    })
  );
  const altStatus = findAlternativeStatusWithoutTiebreak(
    entry.record.id,
    srAsc,
    standardHumAsc,
    statusWithRowidAsc
  );

  return {
    record_id: entry.record.id,
    short_id: entry.record.id.slice(-8),
    title: entry.record.title,
    tied_human_decision_timestamps: tiedHumanTimestamps,
    tied_stage_result_timestamps: tiedSrTimestamps,
    status_differs: altStatus !== null,
    status_with_rowid_asc: statusWithRowidAsc,
    status_without_tiebreak: altStatus,
  };
}

export function buildVerificationPackTiebreakCheck(input: {
  readonly projectId: string;
  readonly exportedAt: string;
  readonly protocolVersionId: string | null;
  readonly protocolSemver: string | null;
  readonly records: readonly VerificationPackStage2HistoryInput[];
}): {
  readonly document: VerificationPackTiebreakCheckDocument;
  readonly tiebreakCheckJson: string;
} {
  const records = input.records
    .map((entry) => evaluateRecordTiebreak(entry))
    .filter((item): item is VerificationPackTiebreakRecordItem => item !== null)
    .sort((a, b) => {
      const diff = Number(b.status_differs) - Number(a.status_differs);
      if (diff !== 0) return diff;
      return a.record_id.localeCompare(b.record_id);
    });

  const differingStatusCount = records.filter((r) => r.status_differs).length;
  const document: VerificationPackTiebreakCheckDocument = {
    schema_version: 'm5.40.4-tiebreak-check-v1',
    project_id: input.projectId,
    exported_at: input.exportedAt,
    protocol_version_id: input.protocolVersionId,
    protocol_semver: input.protocolSemver,
    tied_record_count: records.length,
    differing_status_count: differingStatusCount,
    records,
  };

  return {
    document,
    tiebreakCheckJson: `${JSON.stringify(document, null, 2)}\n`,
  };
}
