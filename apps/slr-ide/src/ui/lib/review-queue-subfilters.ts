import type { EligibilityCriterion } from '@/domain/protocol/protocol-version';
import type { ScreeningStageUi } from '@/ui/types';
import { ENUM_DISPLAY_LABELS } from './enum-labels';
import { findCriterionByCode, getStageCriteria } from './protocol-criteria';

export interface ExcludeSubFilterOption {
  readonly id: string | null;
  readonly code: string;
  readonly label: string;
  readonly title: string | null;
  readonly count: number | null;
}

export interface NeedsHumanSubFilterOption {
  readonly id: string | null;
  readonly label: string;
  readonly count: number | null;
}

function compareExclusionCodes(a: string, b: string): number {
  if (a === 'NONE' && b !== 'NONE') return 1;
  if (b === 'NONE' && a !== 'NONE') return -1;
  const ma = /^EC-(\d+)$/i.exec(a);
  const mb = /^EC-(\d+)$/i.exec(b);
  if (ma && mb) return Number(ma[1]) - Number(mb[1]);
  if (ma) return -1;
  if (mb) return 1;
  return a.localeCompare(b);
}

export function formatSubFilterDisplayLabel(
  code: string,
  protocolCriteria?: ReadonlyArray<EligibilityCriterion>
): string {
  const crit = protocolCriteria ? findCriterionByCode(protocolCriteria, code) : undefined;
  if (crit) return `${crit.code} · ${crit.title}`;
  const enumLabel = ENUM_DISPLAY_LABELS[code];
  if (enumLabel) return enumLabel;
  const words = code.trim().replace(/_/g, ' ').toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : code;
}

export function buildExcludeSubFilterOptions(params: {
  readonly stage: ScreeningStageUi;
  readonly protocolCriteria: ReadonlyArray<EligibilityCriterion>;
  readonly excludedByCode?: Readonly<Record<string, number>> | null;
  readonly activeSubFilter?: string | null;
}): ReadonlyArray<ExcludeSubFilterOption> {
  const { stage, protocolCriteria, excludedByCode, activeSubFilter } = params;
  const stageCriteria = getStageCriteria(protocolCriteria, stage);
  const seen = new Set<string>();
  const entries: ExcludeSubFilterOption[] = [];

  for (const c of stageCriteria) {
    seen.add(c.code);
    entries.push({
      id: c.code,
      code: c.code,
      label: c.code,
      title: c.title,
      count: excludedByCode ? (excludedByCode[c.code] ?? 0) : null,
    });
  }

  const extras: string[] = [];
  if (excludedByCode) {
    for (const [code, cnt] of Object.entries(excludedByCode)) {
      if (!seen.has(code) && (cnt > 0 || code === activeSubFilter)) {
        seen.add(code);
        extras.push(code);
      }
    }
  }
  if (activeSubFilter && !seen.has(activeSubFilter)) {
    seen.add(activeSubFilter);
    extras.push(activeSubFilter);
  }
  extras.sort(compareExclusionCodes);

  for (const code of extras) {
    const crit = findCriterionByCode(protocolCriteria, code);
    entries.push({
      id: code,
      code,
      label: code === 'NONE' ? 'No code' : code,
      title: crit?.title ?? (code === 'NONE' ? 'No exclusion code recorded' : null),
      count: excludedByCode ? (excludedByCode[code] ?? 0) : null,
    });
  }

  if (entries.length === 0) return [];
  return [{ id: null, code: 'All', label: 'All', title: null, count: null }, ...entries];
}

export function buildNeedsHumanSubFilterOptions(params: {
  readonly needsHumanByReason?: Readonly<Record<string, number>> | null;
  readonly activeSubFilter?: string | null;
}): ReadonlyArray<NeedsHumanSubFilterOption> {
  const { needsHumanByReason, activeSubFilter } = params;
  const reasonMap = new Map<string, number>();

  if (needsHumanByReason) {
    for (const [reason, count] of Object.entries(needsHumanByReason)) {
      if (count > 0) reasonMap.set(reason, count);
    }
  }
  if (activeSubFilter && !reasonMap.has(activeSubFilter)) {
    reasonMap.set(activeSubFilter, 0);
  }
  if (reasonMap.size === 0) return [];

  const mapped: NeedsHumanSubFilterOption[] = [...reasonMap.entries()]
    .map(([reason, count]) => ({
      id: reason,
      label: formatSubFilterDisplayLabel(reason),
      count,
    }))
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0) || a.label.localeCompare(b.label));

  return [{ id: null, label: 'All', count: null }, ...mapped];
}
