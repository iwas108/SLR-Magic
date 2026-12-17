'use client';

import { useCallback, useState } from 'react';
import type { ConsistencyRule } from '@slr-magic/contracts';
import type { Codebook } from '@/domain/protocol/codebook-types';
import type {
  EligibilityCriterion,
  ProtocolPrompts,
  QaThresholds,
} from '@/domain/protocol/protocol-version';
import type { ProtocolVersionUiDto } from '@/ui/types';

export function useProtocolDraftForm() {
  const [draftCriteria, setDraftCriteria] = useState<ReadonlyArray<EligibilityCriterion>>([]);
  const [draftPrompts, setDraftPrompts] = useState<ProtocolPrompts | null>(null);
  const [draftQaThresholds, setDraftQaThresholds] = useState<QaThresholds | null>(null);
  const [draftCodebook, setDraftCodebook] = useState<Codebook | null>(null);
  const [draftConsistencyRules, setDraftConsistencyRules] = useState<ReadonlyArray<ConsistencyRule>>([]);
  const [draftChangeNote, setDraftChangeNote] = useState('');
  const [dirty, setDirty] = useState(false);

  const syncFormState = useCallback((v: ProtocolVersionUiDto | null): void => {
    if (!v) return;
    setDraftCriteria(v.criteria);
    setDraftPrompts(v.prompts);
    setDraftQaThresholds(v.qaThresholds);
    setDraftCodebook(v.codebook);
    setDraftConsistencyRules(v.consistencyRules ?? []);
    setDraftChangeNote(v.changeNote);
    setDirty(false);
  }, []);

  return {
    draftCriteria, setDraftCriteria,
    draftPrompts, setDraftPrompts,
    draftQaThresholds, setDraftQaThresholds,
    draftCodebook, setDraftCodebook,
    draftConsistencyRules, setDraftConsistencyRules,
    draftChangeNote, setDraftChangeNote,
    dirty, setDirty,
    syncFormState,
  };
}
