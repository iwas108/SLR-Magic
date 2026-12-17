import type { ScreeningUseCaseDeps } from './screening-dto';
import {
  computeStage3BandAgreement,
  computeStage3ItemAgreement,
  generateStage3AgreementCsv,
  type Stage3BandAgreementItem,
  type Stage3ItemAgreementItem,
  type Stage3RecordAgreementDetail,
  type Stage3StudyScores,
} from '@/domain/screening/stage3-agreement';
import { extractStage3ValidationSpec, STAGE3_ITEM_KEYS } from '@/domain/screening/stage3-validator';
import { err, ok, type Result } from '@/domain/shared/result';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { loadStage3_4PilotSample } from './pilot-sample-use-cases';
import type { Stage3ItemKey } from '@/domain/screening/types';

export interface Stage3PilotAgreementResult {
  readonly items: readonly Stage3ItemAgreementItem[];
  readonly bandItem: Stage3BandAgreementItem;
  readonly recordDetails: readonly Stage3RecordAgreementDetail[];
  readonly csv: string;
  readonly protocolSemver: string;
  readonly runIds: readonly string[];
  readonly unblindedRecordsCount: number;
}

export function computeStage3PilotAgreement(
  deps: Pick<
    ScreeningUseCaseDeps,
    'protocols' | 'screening' | 'validation'
  > & {
    readonly auditEvents?: Pick<ScreeningUseCaseDeps['auditEvents'], 'listByProject'>;
  },
  projectId: string,
  protocolVersionId?: string
): Result<Stage3PilotAgreementResult> {
  const pilot = loadStage3_4PilotSample(deps, projectId);
  if (!pilot) {
    return err('NOT_FOUND', 'No Stage 3 & 4 pilot sample found.');
  }

  const allProtocols = deps.protocols.listByProject(projectId);
  const activePv = selectActiveProtocolVersion(allProtocols, protocolVersionId);
  if (!activePv) {
    return err('NOT_FOUND', 'Active protocol version not found.');
  }

  const allRuns = deps.screening.listRuns(projectId);
  const pilotRuns = allRuns.filter(
    (r) =>
      r.stage === 'STAGE_3' &&
      r.protocolVersionId === activePv.id &&
      (r.sampleId === pilot.sample.id || r.runKind === 'PILOT')
  );
  const pilotRunIds = pilotRuns.map((r) => r.id);

  const allStage3Results = deps.screening.listStageResults(projectId, 'STAGE_3', activePv.id);
  const scopedStage3Results = pilotRunIds.length > 0
    ? allStage3Results.filter((sr) => pilotRunIds.includes(sr.runId))
    : allStage3Results;

  const allStage3Human = deps.screening.listHumanDecisions(projectId, 'STAGE_3');

  const blindDecisionIds = new Set<string>();
  const auditRows = deps.auditEvents ? deps.auditEvents.listByProject(projectId) : [];
  for (const a of auditRows) {
    if (a.eventType === 'HUMAN_QA_DECISION_RECORDED' && a.payloadJson) {
      try {
        const parsed = JSON.parse(a.payloadJson) as { blind?: boolean; decisionId?: string };
        if (parsed.blind && parsed.decisionId) {
          blindDecisionIds.add(parsed.decisionId);
        }
      } catch {
        // ignore parse error
      }
    }
  }

  const spec = extractStage3ValidationSpec(activePv.schemas.stage3);
  const itemKeys = spec.itemKeys.length > 0 ? spec.itemKeys : STAGE3_ITEM_KEYS;

  const pairs: Stage3StudyScores[] = [];
  const bandPairs: Array<{ humanBand: string; modelBand: string }> = [];
  const recordDetails: Stage3RecordAgreementDetail[] = [];
  let unblindedRecordsCount = 0;

  for (const recId of pilot.recordIds) {
    const recHumans = allStage3Human
      .filter((h) => h.recordId === recId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const blindHuman = recHumans.find((h) => blindDecisionIds.has(h.id));
    if (!blindHuman || !blindHuman.qaScoresJson) {
      unblindedRecordsCount += 1;
      continue;
    }

    const recResults = scopedStage3Results.filter((r) => r.recordId === recId);
    const latestResult = recResults[recResults.length - 1];
    if (!latestResult) continue;

    let humanScores: Partial<Record<Stage3ItemKey, number>>;
    try {
      humanScores = JSON.parse(blindHuman.qaScoresJson) as Record<Stage3ItemKey, number>;
    } catch {
      unblindedRecordsCount += 1;
      continue;
    }

    const payload = latestResult.payload as unknown as Record<string, unknown> | null;
    const items =
      payload && typeof payload === 'object' && 'items' in payload
        ? (payload.items as Record<string, { score?: unknown }>)
        : null;
    if (!items) continue;

    const modelScores: Partial<Record<Stage3ItemKey, number>> = {};
    for (const key of itemKeys) {
      const rawScore = items[key]?.score;
      if (typeof rawScore === 'number') {
        modelScores[key] = rawScore;
      } else if (rawScore !== undefined && rawScore !== null) {
        const parsed = parseFloat(String(rawScore));
        if (!Number.isNaN(parsed)) {
          modelScores[key] = parsed;
        }
      }
    }

    pairs.push({
      recordId: recId,
      humanScores,
      modelScores,
    });

    for (const key of itemKeys) {
      const hScore = humanScores[key];
      const mScore = modelScores[key];
      recordDetails.push({
        recordId: recId,
        item: key,
        humanScore: hScore !== undefined ? hScore : 'NA',
        modelScore: mScore !== undefined ? mScore : 'NA',
      });
    }

    if (blindHuman.qaBand !== null && latestResult.qaBand !== null) {
      bandPairs.push({ humanBand: blindHuman.qaBand, modelBand: latestResult.qaBand });
    }
  }

  const items = pairs.length > 0 ? computeStage3ItemAgreement(pairs, itemKeys, spec.allowedScoresByKey) : [];
  const bandItem =
    bandPairs.length > 0
      ? computeStage3BandAgreement(bandPairs)
      : { n: 0, percentAgreement: 0, kappa: 'NA' as const };
  const csv = generateStage3AgreementCsv(items, bandItem, recordDetails, {
    protocolSemver: activePv.semver,
    runIds: pilotRunIds,
  });

  return ok({
    items,
    bandItem,
    recordDetails,
    csv,
    protocolSemver: activePv.semver,
    runIds: pilotRunIds,
    unblindedRecordsCount,
  });
}
