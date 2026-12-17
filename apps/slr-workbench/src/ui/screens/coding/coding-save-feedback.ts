import {
  isStage4FieldItemList,
  type CodingRecordEntity,
  type CodingValidationFlag,
  type CodingValidationResult,
  type Stage4Payload,
} from '@/domain/coding/types';

const BLOCKING_INCOMPLETE_RULES = new Set([
  'INCOMPLETE_REQUIRED_SUBFIELD',
  'FIELD_MISSING',
  'SINGLE_CHOICE_CARDINALITY',
  'MULTI_CHOICE_CARDINALITY',
  'MEASUREMENT_VALUE_REQUIRED',
  'EVIDENCE_REQUIRED',
]);

export function formatIncompleteOrInvalidSaveMessage(saved: CodingRecordEntity): string {
  const allFlags = saved.validation?.flags ?? [];
  const filtered =
    saved.status === 'INCOMPLETE'
      ? allFlags.filter((f) => BLOCKING_INCOMPLETE_RULES.has(f.rule) || f.severity === 'ERROR')
      : allFlags.filter((f) => f.severity === 'ERROR');
  const blocking = filtered.length > 0 ? filtered : allFlags;
  const shown = blocking.slice(0, 5).map((f) => f.message).join(' ');
  const rest = blocking.length > 5 ? ` (+${blocking.length - 5} more)` : '';
  const summary = `${shown}${rest}`.trim();

  if (saved.status === 'INCOMPLETE') {
    return `Saved as an incomplete draft; active coding remains unchanged until required fields are completed. Your edits are kept in the form.${summary ? ` ${summary}` : ''}`;
  }
  return `Save failed (${saved.status}); active coding remains unchanged. Your edits are kept in the form.${summary ? ` ${summary}` : ''}`;
}

function collectStoredUnverifiedQuoteFlags(
  payload: Stage4Payload,
  unverifiedSet: ReadonlySet<string>
): CodingValidationFlag[] {
  const flags: CodingValidationFlag[] = [];
  const cited = new Set<string>();
  for (const [fieldId, entry] of Object.entries(payload.fields ?? {})) {
    if (!entry) continue;
    if (isStage4FieldItemList(entry)) {
      if (entry.status === 'NR') continue;
      for (const item of entry.items) {
        for (const eid of item.evidence_ids ?? []) {
          if (!unverifiedSet.has(eid)) continue;
          cited.add(eid);
          flags.push({ fieldId, rule: 'UNVERIFIED_QUOTE', message: `Item in '${fieldId}' references unverified quote '${eid}'.`, severity: 'WARNING' });
        }
      }
    } else {
      for (const eid of entry.evidence_ids ?? []) {
        if (!unverifiedSet.has(eid)) continue;
        cited.add(eid);
        flags.push({ fieldId, rule: 'UNVERIFIED_QUOTE', message: `Field '${fieldId}' references unverified quote '${eid}'.`, severity: 'WARNING' });
      }
    }
  }
  for (const eid of unverifiedSet) {
    if (!cited.has(eid)) {
      flags.push({ rule: 'UNVERIFIED_QUOTE', message: `Evidence quote '${eid}' could not be verified in the PDF text.`, severity: 'WARNING' });
    }
  }
  return flags;
}

export function resolveDisplayedValidation(params: {
  readonly codingRecord: CodingRecordEntity | null;
  readonly liveValidation: CodingValidationResult | undefined;
  readonly draftPayload: Stage4Payload;
  readonly dirty: boolean;
  readonly hideAiForBlindMode: boolean;
  readonly isHumanRecord: boolean;
}): CodingValidationResult | undefined {
  const { codingRecord, liveValidation, draftPayload, dirty, hideAiForBlindMode, isHumanRecord } = params;
  if (!liveValidation) return isHumanRecord ? codingRecord?.validation : undefined;

  const evidence = draftPayload.evidence ?? [];
  const storedUnverifiedSet = new Set<string>();
  for (const ev of evidence) {
    if (ev.quote_verified === 'UNVERIFIED' || ev.quote_verified === 'CHECK_IN_PDF_VISUAL') {
      storedUnverifiedSet.add(ev.id);
    }
  }
  if (!dirty && (!hideAiForBlindMode || isHumanRecord)) {
    const evIds = new Set(evidence.map((e) => e.id));
    for (const eid of codingRecord?.validation?.unverifiedQuotes ?? []) {
      if (evIds.has(eid)) storedUnverifiedSet.add(eid);
    }
  }
  if (storedUnverifiedSet.size === 0) return liveValidation;

  const extraFlags = collectStoredUnverifiedQuoteFlags(draftPayload, storedUnverifiedSet);
  const existingQuoteFlagKeys = new Set(
    liveValidation.flags
      .filter((f) => f.rule === 'UNVERIFIED_QUOTE')
      .map((f) => `${f.fieldId ?? ''}:${f.message}`)
  );
  const mergedFlags = [
    ...liveValidation.flags,
    ...extraFlags.filter((f) => !existingQuoteFlagKeys.has(`${f.fieldId ?? ''}:${f.message}`)),
  ];
  const mergedUnverified = Array.from(new Set([...liveValidation.unverifiedQuotes, ...storedUnverifiedSet]));
  const status =
    liveValidation.status === 'INVALID' || liveValidation.status === 'INCOMPLETE'
      ? liveValidation.status
      : mergedFlags.some((f) => f.severity === 'WARNING') || mergedUnverified.length > 0
        ? 'VALID_WITH_FLAGS'
        : 'VALID';

  return { status, flags: mergedFlags, unverifiedQuotes: mergedUnverified };
}

export interface PreSaveIncompleteWarning {
  readonly missingFlags: readonly CodingValidationFlag[];
}

export function checkPreSaveIncompleteWarning(params: {
  readonly liveValidation: Pick<CodingValidationResult, 'status' | 'flags'> | null | undefined;
  readonly incompleteSubfields?: readonly { readonly fieldId: string; readonly message: string }[];
  readonly coreFieldsOnly: boolean;
  readonly hideAiForBlindMode: boolean;
}): PreSaveIncompleteWarning | null {
  if (params.coreFieldsOnly || params.hideAiForBlindMode) return null;
  if (!params.liveValidation || params.liveValidation.status !== 'INCOMPLETE') return null;

  const blockingFlags = params.liveValidation.flags.filter((f) => BLOCKING_INCOMPLETE_RULES.has(f.rule));
  if (blockingFlags.length > 0) {
    return { missingFlags: blockingFlags };
  }
  const fallbackFlags: CodingValidationFlag[] = (params.incompleteSubfields ?? []).map((issue) => ({
    fieldId: issue.fieldId,
    rule: 'INCOMPLETE_REQUIRED_SUBFIELD',
    message: issue.message,
    severity: 'WARNING',
  }));
  return {
    missingFlags:
      fallbackFlags.length > 0
        ? fallbackFlags
        : [{ rule: 'INCOMPLETE_REQUIRED_SUBFIELD', message: 'One or more required subfields are missing.', severity: 'WARNING' }],
  };
}

export function formatQueueValidationTooltip(coding: CodingRecordEntity): string | undefined {
  if (coding.status === 'VALID') return undefined;
  const allFlags = coding.validation?.flags ?? [];
  const flags = coding.status === 'INCOMPLETE'
    ? allFlags
    : allFlags.filter((f) => f.rule !== 'INCOMPLETE_REQUIRED_SUBFIELD');
  if (flags.length > 0) {
    const shown = flags.slice(0, 3).map((f) => f.message).join(' | ');
    const more = flags.length > 3 ? ` (+${flags.length - 3} more)` : '';
    return `${flags.length} flag${flags.length === 1 ? '' : 's'}: ${shown}${more}`;
  }
  const unverified = coding.validation?.unverifiedQuotes ?? [];
  if (unverified.length > 0) return `Unverified quotes: ${unverified.join(', ')}`;
  return undefined;
}
