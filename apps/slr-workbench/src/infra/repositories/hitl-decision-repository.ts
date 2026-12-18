import { and, asc, eq } from 'drizzle-orm';
import type { HitlDecisionRepositoryPort } from '@/application/ports/hitl-ports';
import type {
  HitlTrack,
  HumanDecision,
  ProvenanceBadge,
  QuoteSpan,
} from '@slr-magic/contracts';
import type { DrizzleDb } from '../db/connection';
import { hitlDecisionsTable } from '../db/schema';

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapHitlRow(row: typeof hitlDecisionsTable.$inferSelect): HumanDecision {
  return {
    id: row.id,
    projectId: row.projectId,
    paperId: row.paperId,
    protocolVersionId: row.protocolVersionId,
    reviewerId: row.reviewerId,
    track: row.track as HitlTrack,
    stage: row.stage,
    decision: row.decision,
    rationale: row.rationale,
    extracted: safeParseJson<Record<string, unknown>>(row.extractedJson, {}),
    quality: safeParseJson<Record<string, unknown>>(row.qualityJson, {}),
    verifiedQuotes: safeParseJson<QuoteSpan[]>(row.verifiedQuotesJson, []),
    provenanceBadge: row.provenanceBadge as ProvenanceBadge,
    signedAt: row.signedAt,
  };
}

export class SqliteHitlDecisionRepository implements HitlDecisionRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  insertDecision(projectId: string, decision: HumanDecision): void {
    this.db
      .insert(hitlDecisionsTable)
      .values({
        id: decision.id,
        projectId,
        paperId: decision.paperId,
        protocolVersionId: decision.protocolVersionId,
        reviewerId: decision.reviewerId,
        track: decision.track,
        stage: decision.stage,
        decision: decision.decision,
        rationale: decision.rationale,
        extractedJson: JSON.stringify(decision.extracted),
        qualityJson: JSON.stringify(decision.quality),
        verifiedQuotesJson: JSON.stringify(decision.verifiedQuotes),
        provenanceBadge: decision.provenanceBadge,
        signedAt: decision.signedAt,
      })
      .run();
  }

  upsertDecision(projectId: string, decision: HumanDecision): void {
    const extractedJson = JSON.stringify(decision.extracted);
    const qualityJson = JSON.stringify(decision.quality);
    const verifiedQuotesJson = JSON.stringify(decision.verifiedQuotes);
    this.db
      .insert(hitlDecisionsTable)
      .values({
        id: decision.id,
        projectId,
        paperId: decision.paperId,
        protocolVersionId: decision.protocolVersionId,
        reviewerId: decision.reviewerId,
        track: decision.track,
        stage: decision.stage,
        decision: decision.decision,
        rationale: decision.rationale,
        extractedJson,
        qualityJson,
        verifiedQuotesJson,
        provenanceBadge: decision.provenanceBadge,
        signedAt: decision.signedAt,
      })
      .onConflictDoUpdate({
        target: hitlDecisionsTable.id,
        set: {
          protocolVersionId: decision.protocolVersionId,
          reviewerId: decision.reviewerId,
          track: decision.track,
          stage: decision.stage,
          decision: decision.decision,
          rationale: decision.rationale,
          extractedJson,
          qualityJson,
          verifiedQuotesJson,
          provenanceBadge: decision.provenanceBadge,
          signedAt: decision.signedAt,
        },
      })
      .run();
  }

  listByProtocolStage(
    projectId: string,
    protocolVersionId: string,
    stage: number
  ): HumanDecision[] {
    return this.db
      .select()
      .from(hitlDecisionsTable)
      .where(
        and(
          eq(hitlDecisionsTable.projectId, projectId),
          eq(hitlDecisionsTable.protocolVersionId, protocolVersionId),
          eq(hitlDecisionsTable.stage, stage)
        )
      )
      .orderBy(asc(hitlDecisionsTable.signedAt), asc(hitlDecisionsTable.id))
      .all()
      .map(mapHitlRow);
  }

  listByStage(projectId: string, stage: number): HumanDecision[] {
    return this.db
      .select()
      .from(hitlDecisionsTable)
      .where(
        and(
          eq(hitlDecisionsTable.projectId, projectId),
          eq(hitlDecisionsTable.stage, stage)
        )
      )
      .orderBy(asc(hitlDecisionsTable.signedAt), asc(hitlDecisionsTable.id))
      .all()
      .map(mapHitlRow);
  }

  listByProject(projectId: string): HumanDecision[] {
    return this.db
      .select()
      .from(hitlDecisionsTable)
      .where(eq(hitlDecisionsTable.projectId, projectId))
      .orderBy(asc(hitlDecisionsTable.signedAt), asc(hitlDecisionsTable.id))
      .all()
      .map(mapHitlRow);
  }

  listByPaper(projectId: string, paperId: string): HumanDecision[] {
    return this.db
      .select()
      .from(hitlDecisionsTable)
      .where(
        and(
          eq(hitlDecisionsTable.projectId, projectId),
          eq(hitlDecisionsTable.paperId, paperId)
        )
      )
      .orderBy(asc(hitlDecisionsTable.signedAt), asc(hitlDecisionsTable.id))
      .all()
      .map(mapHitlRow);
  }

  findByProjectPaperStageReviewer(
    projectId: string,
    paperId: string,
    protocolVersionId: string,
    stage: number,
    reviewerId: string
  ): HumanDecision | null {
    const row = this.db
      .select()
      .from(hitlDecisionsTable)
      .where(
        and(
          eq(hitlDecisionsTable.projectId, projectId),
          eq(hitlDecisionsTable.paperId, paperId),
          eq(hitlDecisionsTable.protocolVersionId, protocolVersionId),
          eq(hitlDecisionsTable.stage, stage),
          eq(hitlDecisionsTable.reviewerId, reviewerId)
        )
      )
      .get();
    return row ? mapHitlRow(row) : null;
  }
}
