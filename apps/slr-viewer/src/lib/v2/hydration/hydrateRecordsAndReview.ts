import type { SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import type { JourneyRecordRowDto } from '@/domain/journey/types';

export function buildHydratedJourneyRecords(snapshot: SlrViewerSnapshotV2): JourneyRecordRowDto[] {
  return snapshot.records.map((r) => {
    const isInc = r.finalDecision.toUpperCase() === 'INCLUDE';
    const actor = r.provenanceBadge === 'PENDING' ? 'AI_ONLY' : 'HUMAN_CONFIRMED';
    const codingStatus = r.finalStage === 4 ? 'CODED' : 'PENDING';
    const terminalBucket = isInc ? 'db_included' : 'db_excluded_s1';
    const qaBand = r.provenanceBadge === 'HUMAN_VERIFIED' ? 'HIGH' : 'MODERATE';
    const qualityEntries = Object.entries(r.quality ?? {});
    const qaNums = qualityEntries.map(([, v]) => (typeof v === 'number' ? v : Number(v))).filter(Number.isFinite);
    const qaTotal = qaNums.length > 0 ? qaNums.reduce((a, b) => a + b, 0) : null;
    return {
      recordId: r.id,
      shortId: r.id,
      canonicalIntoId: null,
      primaryStudyRecordId: null,
      title: r.title,
      authors: r.authors.join(', '),
      year: r.year,
      doi: r.canonicalDoi,
      arm: 'DATABASES',
      sourceDb: 'Snapshot',
      isBenchmark: false,
      terminalBucket,
      terminalLabel: isInc ? 'Included' : 'Excluded',
      primaryReason: r.rationale ?? null,
      decisionActor: actor,
      qaBand,
      qaTotal,
      codingStatus,
      rCount: null,
      buckets: isInc
        ? ['db_identified', 'db_screened', 'db_included', 'total_included']
        : ['db_identified', 'db_screened', 'db_excluded_s1'],
      steps: [
        { stage: 'S1', status: 'PASSED', summary: 'Screened' },
        { stage: 'S2', status: isInc ? 'PASSED' : 'EXCLUDED', summary: r.finalDecision },
        { stage: 'S3', status: 'PASSED', summary: qaBand },
        { stage: 'S4', status: r.finalStage === 4 ? 'PASSED' : 'PENDING', summary: r.provenanceBadge },
      ],
    };
  });
}

export function buildHydratedRecordsItems(snapshot: SlrViewerSnapshotV2) {
  return snapshot.records.map((r) => ({
    id: r.id,
    projectId: snapshot.projectId,
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    title: r.title,
    authors: r.authors.join(', '),
    year: r.year,
    venue: r.venue ?? '',
    doi: r.canonicalDoi,
    createdAt: snapshot.exportedAt,
  }));
}
