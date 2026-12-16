import type { CanonicalRecord } from '@/domain/identification/types';
import type { HumanDecision, StageResult } from '@/domain/screening/types';
import {
  computeBinaryAgreement,
  round4,
} from './agreement-stats';
import type { ConfusionMatrix } from './types';

export interface ModelVsHumanItem {
  readonly recordId: string;
  readonly title: string;
  readonly year: number | null;
  readonly doi: string | null;
  readonly modelDecision: 'INCLUDE' | 'EXCLUDE' | null;
  readonly modelPrimaryCode: string | null;
  readonly humanDecision: 'INCLUDE' | 'EXCLUDE' | null;
  readonly humanPrimaryCode: string | null;
  readonly humanProtocolVersion: string | null;
  readonly isAgreement: boolean;
  readonly isDisagreement: boolean;
  readonly isNoModelDecision: boolean;
  readonly hasHumanDecision: boolean;
  readonly status: 'AGREEMENT' | 'DISAGREEMENT' | 'NO_MODEL_DECISION' | 'NO_HUMAN_DECISION';
}

export interface ModelVsHumanReport {
  readonly runId: string;
  readonly stage: string;
  readonly totalRecordsInRun: number;
  readonly withHumanDecisionCount: number;
  readonly withoutHumanDecisionCount: number;
  readonly noModelDecisionCount: number;
  readonly evaluatedCount: number;
  readonly agreementCount: number;
  readonly disagreementCount: number;
  readonly jointExclusionsCount: number;
  readonly matchingPrimaryCodeCount: number;
  readonly primaryCodeAgreementRate: number | null;
  readonly confusionMatrix: ConfusionMatrix;
  readonly percentAgreement: number;
  readonly cohensKappa: number | null;
  readonly items: readonly ModelVsHumanItem[];
}

function escapeCsvCell(val: string): string {
  if (/[",\n\r]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

function resolveItemStatus(
  isNoModelDecision: boolean,
  hasHumanDecision: boolean,
  isAgreement: boolean
): 'AGREEMENT' | 'DISAGREEMENT' | 'NO_MODEL_DECISION' | 'NO_HUMAN_DECISION' {
  if (isNoModelDecision) return 'NO_MODEL_DECISION';
  if (!hasHumanDecision) return 'NO_HUMAN_DECISION';
  return isAgreement ? 'AGREEMENT' : 'DISAGREEMENT';
}

export function computeModelVsHumanComparison(params: {
  readonly runId: string;
  readonly stage: string;
  readonly stageResults: readonly StageResult[];
  readonly humanDecisions: readonly HumanDecision[];
  readonly recordsById: ReadonlyMap<string, CanonicalRecord>;
  readonly protocolVersionsById?: ReadonlyMap<string, string>;
}): ModelVsHumanReport {
  const { runId, stage, stageResults, humanDecisions, recordsById, protocolVersionsById } = params;

  // Deduplicate latest STANDARD human decision per record for that stage
  const latestHumanByRecord = new Map<string, HumanDecision>();
  for (const hd of humanDecisions) {
    if (hd.stage !== stage || hd.mode !== 'STANDARD' || !hd.decision) continue;
    const existing = latestHumanByRecord.get(hd.recordId);
    if (!existing || hd.createdAt > existing.createdAt) {
      latestHumanByRecord.set(hd.recordId, hd);
    }
  }

  const items: ModelVsHumanItem[] = [];
  const evalPairs: Array<{
    recordId: string;
    referenceDecision: 'INCLUDE' | 'EXCLUDE';
    testDecision: 'INCLUDE' | 'EXCLUDE';
  }> = [];

  let withHumanDecisionCount = 0;
  let withoutHumanDecisionCount = 0;
  let noModelDecisionCount = 0;
  let jointExclusionsCount = 0;
  let matchingPrimaryCodeCount = 0;

  for (const sr of stageResults) {
    const rec = recordsById.get(sr.recordId);
    const hd = latestHumanByRecord.get(sr.recordId);

    const modelDecision =
      sr.decision === 'INCLUDE' || sr.decision === 'EXCLUDE' ? sr.decision : null;
    const modelPrimaryCode = sr.primaryCode ?? null;

    const hasHuman = Boolean(hd?.decision);
    const humanDecision =
      hd?.decision === 'INCLUDE' || hd?.decision === 'EXCLUDE' ? hd.decision : null;
    const humanPrimaryCode = hd?.primaryCode ?? null;
    const humanProtocolVersion =
      hd?.protocolVersionId && protocolVersionsById
        ? protocolVersionsById.get(hd.protocolVersionId) ?? hd.protocolVersionId
        : (hd?.protocolVersionId ?? null);

    if (hasHuman) {
      withHumanDecisionCount++;
    } else {
      withoutHumanDecisionCount++;
    }

    const isNoModel = modelDecision === null;
    if (isNoModel) {
      noModelDecisionCount++;
    }

    let isAgreement = false;
    let isDisagreement = false;

    if (!isNoModel && humanDecision !== null) {
      if (modelDecision === humanDecision) {
        isAgreement = true;
      } else {
        isDisagreement = true;
      }

      evalPairs.push({
        recordId: sr.recordId,
        referenceDecision: humanDecision,
        testDecision: modelDecision,
      });

      if (modelDecision === 'EXCLUDE' && humanDecision === 'EXCLUDE') {
        jointExclusionsCount++;
        if (modelPrimaryCode && humanPrimaryCode && modelPrimaryCode === humanPrimaryCode) {
          matchingPrimaryCodeCount++;
        }
      }
    }

    const status = resolveItemStatus(isNoModel, hasHuman, isAgreement);

    items.push({
      recordId: sr.recordId,
      title: rec?.title ?? `Record ${sr.recordId}`,
      year: rec?.year ?? null,
      doi: rec?.doi ?? null,
      modelDecision,
      modelPrimaryCode,
      humanDecision,
      humanPrimaryCode,
      humanProtocolVersion,
      isAgreement,
      isDisagreement,
      isNoModelDecision: isNoModel,
      hasHumanDecision: hasHuman,
      status,
    });
  }

  const binaryAgreement = computeBinaryAgreement(evalPairs);
  const evaluatedCount = evalPairs.length;
  const agreementCount = binaryAgreement.matrix.tp + binaryAgreement.matrix.tn;
  const disagreementCount = binaryAgreement.matrix.fp + binaryAgreement.matrix.fn;
  const primaryCodeAgreementRate =
    jointExclusionsCount > 0 ? round4(matchingPrimaryCodeCount / jointExclusionsCount) : null;

  return {
    runId,
    stage,
    totalRecordsInRun: stageResults.length,
    withHumanDecisionCount,
    withoutHumanDecisionCount,
    noModelDecisionCount,
    evaluatedCount,
    agreementCount,
    disagreementCount,
    jointExclusionsCount,
    matchingPrimaryCodeCount,
    primaryCodeAgreementRate,
    confusionMatrix: binaryAgreement.matrix,
    percentAgreement: binaryAgreement.percentAgreement,
    cohensKappa: binaryAgreement.cohensKappa,
    items,
  };
}

export function generateModelVsHumanCsv(report: ModelVsHumanReport): string {
  const header = [
    'Record ID',
    'Title',
    'Year',
    'DOI',
    'Model Decision',
    'Model Primary Code',
    'Human Decision',
    'Human Primary Code',
    'Human Protocol Version',
    'Status',
  ].join(',');

  const rows = report.items.map((it) =>
    [
      escapeCsvCell(it.recordId),
      escapeCsvCell(it.title),
      escapeCsvCell(it.year ? String(it.year) : ''),
      escapeCsvCell(it.doi ?? ''),
      escapeCsvCell(it.modelDecision ?? 'NONE'),
      escapeCsvCell(it.modelPrimaryCode ?? ''),
      escapeCsvCell(it.humanDecision ?? 'NONE'),
      escapeCsvCell(it.humanPrimaryCode ?? ''),
      escapeCsvCell(it.humanProtocolVersion ?? ''),
      escapeCsvCell(it.status),
    ].join(',')
  );

  return [header, ...rows].join('\n');
}
