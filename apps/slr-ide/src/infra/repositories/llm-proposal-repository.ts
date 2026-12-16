import { and, asc, eq } from 'drizzle-orm';
import type {
  LlmProposalRepositoryPort,
  StoredLlmProposal,
} from '@/application/ports/model-consistency-ports';
import type { GroundingStatus, QuoteSpan } from '@slr-magic/contracts';
import type { DrizzleDb } from '../db/connection';
import { llmProposalsTable } from '../db/schema';

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapProposalRow(
  row: typeof llmProposalsTable.$inferSelect
): StoredLlmProposal {
  return {
    id: row.id,
    projectId: row.projectId,
    paperId: row.paperId,
    protocolVersionId: row.protocolVersionId,
    stage: row.stage,
    modelProfileId: row.modelProfileId,
    runGroupId: row.runGroupId,
    authority: 'PROPOSAL',
    decision: row.decision,
    rationale: row.rationale,
    extracted: safeJsonParse<Record<string, unknown>>(row.extractedJson, {}),
    quality: safeJsonParse<Record<string, unknown>>(row.qualityJson, {}),
    quoteSpans: safeJsonParse<QuoteSpan[]>(row.quoteSpansJson, []),
    groundingStatus: row.groundingStatus as GroundingStatus,
    schemaValid: row.schemaValid === 1,
    tokenUsageJson: row.tokenUsageJson,
    costUsd: row.costUsd,
    createdAt: row.createdAt,
  };
}

export class SqliteLlmProposalRepository implements LlmProposalRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  insertProposal(projectId: string, proposal: StoredLlmProposal): void {
    this.db
      .insert(llmProposalsTable)
      .values({
        id: proposal.id,
        projectId,
        paperId: proposal.paperId,
        protocolVersionId: proposal.protocolVersionId,
        stage: proposal.stage,
        modelProfileId: proposal.modelProfileId,
        runGroupId: proposal.runGroupId,
        decision: proposal.decision,
        rationale: proposal.rationale,
        extractedJson: JSON.stringify(proposal.extracted),
        qualityJson: JSON.stringify(proposal.quality),
        quoteSpansJson: JSON.stringify(proposal.quoteSpans),
        groundingStatus: proposal.groundingStatus,
        schemaValid: proposal.schemaValid ? 1 : 0,
        tokenUsageJson: proposal.tokenUsageJson,
        costUsd: proposal.costUsd,
        createdAt: proposal.createdAt,
      })
      .run();
  }

  listByRunGroup(projectId: string, runGroupId: string): StoredLlmProposal[] {
    return this.db
      .select()
      .from(llmProposalsTable)
      .where(
        and(
          eq(llmProposalsTable.projectId, projectId),
          eq(llmProposalsTable.runGroupId, runGroupId)
        )
      )
      .orderBy(asc(llmProposalsTable.createdAt), asc(llmProposalsTable.id))
      .all()
      .map(mapProposalRow);
  }

  listByPaper(projectId: string, paperId: string): StoredLlmProposal[] {
    return this.db
      .select()
      .from(llmProposalsTable)
      .where(
        and(
          eq(llmProposalsTable.projectId, projectId),
          eq(llmProposalsTable.paperId, paperId)
        )
      )
      .orderBy(asc(llmProposalsTable.createdAt), asc(llmProposalsTable.id))
      .all()
      .map(mapProposalRow);
  }
}
