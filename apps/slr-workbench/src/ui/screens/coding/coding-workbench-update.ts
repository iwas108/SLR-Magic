import { isBlindCoreCodingRole, type CodingRecordEntity } from '@/domain/coding/types';
import { toast } from '@/ui/components/Sonner';
import { formatIncompleteOrInvalidSaveMessage } from './coding-save-feedback';
import type { CodingQueueFilter, CodingWorkbenchData } from './types';

export function buildSavedWorkbenchUpdate(
  prev: CodingWorkbenchData | null,
  recordId: string,
  saved: CodingRecordEntity
): CodingWorkbenchData | null {
  if (!prev) return prev;

  if (isBlindCoreCodingRole(saved.codingRole)) {
    return {
      ...prev,
      items: prev.items.map((item) =>
        item.record.id === recordId ? { ...item, blindHumanRecord: saved } : item
      ),
    };
  }

  const becomesRecord = saved.status !== 'INCOMPLETE' && saved.status !== 'INVALID';
  return {
    ...prev,
    items: prev.items.map((item) => {
      if (item.record.id !== recordId) return item;
      if (becomesRecord) {
        return {
          ...item,
          codingRecord: saved,
          incompleteHumanDraft: null,
          studyStatus: saved.studyStatus ?? 'VERIFIED',
          pilotBlindPending: false,
        };
      }
      const keepExisting =
        saved.status === 'INVALID' ||
        Boolean(
          item.codingRecord &&
            item.codingRecord.status !== 'INCOMPLETE' &&
            item.codingRecord.status !== 'INVALID'
        );
      return {
        ...item,
        codingRecord: keepExisting ? item.codingRecord : saved,
        incompleteHumanDraft: saved.status === 'INCOMPLETE' ? saved : item.incompleteHumanDraft,
        studyStatus: keepExisting ? item.studyStatus : 'IN_REVIEW',
      };
    }),
  };
}

export function notifySaveResult(params: {
  readonly saved: CodingRecordEntity;
  readonly filter: CodingQueueFilter;
  readonly setError: (msg: string | null) => void;
}): void {
  const { saved, filter, setError } = params;
  const becomesRecord = saved.status !== 'INCOMPLETE' && saved.status !== 'INVALID';
  if (!becomesRecord && filter !== 'INDEPENDENT_CORE' && !isBlindCoreCodingRole(saved.codingRole)) {
    const msg = formatIncompleteOrInvalidSaveMessage(saved);
    setError(msg);
    toast.warning(msg);
    return;
  }
  toast.success('Human review saved successfully — status updated to Human reviewed.');
}
