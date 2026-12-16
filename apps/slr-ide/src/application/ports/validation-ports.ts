import type {
  SampleMemberRecord,
  SampleRecord,
} from '@/domain/validation/types';

export interface ValidationRepositoryPort {
  listSamples(projectId: string): SampleRecord[];
  findSampleById(projectId: string, sampleId: string): SampleRecord | null;
  insertSampleWithMembers(
    projectId: string,
    sample: SampleRecord,
    members: readonly SampleMemberRecord[]
  ): void;
  appendSampleMembers(
    projectId: string,
    sampleId: string,
    members: readonly SampleMemberRecord[]
  ): void;
  listSampleMembers(
    projectId: string,
    sampleId: string
  ): SampleMemberRecord[];
  removeMemberFromSample?(
    projectId: string,
    sampleId: string,
    recordId: string
  ): void;
  markSampleSuperseded?(
    projectId: string,
    sampleId: string,
    params: {
      readonly supersededAt: string;
      readonly supersededReason: string;
      readonly supersededByDecision: string;
    }
  ): void;
  countDuplicatePromotions?(
    projectId: string,
    sampleId?: string | null
  ): number;
}
