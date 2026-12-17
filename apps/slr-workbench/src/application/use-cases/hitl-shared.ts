import {
  type HumanDecision,
  type ProvenanceSummary,
} from '@slr-magic/contracts';
import type {
  AuditEventRepositoryPort,
  ClockPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
} from '@/application/ports';
import type { HitlDecisionRepositoryPort } from '@/application/ports/hitl-ports';
import type { LlmProposalRepositoryPort } from '@/application/ports/model-consistency-ports';
import { summarizeCohortProvenance } from '@/domain/hitl/hitl-governance';
import { err, ok, type Result } from '@/domain/shared/result';

export interface HitlUseCaseDeps {
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly llmProposals: LlmProposalRepositoryPort;
  readonly hitlDecisions: HitlDecisionRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly clock: ClockPort;
}

export function validateProjectAndFrozenProtocol(
  deps: Pick<HitlUseCaseDeps, 'projects' | 'protocols'>,
  projectId: string,
  protocolVersionId: string
): Result<void> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (${projectId}).`);
  }
  const protocol = deps.protocols.findById(projectId, protocolVersionId);
  if (!protocol) {
    return err('NOT_FOUND', `Protocol version not found (${protocolVersionId}).`);
  }
  if (protocol.status !== 'FROZEN') {
    return err('CONFLICT', 'Authoritative HITL decisions require a FROZEN protocol version.');
  }
  return ok(undefined);
}

/** Exports authoritative cohort decisions strictly from `hitl_decisions` (never `llm_proposals`). */
export function exportAuthoritativeCohort(
  deps: Pick<HitlUseCaseDeps, 'projects' | 'hitlDecisions'>,
  input: {
    readonly projectId: string;
    readonly protocolVersionId: string;
    readonly stage: number;
    readonly cohortPaperIds: readonly string[];
  }
): Result<{ readonly decisions: readonly HumanDecision[]; readonly provenanceSummary: ProvenanceSummary }> {
  if (!deps.projects.findById(input.projectId)) {
    return err('NOT_FOUND', `Project not found (${input.projectId}).`);
  }
  const all = deps.hitlDecisions.listByProtocolStage(
    input.projectId,
    input.protocolVersionId,
    input.stage
  );
  const byPaper = new Map<string, HumanDecision>();
  for (const d of all) {
    const prev = byPaper.get(d.paperId);
    const prevIsConsensus = prev?.id.startsWith('hd_consensus_') ?? false;
    const nextIsConsensus = d.id.startsWith('hd_consensus_');
    if (
      !prev ||
      nextIsConsensus ||
      (!prevIsConsensus && (d.provenanceBadge === 'HUMAN_VERIFIED' || prev.provenanceBadge !== 'HUMAN_VERIFIED'))
    ) {
      byPaper.set(d.paperId, d);
    }
  }
  const decisions = [...byPaper.values()];
  const provenanceSummary = summarizeCohortProvenance({
    totalPaperIds: input.cohortPaperIds,
    authoritativeDecisions: decisions,
  });
  return ok({ decisions, provenanceSummary });
}
