import type { JourneyBucketId, JourneyRecordRowDto } from './types';

export type JourneyProtocolShiftKind =
  | 'INCLUSION_FLIP'
  | 'BUCKET_CHANGE'
  | 'REASON_CHANGE'
  | 'ACTOR_CHANGE'
  | 'QA_CHANGE'
  | 'CODING_CHANGE';

export interface JourneyProtocolDiffRow {
  readonly recordId: string;
  readonly shortId: string;
  readonly title: string;
  readonly arm: 'DATABASES' | 'OTHER_METHODS';
  readonly shifts: readonly JourneyProtocolShiftKind[];
  readonly baseTerminalBucket: JourneyBucketId | null;
  readonly compareTerminalBucket: JourneyBucketId | null;
  readonly baseTerminalLabel: string;
  readonly compareTerminalLabel: string;
  readonly baseReason: string | null;
  readonly compareReason: string | null;
  readonly baseActor: string | null;
  readonly compareActor: string | null;
  readonly baseQaBand: string | null;
  readonly compareQaBand: string | null;
  readonly baseCodingStatus: string | null;
  readonly compareCodingStatus: string | null;
}

export interface JourneyProtocolDiffSummary {
  readonly totalCompared: number;
  readonly totalChanged: number;
  readonly unchangedCount: number;
  readonly newlyIncluded: number;
  readonly newlyExcluded: number;
  readonly actorChanged: number;
  readonly qaChanged: number;
  readonly codingChanged: number;
}

export interface JourneyProtocolDiffResult {
  readonly baseProtocolLabel: string;
  readonly compareProtocolLabel: string;
  readonly summary: JourneyProtocolDiffSummary;
  readonly changedRows: readonly JourneyProtocolDiffRow[];
}

function isIncludedRow(row: JourneyRecordRowDto | undefined): boolean {
  return Boolean(row && row.buckets.includes('total_included'));
}

export function computeJourneyProtocolDiff(
  baseRows: readonly JourneyRecordRowDto[],
  compareRows: readonly JourneyRecordRowDto[],
  meta: {
    readonly baseProtocolLabel: string;
    readonly compareProtocolLabel: string;
  }
): JourneyProtocolDiffResult {
  const baseMap = new Map(baseRows.filter((r) => r.canonicalIntoId === null).map((r) => [r.recordId, r]));
  const compareMap = new Map(compareRows.filter((r) => r.canonicalIntoId === null).map((r) => [r.recordId, r]));
  const allIds = Array.from(new Set([...baseMap.keys(), ...compareMap.keys()]));

  const changedRows: JourneyProtocolDiffRow[] = [];
  let unchangedCount = 0;
  let newlyIncluded = 0;
  let newlyExcluded = 0;
  let actorChanged = 0;
  let qaChanged = 0;
  let codingChanged = 0;

  for (const id of allIds) {
    const b = baseMap.get(id);
    const c = compareMap.get(id);
    const shifts: JourneyProtocolShiftKind[] = [];

    const bInc = isIncludedRow(b);
    const cInc = isIncludedRow(c);
    if (bInc !== cInc) {
      shifts.push('INCLUSION_FLIP');
      if (cInc) newlyIncluded += 1;
      else newlyExcluded += 1;
    }

    const bBucket = b?.terminalBucket ?? null;
    const cBucket = c?.terminalBucket ?? null;
    if (bBucket !== cBucket) shifts.push('BUCKET_CHANGE');

    const bReason = b?.primaryReason ?? null;
    const cReason = c?.primaryReason ?? null;
    if (bReason !== cReason) shifts.push('REASON_CHANGE');

    const bActor = b?.decisionActor ?? null;
    const cActor = c?.decisionActor ?? null;
    if (bActor !== cActor) {
      shifts.push('ACTOR_CHANGE');
      actorChanged += 1;
    }

    const bQa = b?.qaBand ?? null;
    const cQa = c?.qaBand ?? null;
    const bQaTotal = b?.qaTotal ?? null;
    const cQaTotal = c?.qaTotal ?? null;
    if (bQa !== cQa || bQaTotal !== cQaTotal) {
      shifts.push('QA_CHANGE');
      qaChanged += 1;
    }

    const bCod = b?.codingStatus ?? null;
    const cCod = c?.codingStatus ?? null;
    if (bCod !== cCod) {
      shifts.push('CODING_CHANGE');
      codingChanged += 1;
    }

    if (shifts.length === 0) {
      unchangedCount += 1;
      continue;
    }

    const ref = c ?? b!;
    changedRows.push({
      recordId: id,
      shortId: ref.shortId,
      title: ref.title,
      arm: ref.arm,
      shifts,
      baseTerminalBucket: bBucket,
      compareTerminalBucket: cBucket,
      baseTerminalLabel: b?.terminalLabel ?? 'Not in snapshot',
      compareTerminalLabel: c?.terminalLabel ?? 'Not in snapshot',
      baseReason: bReason,
      compareReason: cReason,
      baseActor: bActor,
      compareActor: cActor,
      baseQaBand: bQa,
      compareQaBand: cQa,
      baseCodingStatus: bCod,
      compareCodingStatus: cCod,
    });
  }

  return {
    baseProtocolLabel: meta.baseProtocolLabel,
    compareProtocolLabel: meta.compareProtocolLabel,
    summary: {
      totalCompared: allIds.length,
      totalChanged: changedRows.length,
      unchangedCount,
      newlyIncluded,
      newlyExcluded,
      actorChanged,
      qaChanged,
      codingChanged,
    },
    changedRows,
  };
}
