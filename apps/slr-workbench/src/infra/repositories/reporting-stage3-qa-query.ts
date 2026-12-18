import { and, asc, eq } from 'drizzle-orm';
import type { DrizzleDb } from '../db/connection';
import { humanDecisionsTable, runsTable, stageResultsTable } from '../db/schema';

function toNumericRecord(raw: unknown): Record<string, number> | null {
  if (!raw || typeof raw !== 'object') return null;
  const scores: Record<string, number> = {};
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const key = String(obj.code ?? obj.id ?? obj.criterion ?? '').trim();
      const val = Number(obj.score ?? obj.value);
      if (key && Number.isFinite(val)) scores[key] = val;
    }
    return Object.keys(scores).length > 0 ? scores : null;
  }
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v);
    if (Number.isFinite(n)) scores[k] = n;
  }
  return Object.keys(scores).length > 0 ? scores : null;
}

export function queryStage3QualityScoresByRecord(
  db: DrizzleDb,
  projectId: string,
  protocolVersionId?: string,
): ReadonlyMap<string, Record<string, number>> {
  const out = new Map<string, Record<string, number>>();
  const stageRows = db
    .select({
      recordId: stageResultsTable.recordId,
      payloadJson: stageResultsTable.payloadJson,
      runProtocolVersionId: runsTable.protocolVersionId,
    })
    .from(stageResultsTable)
    .leftJoin(runsTable, eq(stageResultsTable.runId, runsTable.id))
    .where(
      and(
        eq(stageResultsTable.projectId, projectId),
        eq(stageResultsTable.stage, 'STAGE_3'),
        eq(stageResultsTable.outcomeStatus, 'ASSESSED'),
      ),
    )
    .orderBy(asc(stageResultsTable.createdAt))
    .all();

  for (const row of stageRows) {
    if (protocolVersionId && row.runProtocolVersionId && row.runProtocolVersionId !== protocolVersionId) continue;
    try {
      const payload = JSON.parse(row.payloadJson) as Record<string, unknown>;
      const parsed = toNumericRecord(payload.scores ?? payload.qaScores ?? payload.qa_scores ?? payload.items);
      if (parsed) out.set(row.recordId, parsed);
    } catch { /* ignore malformed json */ }
  }

  const humRows = db
    .select({
      recordId: humanDecisionsTable.recordId,
      qaScoresJson: humanDecisionsTable.qaScoresJson,
      protocolVersionId: humanDecisionsTable.protocolVersionId,
    })
    .from(humanDecisionsTable)
    .where(
      and(
        eq(humanDecisionsTable.projectId, projectId),
        eq(humanDecisionsTable.stage, 'STAGE_3'),
        eq(humanDecisionsTable.mode, 'STANDARD'),
      ),
    )
    .orderBy(asc(humanDecisionsTable.createdAt))
    .all();

  for (const row of humRows) {
    if (protocolVersionId && row.protocolVersionId && row.protocolVersionId !== protocolVersionId) continue;
    if (!row.qaScoresJson) continue;
    try {
      const parsed = toNumericRecord(JSON.parse(row.qaScoresJson));
      if (parsed) out.set(row.recordId, parsed);
    } catch { /* ignore malformed json */ }
  }

  return out;
}
