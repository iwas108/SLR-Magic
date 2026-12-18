import type { SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import type { JourneyBucketId, JourneyRecordRowDto } from '@/domain/journey/types';
import { deriveHydratedQa } from './hydrateCodingAndJourney';

export function buildHydratedJourneyRecords(snapshot: SlrViewerSnapshotV2): JourneyRecordRowDto[] {
  return snapshot.records.map((r) => {
    const isInc = r.finalDecision.toUpperCase() === 'INCLUDE';
    const actor = r.provenanceBadge === 'PENDING' ? 'AI_ONLY' : 'HUMAN_CONFIRMED';
    const codingStatus = r.finalStage === 4 ? 'CODED' : 'PENDING';
    const { qaBand, qaTotal } = deriveHydratedQa(r.quality, snapshot.protocol);
    const buckets: JourneyBucketId[] = ['db_identified', 'db_screened'];
    let terminalBucket: JourneyBucketId;
    if (isInc) {
      buckets.push('db_sought', 'db_assessed', 'db_included', 'total_included');
      if (qaBand !== null) buckets.push('s3_appraised');
      terminalBucket = r.finalStage === 4 ? 's4_coded' : 's4_pending';
      buckets.push(terminalBucket);
    } else if (r.finalStage >= 2) {
      buckets.push('db_sought', 'db_assessed', 'db_excluded_s2');
      terminalBucket = 'db_excluded_s2';
    } else {
      buckets.push('db_excluded_s1');
      terminalBucket = 'db_excluded_s1';
    }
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
      terminalLabel: isInc ? (r.finalStage === 4 ? 'Stage 4 coded' : 'Pending coding') : 'Excluded',
      primaryReason: r.rationale ?? null,
      decisionActor: actor,
      qaBand,
      qaTotal,
      codingStatus,
      rCount: null,
      buckets,
      steps: [
        { stage: 'IN', status: 'PASSED', summary: 'Snapshot' },
        { stage: 'DEDUP', status: 'PASSED', summary: 'Canonical' },
        { stage: 'S1', status: 'PASSED', summary: 'Screened' },
        { stage: 'RET', status: 'PASSED', summary: 'Retrieved' },
        { stage: 'S2', status: isInc ? 'PASSED' : 'EXCLUDED', summary: r.finalDecision },
        { stage: 'S3', status: qaBand ? 'PASSED' : 'PENDING', summary: qaBand ?? 'Pending QA' },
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
