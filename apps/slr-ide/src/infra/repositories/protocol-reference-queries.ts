import { and, eq, or, sql } from 'drizzle-orm';
import type { ProtocolDraftReferences } from '@/domain/protocol/protocol-discard';
import type { DrizzleDb } from '../db/connection';
import {
  codingRecordsTable,
  humanDecisionsTable,
  protocolAmendmentsTable,
  protocolVersionsTable,
  runsTable,
  stageResultsTable,
} from '../db/schema';

export function countProtocolVersionReferences(
  db: DrizzleDb,
  projectId: string,
  protocolVersionId: string
): ProtocolDraftReferences {
  const countOf = (row: { cnt: number } | undefined) => row?.cnt ?? 0; // invariant-ok: SQL COUNT(*) always returns a row or defaults to 0
  const runsRow = db
    .select({ cnt: sql<number>`count(*)` })
    .from(runsTable)
    .where(and(eq(runsTable.projectId, projectId), eq(runsTable.protocolVersionId, protocolVersionId)))
    .get();
  const stageResultsRow = db
    .select({ cnt: sql<number>`count(*)` })
    .from(stageResultsTable)
    .innerJoin(runsTable, eq(stageResultsTable.runId, runsTable.id))
    .where(and(eq(stageResultsTable.projectId, projectId), eq(runsTable.protocolVersionId, protocolVersionId)))
    .get();
  const codingRecordsRow = db
    .select({ cnt: sql<number>`count(*)` })
    .from(codingRecordsTable)
    .where(and(eq(codingRecordsTable.projectId, projectId), eq(codingRecordsTable.protocolVersionId, protocolVersionId)))
    .get();
  const humanDecisionsRow = db
    .select({ cnt: sql<number>`count(*)` })
    .from(humanDecisionsTable)
    .where(and(eq(humanDecisionsTable.projectId, projectId), eq(humanDecisionsTable.protocolVersionId, protocolVersionId)))
    .get();
  const childVersionsRow = db
    .select({ cnt: sql<number>`count(*)` })
    .from(protocolVersionsTable)
    .where(and(eq(protocolVersionsTable.projectId, projectId), eq(protocolVersionsTable.parentVersionId, protocolVersionId)))
    .get();
  const amendmentsRow = db
    .select({ cnt: sql<number>`count(*)` })
    .from(protocolAmendmentsTable)
    .where(
      and(
        eq(protocolAmendmentsTable.projectId, projectId),
        or(
          eq(protocolAmendmentsTable.fromProtocolVersion, protocolVersionId),
          eq(protocolAmendmentsTable.toProtocolVersion, protocolVersionId)
        )
      )
    )
    .get();

  return {
    runsCount: countOf(runsRow),
    stageResultsCount: countOf(stageResultsRow),
    codingRecordsCount: countOf(codingRecordsRow),
    humanDecisionsCount: countOf(humanDecisionsRow),
    childVersionsCount: countOf(childVersionsRow),
    amendmentsCount: countOf(amendmentsRow),
  };
}
