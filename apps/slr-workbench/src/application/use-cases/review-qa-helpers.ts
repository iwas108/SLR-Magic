import type { HumanDecision, StageResult } from '@/domain/screening/types';
import type { loadStage3_4PilotSample } from './pilot-sample-use-cases';

export function isStage3PilotBlindPending(
  pilot: ReturnType<typeof loadStage3_4PilotSample>,
  recordId: string,
  stage3HumanDecisions: readonly HumanDecision[],
  pilotedPvId: string
): boolean {
  if (!pilot || !pilot.recordIds.includes(recordId)) return false;
  return !stage3HumanDecisions.some(
    (h) =>
      h.recordId === recordId &&
      (!h.protocolVersionId || h.protocolVersionId === pilotedPvId)
  );
}

export function hasStage3QaScoreChange(
  stageResult: StageResult | undefined,
  itemKeys: ReadonlyArray<string>,
  qaScores: Readonly<Record<string, number>>
): boolean {
  if (!stageResult) return false;
  const payload = stageResult.payload as unknown as Record<string, unknown> | null;
  const items =
    payload && typeof payload === 'object' && 'items' in payload
      ? (payload.items as Record<string, { score?: unknown }>)
      : null;
  if (!items) return false;
  for (const key of itemKeys) {
    const modelScoreStr = items[key]?.score;
    if (modelScoreStr !== undefined && modelScoreStr !== null) {
      const modelScore = parseFloat(String(modelScoreStr));
      const humanScore = qaScores[key];
      if (!Number.isNaN(modelScore) && modelScore !== humanScore) {
        return true;
      }
    }
  }
  return false;
}
