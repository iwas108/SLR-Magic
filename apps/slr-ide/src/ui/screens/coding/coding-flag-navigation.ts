import {
  isStage4FieldItemList,
  type CodingValidationFlag,
  type Stage4ItemListItem,
  type Stage4Payload,
} from '@/domain/coding/types';

export interface CodingFlagTarget {
  readonly fieldId?: string;
  readonly rowIndex?: number;
  readonly subfield?: string;
  readonly evidenceId?: string;
}

const highlightTimers = new WeakMap<HTMLElement, number>();
const HIGHLIGHT_CLASSES = ['ring-2', 'ring-accent', 'ring-offset-1', 'transition-shadow'];

function extractEvidenceId(message: string): string | undefined {
  const m = /'(E\d+)'/i.exec(message);
  return m?.[1]?.toUpperCase();
}

function extractRowIndex(message: string): number | undefined {
  const m = /\brow\s+(\d+)\b/i.exec(message);
  if (!m?.[1]) return undefined;
  const n = Number.parseInt(m[1], 10);
  return Number.isFinite(n) && n >= 1 ? n - 1 : undefined;
}

function extractSubfield(flag: CodingValidationFlag): string | undefined {
  const msg = flag.message;
  const reqMatch = /missing required\s+([a-z_]+)/i.exec(msg);
  if (reqMatch?.[1]) return reqMatch[1];
  const subMatch = /subfield\s+'([a-z_]+)'/i.exec(msg);
  if (subMatch?.[1]) return subMatch[1];
  const missMatch = /\bmissing\s+(unit|location|value)\b/i.exec(msg);
  if (missMatch?.[1]) return missMatch[1];
  if (/\bother_text\b/i.test(msg)) return 'other_text';
  if (/\bdevice_ref\b/i.test(msg)) return 'device_ref';
  if (/\bmetric_type\b/i.test(msg)) return 'metric_type';
  if (/\baccuracy_metric_verbatim\b/i.test(msg)) return 'accuracy_metric_verbatim';
  if (/\bunit_id\b/i.test(msg)) return 'unit_id';
  if (flag.rule === 'MODEL_FUNCTION_PERCEPTION_NOT_SUPPORTING' || flag.rule === 'MODEL_ROLE_SUPPORTING_FUNCTION_INVALID') return 'role';
  if (flag.rule === 'MODEL_ACCURACY_NA_NOT_BASELINE') return 'accuracy_reporting';
  if (flag.rule === 'CU_OPS_NOT_SIMULATED') return 'measured_on';
  return undefined;
}

function findFieldAndRowByEvidence(
  payload: Stage4Payload,
  evidenceId: string,
  occurrenceIndex: number
): { readonly fieldId?: string; readonly rowIndex?: number } {
  const matches: Array<{ readonly fieldId: string; readonly rowIndex?: number }> = [];
  for (const [fieldId, entry] of Object.entries(payload.fields ?? {})) {
    if (!entry) continue;
    if (isStage4FieldItemList(entry)) {
      if (entry.status === 'NR') continue;
      entry.items.forEach((item, rowIndex) => {
        if ((item.evidence_ids ?? []).includes(evidenceId)) matches.push({ fieldId, rowIndex });
      });
    } else if ((entry.evidence_ids ?? []).includes(evidenceId)) {
      matches.push({ fieldId });
    }
  }
  return matches[occurrenceIndex] ?? matches[0] ?? {};
}

function itemMatchesFlag(
  fieldId: string,
  item: Stage4ItemListItem,
  flag: CodingValidationFlag,
  evidenceId: string | undefined,
  subfield: string | undefined
): boolean {
  if (evidenceId && (flag.rule === 'UNVERIFIED_QUOTE' || flag.rule === 'EVIDENCE_REF_MISSING')) {
    return (item.evidence_ids ?? []).includes(evidenceId);
  }
  if (flag.rule === 'OTHER_REQUIRES_TEXT' && subfield) return String(item[subfield] ?? '').trim() === 'OTHER';
  if (flag.rule === 'MEASUREMENT_UNIT_REQUIRED') return Boolean(String(item.value ?? '').trim()) && !String(item.unit ?? '').trim();
  if (flag.rule === 'MEASUREMENT_LOCATION_REQUIRED') return Boolean(String(item.value ?? '').trim()) && !String(item.location ?? '').trim();
  if (flag.rule === 'INVALID_DEVICE_REF') {
    const ref = /device_ref\s+'([^']+)'/i.exec(flag.message)?.[1]?.trim();
    return Boolean(ref && String(item.device_ref ?? '').trim() === ref);
  }
  if (flag.rule === 'DUPLICATE_UNIT_ID') {
    const uid = /unit_id\s+'([^']+)'/i.exec(flag.message)?.[1]?.trim();
    return Boolean(uid && String(item.unit_id ?? '').trim() === uid);
  }
  if (flag.rule === 'CU_OPS_NOT_SIMULATED') {
    return String(item.metric_type ?? '').trim().toUpperCase() === 'CU_OPS' && String(item.measured_on ?? '').trim().toUpperCase() !== 'SIMULATED';
  }
  if (flag.rule === 'MODEL_FUNCTION_PERCEPTION_NOT_SUPPORTING') {
    return String(item.function ?? '').trim().toUpperCase() === 'PERCEPTION' && String(item.role ?? '').trim().toUpperCase() !== 'SUPPORTING';
  }
  if (flag.rule === 'MODEL_ROLE_SUPPORTING_FUNCTION_INVALID') return String(item.role ?? '').trim().toUpperCase() === 'SUPPORTING';
  if (flag.rule === 'MODEL_ACCURACY_NA_NOT_BASELINE') return String(item.accuracy_reporting ?? '').trim().toUpperCase() === 'NA';
  if (flag.rule === 'TARGET_NOT_EDGE_TWIN_HOST') return String(item.measured_on ?? '').trim().toUpperCase() === 'TARGET';
  if (flag.rule === 'METRIC_TYPE_DIMENSION_MISMATCH') {
    const mt = /metric_type\s+'([^']+)'/i.exec(flag.message)?.[1]?.trim().toUpperCase();
    return Boolean(mt && String(item.metric_type ?? '').trim().toUpperCase() === mt);
  }
  if (flag.rule === 'EVIDENCE_REQUIRED' && fieldId === 'models') return (item.evidence_ids ?? []).length === 0;
  return false;
}

export function resolveFlagNavigationTarget(
  flag: CodingValidationFlag,
  payload: Stage4Payload,
  occurrenceIndex = 0
): CodingFlagTarget {
  const evidenceId = extractEvidenceId(flag.message);
  const subfield = extractSubfield(flag);
  let rowIndex = extractRowIndex(flag.message);
  let fieldId = flag.fieldId ?? (flag.rule === 'NO_R_DESPITE_EC6' ? 'runtime_measurements' : undefined);

  if (!fieldId && evidenceId) {
    const loc = findFieldAndRowByEvidence(payload, evidenceId, occurrenceIndex);
    fieldId = loc.fieldId;
    rowIndex = loc.rowIndex;
  } else if (fieldId && rowIndex === undefined) {
    const entry = payload.fields?.[fieldId];
    if (entry && isStage4FieldItemList(entry) && entry.status !== 'NR') {
      const matched = entry.items
        .map((item, idx) => (itemMatchesFlag(fieldId!, item, flag, evidenceId, subfield) ? idx : -1))
        .filter((idx) => idx >= 0);
      rowIndex = matched[occurrenceIndex] ?? matched[0];
    }
  }
  return { fieldId, rowIndex, subfield, evidenceId };
}

export function flashHighlightElement(el: HTMLElement): void {
  const prior = highlightTimers.get(el);
  if (prior !== undefined) window.clearTimeout(prior);
  el.classList.add(...HIGHLIGHT_CLASSES);
  const timer = window.setTimeout(() => {
    el.classList.remove(...HIGHLIGHT_CLASSES);
    highlightTimers.delete(el);
  }, 1800);
  highlightTimers.set(el, timer);
}

function escapeAttr(val: string): string {
  return val.replace(/["\\]/g, '\\$&');
}

export function scrollToFlagTarget(container: HTMLElement | null, target: CodingFlagTarget): boolean {
  if (!container) return false;
  const { fieldId, rowIndex, subfield, evidenceId } = target;
  const f = fieldId ? escapeAttr(fieldId) : '';
  const s = subfield ? escapeAttr(subfield) : '';
  const e = evidenceId ? escapeAttr(evidenceId) : '';
  const candidates: Array<{ selector: string; focusable: boolean }> = [];
  if (f && rowIndex !== undefined && e) candidates.push({ selector: `[data-field-id="${f}"][data-row-index="${rowIndex}"] [data-evidence-id="${e}"]`, focusable: true });
  if (f && rowIndex !== undefined && s) candidates.push({ selector: `[data-field-id="${f}"][data-row-index="${rowIndex}"] [data-subfield="${s}"]`, focusable: true });
  if (f && rowIndex !== undefined) candidates.push({ selector: `[data-field-id="${f}"][data-row-index="${rowIndex}"]`, focusable: false });
  if (f && e) candidates.push({ selector: `[data-field-card="${f}"] [data-evidence-id="${e}"]`, focusable: true });
  if (f && s) candidates.push({ selector: `[data-field-card="${f}"] [data-subfield="${s}"]`, focusable: true });
  if (f) candidates.push({ selector: `[data-field-card="${f}"]`, focusable: false });
  if (e) candidates.push({ selector: `[data-evidence-id="${e}"]`, focusable: true });

  for (const { selector, focusable } of candidates) {
    const el = container.querySelector<HTMLElement>(selector);
    if (!el) continue;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    flashHighlightElement(el);
    if (focusable) {
      el.querySelector<HTMLElement>('input, select, textarea')?.focus({ preventScroll: true });
    }
    return true;
  }
  return false;
}
