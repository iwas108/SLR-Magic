import { computeWilsonCi95, round4 } from './agreement-intervals';
import type {
  BenchmarkRecallItem,
  BenchmarkRecallReport,
  CitationChasingBenchmarkRecoveryItem,
} from './types';

export function computeBenchmarkRecall(input: {
  readonly benchmarkRecords: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly isCitationChasing?: boolean;
    readonly source?: 'DATABASE' | 'CITATION_CHASING';
  }>;
  readonly stage1DecisionsByRecordId: ReadonlyMap<string, 'INCLUDE' | 'EXCLUDE'>;
  readonly stage2DecisionsByRecordId: ReadonlyMap<string, 'INCLUDE' | 'EXCLUDE'>;
  readonly nonDatabaseRecoveryByStudy?: readonly CitationChasingBenchmarkRecoveryItem[];
}): BenchmarkRecallReport {
  let stage1Included = 0;
  let stage1Excluded = 0;
  let stage1Unscreened = 0;
  let citationChasingRecoveredCount = 0;
  let citationChasingStage1Included = 0;
  let databaseStage1Included = 0;
  let databaseStage1Excluded = 0;
  const falseNegativeRecordIds: string[] = [];
  const items: BenchmarkRecallItem[] = [];

  for (const rec of input.benchmarkRecords) {
    const s1 = input.stage1DecisionsByRecordId.get(rec.id) ?? 'UNSCREENED';
    const s2 = input.stage2DecisionsByRecordId.get(rec.id) ?? 'UNSCREENED';
    const isCitationChasing = Boolean(rec.isCitationChasing);

    if (s1 === 'INCLUDE') {
      stage1Included += 1;
      if (isCitationChasing) citationChasingStage1Included += 1;
      else databaseStage1Included += 1;
    } else if (s1 === 'EXCLUDE') {
      stage1Excluded += 1;
      if (!isCitationChasing) databaseStage1Excluded += 1;
    } else {
      stage1Unscreened += 1;
    }

    if (isCitationChasing) {
      citationChasingRecoveredCount += 1;
    }

    const isFn = s1 === 'EXCLUDE' || s2 === 'EXCLUDE';
    if (isFn) falseNegativeRecordIds.push(rec.id);

    items.push({
      recordId: rec.id,
      title: rec.title,
      stage1Decision: s1,
      stage2Decision: s2,
      effectiveIncluded: s1 === 'INCLUDE' && s2 !== 'EXCLUDE',
      source: isCitationChasing ? 'CITATION_CHASING' : 'DATABASE',
      isCitationChasing,
    });
  }

  const totalBenchmarks = input.benchmarkRecords.length;
  const screenedCount = stage1Included + stage1Excluded;
  const stage1Recall = screenedCount > 0 ? round4(stage1Included / screenedCount) : 0;
  const databaseBenchmarksCount = totalBenchmarks - citationChasingRecoveredCount;
  const dbScreenedCount = databaseStage1Included + databaseStage1Excluded;
  const databaseStage1Recall = dbScreenedCount > 0 ? round4(databaseStage1Included / dbScreenedCount) : 0;

  return {
    totalBenchmarks,
    databaseBenchmarksCount,
    citationChasingRecoveredCount,
    stage1Included,
    stage1Excluded,
    stage1Unscreened,
    stage1Recall,
    stage1RecallCi95: computeWilsonCi95(stage1Included, screenedCount),
    stage1PassTarget: totalBenchmarks > 0 && stage1Included === totalBenchmarks && stage1Excluded === 0,
    falseNegativeRecordIds,
    items,
    databaseStage1Included,
    databaseStage1Excluded,
    databaseStage1Recall,
    databaseStage1RecallCi95: computeWilsonCi95(databaseStage1Included, dbScreenedCount),
    citationChasingStage1Included,
    ...(input.nonDatabaseRecoveryByStudy
      ? {
          nonDatabaseBenchmarksTargetCount: input.nonDatabaseRecoveryByStudy.length,
          citationChasingRecoveryByStudy: input.nonDatabaseRecoveryByStudy,
        }
      : {}),
  };
}
