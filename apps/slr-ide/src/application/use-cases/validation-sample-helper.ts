import type {
  CanonicalRecord,
  ReferenceDecision,
} from '@/domain/identification/types';
import type {
  HumanDecision,
  ScreeningDecision,
} from '@/domain/screening/types';
import {
  computeBinaryAgreement,
  computeExclusionAuditReport,
  computeV1ComparisonReport,
} from '@/domain/validation/agreement-stats';
import type {
  BinaryDecisionPair,
  DisagreementLabel,
  SampleMemberRecord,
  SampleRecord,
  V1ComparisonReport,
} from '@/domain/validation/types';
import type { SampleMemberReviewItemDto } from './validation-dto';
import type { DecisionSummaryMap } from './validation-workbench-helper';

export function buildSelectedSampleDetails(params: {
  readonly selectedSample: SampleRecord;
  readonly members: readonly SampleMemberRecord[];
  readonly recordsById: ReadonlyMap<string, CanonicalRecord>;
  readonly allHumanDecisions: readonly HumanDecision[];
  readonly aiByRecordId: DecisionSummaryMap;
}) {
  const sampleHumanByRecordId = new Map<string, HumanDecision>();
  const blindDecisionsMap = new Map<string, ScreeningDecision>();
  const promotedRecordIds = new Set<string>();
  for (const h of params.allHumanDecisions) {
    if (h.mode === 'STANDARD' && h.decision === 'INCLUDE') {
      promotedRecordIds.add(h.recordId);
    }
    if (h.sampleId === params.selectedSample.id && h.decision) {
      sampleHumanByRecordId.set(h.recordId, h);
      blindDecisionsMap.set(h.recordId, h.decision);
    }
  }
  const exclusionAuditReport = computeExclusionAuditReport({
    sample: params.selectedSample,
    members: params.members,
    blindDecisionsByRecordId: blindDecisionsMap,
  });

  const pairs: BinaryDecisionPair[] = [];
  const items: SampleMemberReviewItemDto[] = [];
  for (const member of params.members) {
    const rec = params.recordsById.get(member.recordId);
    if (!rec) continue;
    const human = sampleHumanByRecordId.get(member.recordId);
    const ai = params.aiByRecordId.get(member.recordId);
    if (human?.decision && ai?.decision) {
      pairs.push({
        recordId: member.recordId,
        referenceDecision: human.decision,
        testDecision: ai.decision,
      });
    }
    items.push({
      sampleOrder: member.sampleOrder,
      recordId: rec.id,
      title: rec.title,
      authors: rec.authors,
      year: rec.year,
      venue: rec.venue,
      doi: rec.doi,
      abstract: rec.abstract,
      authorKeywords: rec.authorKeywords,
      indexTerms: rec.indexTerms,
      blindDecision: human?.decision ?? null,
      blindPrimaryCode: human?.primaryCode ?? null,
      blindAllCodes: human?.allCodes ?? [],
      blindRationale: human?.rationale ?? '',
      aiDecisionRevealed: exclusionAuditReport.isComplete ? (ai?.decision ?? null) : null,
      aiPrimaryCodeRevealed: exclusionAuditReport.isComplete ? (ai?.primaryCode ?? null) : null,
      isPromoted: promotedRecordIds.has(rec.id),
    });
  }

  return {
    selectedSampleItems: items,
    exclusionAuditReport,
    sampleAgreementReport: computeBinaryAgreement(pairs),
  };
}

export function buildV1ComparisonForStage(params: {
  readonly stage: 'STAGE_1' | 'STAGE_2';
  readonly referenceDecisions: readonly ReferenceDecision[];
  readonly recordsById: ReadonlyMap<string, CanonicalRecord>;
  readonly v2DecisionsByRecordId: DecisionSummaryMap;
}): V1ComparisonReport {
  const deduped = new Map<string, ReferenceDecision>();
  for (const ref of params.referenceDecisions) {
    if (ref.stage === params.stage && !deduped.has(ref.recordId)) {
      deduped.set(ref.recordId, ref);
    }
  }
  const referenceItems = Array.from(deduped.values()).map((ref) => ({
    recordId: ref.recordId,
    title: params.recordsById.get(ref.recordId)?.title ?? ref.recordId,
    v1Decision: (ref.decision === 'EXCLUDE' ? 'EXCLUDE' : 'INCLUDE') as 'INCLUDE' | 'EXCLUDE',
    v1ExclusionCode: ref.exclusionCode,
    disagreementLabel: (ref.disagreementLabel as DisagreementLabel | null) ?? null,
    notes: ref.notes,
  }));

  referenceItems.sort((a, b) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }) ||
    a.recordId.localeCompare(b.recordId)
  );

  return computeV1ComparisonReport({
    stage: params.stage,
    referenceItems,
    v2DecisionsByRecordId: params.v2DecisionsByRecordId,
  });
}
