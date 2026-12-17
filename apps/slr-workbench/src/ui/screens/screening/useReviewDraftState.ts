'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  ExclusionCode,
  QaScoreString,
  ScreeningDecision,
  Stage3ItemKey,
  StageResult,
} from '@/domain/screening/types';
import type { ReviewQueueItemUiDto, ScreeningStageUi } from '@/ui/types';

export const STAGE3_ITEM_KEYS: readonly Stage3ItemKey[] = [
  'QA1',
  'QA2',
  'QA3',
  'QA4',
  'QA5',
  'QA6',
  'QA7',
  'QA8',
];

export const DEFAULT_QA_SCORES: Readonly<Partial<Record<Stage3ItemKey, QaScoreString>>> = {};

export interface DerivedReviewDraft {
  readonly decision: ScreeningDecision;
  readonly codes: ReadonlyArray<ExclusionCode>;
  readonly qaScores: Readonly<Record<Stage3ItemKey, QaScoreString>>;
  readonly rationale: string;
}

export function deriveReviewDraftFromItem(
  currentItem: ReviewQueueItemUiDto,
  blindMode: boolean,
  qaItemKeys?: readonly string[]
): DerivedReviewDraft {
  const effectiveKeys = qaItemKeys && qaItemKeys.length > 0 ? qaItemKeys : STAGE3_ITEM_KEYS;
  const existingHuman = currentItem.status.latestHumanDecision;
  let qaScores = {} as Record<Stage3ItemKey, QaScoreString>;

  if (existingHuman?.qaScoresJson) {
    try {
      const parsed = JSON.parse(existingHuman.qaScoresJson) as Record<string, number>;
      const nextScores: Partial<Record<Stage3ItemKey, QaScoreString>> = {};
      for (const k of effectiveKeys) {
        if (parsed[k] !== undefined && parsed[k] !== null) {
          const num = Number(parsed[k]);
          nextScores[k] = num.toFixed(1) as QaScoreString;
        }
      }
      qaScores = nextScores as Record<Stage3ItemKey, QaScoreString>;
    } catch {
      qaScores = {} as Record<Stage3ItemKey, QaScoreString>;
    }
  }

  let decision: ScreeningDecision = 'INCLUDE';
  let codes: ReadonlyArray<ExclusionCode> = [];
  if (existingHuman?.decision) {
    decision = existingHuman.decision;
    codes = existingHuman.allCodes;
  } else if (!blindMode && currentItem.status.effectiveDecision) {
    decision = currentItem.status.effectiveDecision;
    codes = currentItem.status.effectiveAllCodes;
  }

  const rationale = existingHuman ? (existingHuman.rationale ?? '') : '';
  return { decision, codes, qaScores, rationale };
}

export function useReviewDraftState(params: {
  readonly currentItem: ReviewQueueItemUiDto | null;
  readonly blindMode: boolean;
  readonly stage: ScreeningStageUi;
  readonly qaItemKeys?: readonly string[];
}) {
  const { currentItem, blindMode, stage, qaItemKeys } = params;
  const [draftDecision, setDraftDecision] = useState<ScreeningDecision>('INCLUDE');
  const [draftCodes, setDraftCodes] = useState<ReadonlyArray<ExclusionCode>>([]);
  const [draftQaScores, setDraftQaScores] =
    useState<Readonly<Record<Stage3ItemKey, QaScoreString>>>({} as Record<Stage3ItemKey, QaScoreString>);
  const [draftRationale, setDraftRationale] = useState('');

  useEffect(() => {
    if (!currentItem) return;
    const next = deriveReviewDraftFromItem(currentItem, blindMode, qaItemKeys);
    setDraftQaScores(next.qaScores);
    setDraftDecision(next.decision);
    setDraftCodes(next.codes);
    setDraftRationale(next.rationale);
  }, [
    currentItem?.record.id,
    currentItem?.status.latestHumanDecision?.id,
    currentItem?.status.latestHumanDecision?.qaScoresJson,
    currentItem?.status.latestHumanDecision?.rationale,
    blindMode,
    stage,
    qaItemKeys,
  ]);

  const toggleDraftCode = useCallback((code: ExclusionCode): void => {
    setDraftDecision('EXCLUDE');
    setDraftCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  }, []);

  const setQaItemScore = useCallback((key: Stage3ItemKey, score: QaScoreString): void => {
    setDraftQaScores((prev) => ({ ...prev, [key]: score }));
  }, []);

  const prefillQaFromAi = useCallback((
    stageResult: StageResult | null | undefined,
    keys: readonly string[],
    optionsByKey?: ReadonlyMap<string, readonly string[]>
  ): boolean => {
    const payload = stageResult?.payload as unknown as { items?: Record<string, { score?: unknown }> } | null;
    if (!payload?.items) return false;
    const next: Record<string, QaScoreString> = {};
    let filled = 0;
    for (const k of keys) {
      const rawScore = payload.items[k]?.score;
      if (rawScore === undefined || rawScore === null) continue;
      const numScore = Number(rawScore);
      const opts = optionsByKey?.get(k);
      const matchedOpt = opts?.find((opt) => parseFloat(opt) === numScore);
      next[k] = matchedOpt ?? (Number.isInteger(numScore) ? String(numScore) : String(rawScore));
      filled += 1;
    }
    if (filled === 0) return false;
    setDraftQaScores((prev) => ({ ...prev, ...next }));
    return true;
  }, []);

  return {
    draftDecision,
    setDraftDecision,
    draftCodes,
    setDraftCodes,
    toggleDraftCode,
    draftQaScores,
    setQaItemScore,
    prefillQaFromAi,
    draftRationale,
    setDraftRationale,
  };
}
