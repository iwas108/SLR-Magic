import { SlrViewerSnapshotV2Schema, type SlrViewerSnapshotV2 } from '@slr-magic/contracts';

export function isSlrViewerSnapshotV2(raw: unknown): raw is SlrViewerSnapshotV2 {
  return SlrViewerSnapshotV2Schema.safeParse(raw).success;
}

export function parseSlrViewerSnapshotV2(raw: unknown): SlrViewerSnapshotV2 {
  const parsed = SlrViewerSnapshotV2Schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `Unsupported or invalid .slr-viewer snapshot (requires v2.0.0): ${parsed.error.issues
        .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
        .join('; ')}`,
    );
  }
  return parsed.data;
}

export function summarizeSnapshotProvenance(snapshot: SlrViewerSnapshotV2): {
  total: number;
  humanVerified: number;
  humanSupervisedUnanimous: number;
  pending: number;
} {
  let humanVerified = 0;
  let humanSupervisedUnanimous = 0;
  let pending = 0;
  for (const record of snapshot.records) {
    if (record.provenanceBadge === 'HUMAN_VERIFIED') humanVerified += 1;
    else if (record.provenanceBadge === 'HUMAN_SUPERVISED_UNANIMOUS') humanSupervisedUnanimous += 1;
    else pending += 1;
  }
  return {
    total: snapshot.records.length,
    humanVerified,
    humanSupervisedUnanimous,
    pending,
  };
}
