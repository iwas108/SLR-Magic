import type { LlmProposal, ModelConsistencyRun } from '@slr-magic/contracts';

export interface StoredLlmProposal extends LlmProposal {
  readonly authority: 'PROPOSAL';
  readonly tokenUsageJson: string;
}

export interface StoredModelConsistencyRun extends ModelConsistencyRun {
  readonly summaryJson: string;
}

export interface LlmProposalRepositoryPort {
  insertProposal(projectId: string, proposal: StoredLlmProposal): void;
  listByRunGroup(projectId: string, runGroupId: string): StoredLlmProposal[];
  listByPaper(projectId: string, paperId: string): StoredLlmProposal[];
}

export interface ModelConsistencyRepositoryPort {
  insertRun(projectId: string, run: StoredModelConsistencyRun): void;
  listByProtocolStage(
    projectId: string,
    protocolVersionId: string,
    stage?: number
  ): StoredModelConsistencyRun[];
  findById(projectId: string, runId: string): StoredModelConsistencyRun | null;
}
