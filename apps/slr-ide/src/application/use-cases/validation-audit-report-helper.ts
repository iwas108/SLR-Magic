import type { CanonicalRecord } from '@/domain/identification/types';
import type { HumanDecision } from '@/domain/screening/types';
import type {
  ExclusionAuditReport,
  SampleMemberRecord,
  SampleRecord,
} from '@/domain/validation/types';
import { buildSelectedSampleDetails } from './validation-sample-helper';
import type { DecisionSummaryMap } from './validation-workbench-helper';

export function computeAuditReportForType(params: {
  readonly samples: readonly SampleRecord[];
  readonly sampleType: 'STAGE1_EXCLUSION_AUDIT' | 'STAGE2_EXCLUSION_AUDIT';
  readonly selectedSampleId?: string | null;
  readonly selectedReport: ExclusionAuditReport | null;
  readonly listMembers: (sampleId: string) => readonly SampleMemberRecord[];
  readonly recordsById: ReadonlyMap<string, CanonicalRecord>;
  readonly humanDecisions: readonly HumanDecision[];
  readonly aiByRecordId: DecisionSummaryMap;
}): ExclusionAuditReport | null {
  const target = params.samples.find((s) => s.sampleType === params.sampleType) ?? null;
  if (!target) return null;
  if (target.id === params.selectedSampleId) return params.selectedReport;
  return buildSelectedSampleDetails({
    selectedSample: target,
    members: params.listMembers(target.id),
    recordsById: params.recordsById,
    allHumanDecisions: params.humanDecisions,
    aiByRecordId: params.aiByRecordId,
  }).exclusionAuditReport;
}

export function computeBothAuditReports(params: {
  readonly samples: readonly SampleRecord[];
  readonly selectedSampleId?: string | null;
  readonly selectedReport: ExclusionAuditReport | null;
  readonly listMembers: (sampleId: string) => readonly SampleMemberRecord[];
  readonly recordsById: ReadonlyMap<string, CanonicalRecord>;
  readonly stage1Human: readonly HumanDecision[];
  readonly stage2Human: readonly HumanDecision[];
  readonly stage1Ai: DecisionSummaryMap;
  readonly stage2Ai: DecisionSummaryMap;
}) {
  return {
    stage1ExclusionAuditReport: computeAuditReportForType({
      samples: params.samples,
      sampleType: 'STAGE1_EXCLUSION_AUDIT',
      selectedSampleId: params.selectedSampleId,
      selectedReport: params.selectedReport,
      listMembers: params.listMembers,
      recordsById: params.recordsById,
      humanDecisions: params.stage1Human,
      aiByRecordId: params.stage1Ai,
    }),
    stage2ExclusionAuditReport: computeAuditReportForType({
      samples: params.samples,
      sampleType: 'STAGE2_EXCLUSION_AUDIT',
      selectedSampleId: params.selectedSampleId,
      selectedReport: params.selectedReport,
      listMembers: params.listMembers,
      recordsById: params.recordsById,
      humanDecisions: params.stage2Human,
      aiByRecordId: params.stage2Ai,
    }),
  };
}
