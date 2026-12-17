import {
  isStage4FieldItemList,
  type Stage4EvidenceItem,
  type Stage4FieldEntry,
  type Stage4FieldItemList,
  type Stage4FieldMeasurement,
  type Stage4FieldSingleChoice,
  type Stage4ItemListItem,
  type Stage4Payload,
} from './types';

export function nextEvidenceId(evidence: readonly Stage4EvidenceItem[]): string {
  let maxNum = 0;
  for (const ev of evidence) {
    const match = /^E(\d+)$/i.exec(ev.id.trim());
    if (match && match[1]) {
      const n = Number.parseInt(match[1], 10);
      if (!Number.isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `E${maxNum + 1}`;
}

export function countEvidenceReferences(
  payload: Stage4Payload,
  evidenceId: string
): number {
  let count = 0;
  for (const entry of Object.values(payload.fields ?? {})) {
    if (!entry) continue;
    if (isStage4FieldItemList(entry)) {
      for (const item of entry.items) {
        if ((item.evidence_ids ?? []).includes(evidenceId)) count += 1;
      }
    } else if ((entry.evidence_ids ?? []).includes(evidenceId)) {
      count += 1;
    }
  }
  return count;
}

const SCALAR_OR_MEASUREMENT_TYPES = new Set(['measurement', 'boolean', 'numeric', 'free_text']);

function updateFieldEvidenceIds(
  payload: Stage4Payload,
  fieldId: string,
  itemIndex: number | undefined,
  updater: (prevIds: readonly string[]) => readonly string[],
  fieldType?: string
): Stage4Payload {
  const fields = { ...(payload.fields ?? {}) };
  const existing = fields[fieldId];

  if (itemIndex !== undefined) {
    const listEntry: Stage4FieldItemList =
      existing && isStage4FieldItemList(existing)
        ? existing
        : { status: 'CODED', items: [] };
    const nextItems = listEntry.items.map((item, idx) =>
      idx === itemIndex
        ? { ...item, evidence_ids: updater(item.evidence_ids ?? []) }
        : item
    );
    fields[fieldId] = { ...listEntry, items: nextItems };
    return { ...payload, fields };
  }

  const scalarEntry: Stage4FieldEntry =
    existing ??
    (fieldType && SCALAR_OR_MEASUREMENT_TYPES.has(fieldType)
      ? ({ status: 'CODED', evidence_ids: [] } as Stage4FieldMeasurement)
      : ({ codes: [], evidence_ids: [] } as Stage4FieldSingleChoice));
  if (isStage4FieldItemList(scalarEntry)) {
    return payload;
  }
  const prevIds = (scalarEntry as Stage4FieldSingleChoice | Stage4FieldMeasurement).evidence_ids ?? [];
  fields[fieldId] = { ...scalarEntry, evidence_ids: updater(prevIds) };
  return { ...payload, fields };
}

export function addNewEvidenceToField(
  payload: Stage4Payload,
  fieldId: string,
  itemIndex?: number,
  initial?: { readonly quote?: string; readonly location?: string },
  fieldType?: string
): { readonly payload: Stage4Payload; readonly evidenceId: string } {
  const evidence = payload.evidence ?? [];
  const evidenceId = nextEvidenceId(evidence);
  const newEv: Stage4EvidenceItem = {
    id: evidenceId,
    quote: initial?.quote ?? '',
    location: initial?.location ?? '',
  };
  const withRef = updateFieldEvidenceIds(
    payload,
    fieldId,
    itemIndex,
    (ids) => (ids.includes(evidenceId) ? ids : [...ids, evidenceId]),
    fieldType
  );
  return {
    payload: { ...withRef, evidence: [...evidence, newEv] },
    evidenceId,
  };
}

export function linkExistingEvidenceToField(
  payload: Stage4Payload,
  evidenceId: string,
  fieldId: string,
  itemIndex?: number,
  fieldType?: string
): Stage4Payload {
  if (!(payload.evidence ?? []).some((e) => e.id === evidenceId)) {
    return payload;
  }
  return updateFieldEvidenceIds(
    payload,
    fieldId,
    itemIndex,
    (ids) => (ids.includes(evidenceId) ? ids : [...ids, evidenceId]),
    fieldType
  );
}

export function unlinkEvidenceFromField(
  payload: Stage4Payload,
  evidenceId: string,
  fieldId: string,
  itemIndex?: number,
  fieldType?: string
): Stage4Payload {
  const nextPayload = updateFieldEvidenceIds(
    payload,
    fieldId,
    itemIndex,
    (ids) => ids.filter((id) => id !== evidenceId),
    fieldType
  );
  if (countEvidenceReferences(nextPayload, evidenceId) === 0) {
    return {
      ...nextPayload,
      evidence: (nextPayload.evidence ?? []).filter((e) => e.id !== evidenceId),
    };
  }
  return nextPayload;
}

export function updateEvidenceItem(
  payload: Stage4Payload,
  evidenceId: string,
  patch: { readonly quote?: string; readonly location?: string }
): Stage4Payload {
  const nextEvidence = (payload.evidence ?? []).map((ev) => {
    if (ev.id !== evidenceId) return ev;
    const nextQuote = patch.quote !== undefined ? patch.quote : ev.quote;
    const nextLocation = patch.location !== undefined ? patch.location : ev.location;
    const changed = nextQuote !== ev.quote || nextLocation !== ev.location;
    if (!changed) return ev;
    return {
      id: ev.id,
      quote: nextQuote,
      location: nextLocation,
    };
  });
  return { ...payload, evidence: nextEvidence };
}

export function pruneEmptyOrOrphanEvidence(payload: Stage4Payload): Stage4Payload {
  const rawEvidence = payload.evidence ?? [];
  const validIds = new Set(
    rawEvidence
      .filter((e) => e.quote.trim().length > 0 || e.location.trim().length > 0)
      .map((e) => e.id)
  );

  const nextFields: Record<string, Stage4FieldEntry> = {};
  for (const [fieldId, entry] of Object.entries(payload.fields ?? {})) {
    if (!entry) continue;
    if (isStage4FieldItemList(entry)) {
      const nextItems: Stage4ItemListItem[] = entry.items.map((item) => ({
        ...item,
        evidence_ids: (item.evidence_ids ?? []).filter((id) => validIds.has(id)),
      }));
      nextFields[fieldId] = { ...entry, items: nextItems };
    } else if ('evidence_ids' in entry) {
      nextFields[fieldId] = {
        ...entry,
        evidence_ids: (entry.evidence_ids ?? []).filter((id) => validIds.has(id)),
      };
    } else {
      nextFields[fieldId] = entry;
    }
  }

  const prunedPayload: Stage4Payload = { ...payload, fields: nextFields };
  const referencedIds = new Set<string>();
  for (const id of validIds) {
    if (countEvidenceReferences(prunedPayload, id) > 0) {
      referencedIds.add(id);
    }
  }

  return {
    ...prunedPayload,
    evidence: rawEvidence.filter((e) => referencedIds.has(e.id)),
  };
}
