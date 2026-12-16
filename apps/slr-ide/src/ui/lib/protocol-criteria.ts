import type { EligibilityCriterion } from '@/domain/protocol/protocol-version';
import { parseQaRubricFromStage3Prompt } from '@/domain/protocol/qa-rubric-policy';
import type { Stage3ItemKey } from '@/domain/screening/types';
import type { ProtocolVersionUiDto } from '@/ui/types';

export interface ProtocolQaItem {
  readonly key: Stage3ItemKey;
  readonly code: string;
  readonly title: string;
  readonly rubric: string;
  readonly maxScore?: number;
  readonly options?: ReadonlyArray<string | number>;
}

export function parseQaItemsFromPrompt(
  promptText?: string | null
): ReadonlyArray<ProtocolQaItem> {
  return parseQaRubricFromStage3Prompt(promptText).map((item) => ({
    key: item.code.replace('-', '') as Stage3ItemKey,
    code: item.code,
    title: item.title,
    rubric: item.rubric,
    ...(item.maxScore !== undefined ? { maxScore: item.maxScore } : {}),
    ...(item.options !== undefined ? { options: item.options } : {}),
  }));
}

export function getProtocolCriteria(
  protocol?: ProtocolVersionUiDto | null
): ReadonlyArray<EligibilityCriterion> {
  if (protocol && protocol.criteria && protocol.criteria.length > 0) {
    return protocol.criteria;
  }
  return [];
}

export function getStageCriteria(
  criteria: ReadonlyArray<EligibilityCriterion>,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3'
): ReadonlyArray<EligibilityCriterion> {
  if (stage === 'STAGE_3') {
    return [];
  }
  if (stage === 'STAGE_2') {
    return criteria.filter((c) => c.stage === 'STAGE_2_FT' || c.stage === 'STAGE_1_2_BOTH');
  }
  return criteria.filter((c) => c.stage === 'STAGE_1_TA' || c.stage === 'STAGE_1_2_BOTH');
}

export function findCriterionByCode(
  criteria: ReadonlyArray<EligibilityCriterion>,
  code: string
): EligibilityCriterion | undefined {
  return criteria.find((c) => c.code.toLowerCase() === code.toLowerCase());
}

export function formatCriterionLabel(crit: EligibilityCriterion): string {
  return `${crit.code} · ${crit.title}`;
}

export function formatQaItemLabel(item: ProtocolQaItem): string {
  return `${item.code} · ${item.title}`;
}
