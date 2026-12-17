'use client';

import { useCallback, useState } from 'react';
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
  const [draftChangeNote, setDraftChangeNote] = useState('');
  const [dirty, setDirty] = useState(false);

  const syncFormState = useCallback((v: ProtocolVersionUiDto | null): void => {
    if (!v) return;
    setDraftCriteria(v.criteria);
    setDraftPrompts(v.prompts);
    setDraftQaThresholds(v.qaThresholds);
    setDraftCodebook(v.codebook);
    setDraftChangeNote(v.changeNote);
    setDirty(false);
  }, []);

  return {
    draftCriteria, setDraftCriteria,
    draftPrompts, setDraftPrompts,
    draftQaThresholds, setDraftQaThresholds,
    draftCodebook, setDraftCodebook,
    draftChangeNote, setDraftChangeNote,
    dirty, setDirty,
    syncFormState,
  };
}
