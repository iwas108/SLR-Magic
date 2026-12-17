'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  ExclusionCode,
  QaScoreString,
  ScreeningDecision,
  Stage3ItemKey,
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
  blindMode: boolean
): DerivedReviewDraft {
  const existingHuman = currentItem.status.latestHumanDecision;
  let qaScores = {} as Record<Stage3ItemKey, QaScoreString>;

  if (existingHuman?.qaScoresJson) {
    try {
      const parsed = JSON.parse(existingHuman.qaScoresJson) as Record<string, number>;
      const nextScores: Partial<Record<Stage3ItemKey, QaScoreString>> = {};
      for (const k of STAGE3_ITEM_KEYS) {
        if (parsed[k] !== undefined && parsed[k] !== null) {
          nextScores[k] = Number(parsed[k]).toFixed(1) as QaScoreString;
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
}) {
  const { currentItem, blindMode, stage } = params;
  const [draftDecision, setDraftDecision] = useState<ScreeningDecision>('INCLUDE');
  const [draftCodes, setDraftCodes] = useState<ReadonlyArray<ExclusionCode>>([]);
  const [draftQaScores, setDraftQaScores] =
    useState<Readonly<Record<Stage3ItemKey, QaScoreString>>>({} as Record<Stage3ItemKey, QaScoreString>);
  const [draftRationale, setDraftRationale] = useState('');

  useEffect(() => {
    if (!currentItem) return;
    const next = deriveReviewDraftFromItem(currentItem, blindMode);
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

  return {
    draftDecision,
    setDraftDecision,
    draftCodes,
    setDraftCodes,
    toggleDraftCode,
    draftQaScores,
    setQaItemScore,
    draftRationale,
    setDraftRationale,
  };
}
