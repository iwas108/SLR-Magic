import type { HumanDecision } from '@slr-magic/contracts';

export interface HitlDecisionRepositoryPort {
  insertDecision(projectId: string, decision: HumanDecision): void;
  upsertDecision(projectId: string, decision: HumanDecision): void;
  listByProtocolStage(
    projectId: string,
    protocolVersionId: string,
    stage: number
  ): HumanDecision[];
  listByPaper(projectId: string, paperId: string): HumanDecision[];
  findByProjectPaperStageReviewer(
    projectId: string,
    paperId: string,
    protocolVersionId: string,
    stage: number,
    reviewerId: string
  ): HumanDecision | null;
}
