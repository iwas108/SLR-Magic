import type { ReviewQueueFilter, ScreeningUseCaseDeps } from '@/application/use-cases/screening-dto';
import type { ReferenceDecision } from '@/domain/identification/types';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import { findReferenceDecisionForStage, normalizeDecision } from '@/domain/screening/review-reference-helper';

export function computeInMemoryReferenceQueue(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  stage: 'STAGE_1' | 'STAGE_2',
  protocolVersionId: string,
  filter: ReviewQueueFilter
) {
  const allCanonical = deps.identification.listRecords(projectId).filter((r) => r.canonicalIntoId === null);
  let records = allCanonical;
  if (stage === 'STAGE_2') {
    const s1Results = deps.screening.listStageResults(projectId, 'STAGE_1', protocolVersionId);
    const s1Human = deps.screening.listHumanDecisions(projectId, 'STAGE_1');
    records = allCanonical.filter((rec) => {
      const s1Status = computeEffectiveScreeningStatus({
        recordId: rec.id,
        stageResults: s1Results,
        humanDecisions: s1Human,
      });
      return s1Status.effectiveDecision === 'INCLUDE';
    });
  }
  const stageResults = deps.screening.listStageResults(projectId, stage, protocolVersionId);
  const humanDecisions = deps.screening.listHumanDecisions(projectId, stage);
  const tags = deps.identification.listRecordTags(projectId);
  const refDecisions = deps.identification.listReferenceDecisions(projectId);

  const tagsByRecord = new Map<string, string[]>();
  for (const t of tags) {
    const arr = tagsByRecord.get(t.recordId) ?? [];
    arr.push(t.tag);
    tagsByRecord.set(t.recordId, arr);
  }
  const refsByRecord = new Map<string, ReferenceDecision[]>();
  for (const r of refDecisions) {
    const arr = refsByRecord.get(r.recordId) ?? [];
    arr.push(r);
    refsByRecord.set(r.recordId, arr);
  }

  const runsById = new Map(deps.screening.listRuns(projectId).map((r) => [r.id, r]));
  const primaryResults = stageResults;
  const repeatResults = (deps.screening.listRepeatRunStageResults?.(projectId, stage) ?? []).filter(
    (sr) => runsById.get(sr.runId)?.protocolVersionId === protocolVersionId
  );

  let screenedCount = 0;
  let unscreenedCount = 0;
  let includedCount = 0;
  let excludedCount = 0;
  let needsHumanCount = 0;
  let humanReviewedCount = 0;
  let disagreementWithV1Count = 0;
  let repeatDisagreementCount = 0;
  let benchmarkCount = 0;

  const allItems = records.map((record) => {
    const status = computeEffectiveScreeningStatus({ recordId: record.id, stageResults: primaryResults, humanDecisions });
    const recRepeats = repeatResults
      .filter((sr) => sr.recordId === record.id)
      .sort((a, b) => (b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)));
    const latestRepeat = recRepeats[0] ?? null;
    const disagreesWithRepeat =
      status.latestStageResult !== null &&
      latestRepeat !== null &&
      status.latestStageResult.decision !== latestRepeat.decision;

    const recTags = tagsByRecord.get(record.id) ?? [];
    const recordRefs = refsByRecord.get(record.id) ?? [];
    const refDec = findReferenceDecisionForStage(recordRefs, stage);
    const effNorm = normalizeDecision(status.effectiveDecision);
    const refNorm = refDec ? normalizeDecision(refDec.decision) : null;
    const disagreesWithV1 = effNorm !== null && refNorm !== null && effNorm !== refNorm;

    if (status.source === 'UNSCREENED') unscreenedCount += 1; else screenedCount += 1;
    if (status.effectiveDecision === 'INCLUDE') includedCount += 1;
    else if (status.effectiveDecision === 'EXCLUDE') excludedCount += 1;
    if (status.needsHuman) needsHumanCount += 1;
    if (status.source === 'HUMAN') humanReviewedCount += 1;
    if (disagreesWithV1) disagreementWithV1Count += 1;
    if (disagreesWithRepeat) repeatDisagreementCount += 1;
    if (recTags.includes('benchmark')) benchmarkCount += 1;

    return { record, status, tags: recTags, referenceDecision: refDec, disagreesWithV1, disagreesWithRepeat };
  });

  const filteredItems = allItems.filter((item) => {
    switch (filter) {
      case 'NEEDS_HUMAN': return item.status.needsHuman;
      case 'ALL_SCREENED': return item.status.source !== 'UNSCREENED';
      case 'UNSCREENED': return item.status.source === 'UNSCREENED';
      case 'INCLUDE': return item.status.effectiveDecision === 'INCLUDE';
      case 'EXCLUDE': return item.status.effectiveDecision === 'EXCLUDE';
      case 'HUMAN_REVIEWED': return item.status.source === 'HUMAN';
      case 'DISAGREEMENT_V1': return item.disagreesWithV1;
      case 'REPEAT_DISAGREEMENT': return item.disagreesWithRepeat;
      case 'BENCHMARK': return item.tags.includes('benchmark');
      default: return true;
    }
  });

  return {
    counts: {
      totalCanonical: records.length,
      screenedCount,
      unscreenedCount,
      includedCount,
      excludedCount,
      needsHumanCount,
      humanReviewedCount,
      disagreementWithV1Count,
      repeatDisagreementCount,
      benchmarkCount,
    },
    itemIds: filteredItems.map((i) => i.record.id).sort(),
  };
}
