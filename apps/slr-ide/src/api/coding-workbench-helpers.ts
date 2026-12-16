import { isBlindCoreCodingRole, type CodingRecordEntity } from '@/domain/coding/types';

export function indexWorkbenchHumanRows(
  codingRecords: readonly CodingRecordEntity[],
  activeProtocolId: string | null | undefined
): {
  readonly blindHumanByRecordId: Map<string, CodingRecordEntity>;
  readonly incompleteHumanDraftByRecordId: Map<string, CodingRecordEntity>;
} {
  const blindHumanByRecordId = new Map<string, CodingRecordEntity>();
  const incompleteHumanDraftByRecordId = new Map<string, CodingRecordEntity>();

  for (const c of codingRecords) {
    if (c.coderType !== 'HUMAN' || c.status === 'INVALID') continue;
    if (activeProtocolId && c.protocolVersionId && c.protocolVersionId !== activeProtocolId) continue;

    if (isBlindCoreCodingRole(c.codingRole)) {
      const prev = blindHumanByRecordId.get(c.recordId);
      if (!prev || c.createdAt > prev.createdAt) blindHumanByRecordId.set(c.recordId, c);
      continue;
    }

    if (c.status === 'INCOMPLETE') {
      const prevDraft = incompleteHumanDraftByRecordId.get(c.recordId);
      if (!prevDraft || c.createdAt > prevDraft.createdAt) {
        incompleteHumanDraftByRecordId.set(c.recordId, c);
      }
    }
  }

  return { blindHumanByRecordId, incompleteHumanDraftByRecordId };
}
