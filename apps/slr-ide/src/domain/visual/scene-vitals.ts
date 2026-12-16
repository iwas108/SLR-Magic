import {
  buildHardwareMap,
  evaluateRuntimeItemV2Rmn,
  V2_DEFAULT_TIER_ORDER,
  V2_EDGE_TIERS,
} from '@/domain/coding/derive-v2';
import type { HardwareUnitInfo } from '@/domain/coding/derive-v2-constants';
import {
  isStage4FieldItemList,
  type Stage4EvidenceItem,
  type Stage4ItemListItem,
  type Stage4Payload,
} from '@/domain/coding/types';
import type { AnatomyTemplate } from './template-schema';

export type SceneStatus = 'R' | 'M' | 'N' | 'ABSENT';

export interface EvidenceRef {
  readonly quote: string;
  readonly location: string;
  readonly field: string;
  readonly itemIndex?: number;
}

export interface SceneRingValue {
  readonly value: string;
  readonly unit: string;
  readonly statistic?: string;
  readonly metricVerbatim?: string;
  readonly scope?: string;
  readonly measuredOn?: string;
  readonly phase?: string;
  readonly rmn: 'R' | 'M';
  readonly reasons: readonly string[];
  readonly evidence: EvidenceRef;
}

export interface SceneRing {
  readonly id: string;
  readonly hostId: string;
  readonly dimension: string;
  readonly status: SceneStatus;
  readonly style: string;
  readonly label: string;
  readonly values: readonly SceneRingValue[];
}

export interface ScenePulse {
  readonly active: boolean;
  readonly periodMs: number;
  readonly sourceMetricType: string | null;
  readonly verbatimLabel: string;
}

export function resolveEvidenceRefs(
  evidenceIds: readonly string[] | undefined,
  evidenceMap: ReadonlyMap<string, Stage4EvidenceItem>,
  field: string,
  itemIndex?: number,
  fallbackLocation?: string
): EvidenceRef[] {
  const refs: EvidenceRef[] = [];
  for (const eid of evidenceIds ?? []) {
    const ev = evidenceMap.get(eid);
    if (ev) {
      refs.push({
        quote: ev.quote,
        location: ev.location || fallbackLocation || 'Not stated',
        field,
        ...(itemIndex !== undefined ? { itemIndex } : {}),
      });
    }
  }
  return refs;
}

export function resolveVitalHostId(
  hwItems: readonly Stage4ItemListItem[],
  template: AnatomyTemplate
): string {
  const hostRole = template.vitals.host.role;
  const twinHosts = hwItems.filter((h) => String(h.role ?? '').trim().toUpperCase() === hostRole);
  if (twinHosts.length === 0) return 'host-unassigned';

  const edgeHosts = twinHosts.filter((h) => V2_EDGE_TIERS.has(String(h.tier ?? '').trim().toUpperCase()));
  const candidates = edgeHosts.length > 0 ? edgeHosts : twinHosts;

  let best = candidates[0]!;
  let bestIdx = Infinity;
  for (const cand of candidates) {
    const idx = V2_DEFAULT_TIER_ORDER.indexOf(String(cand.tier ?? '').trim().toUpperCase());
    if (idx !== -1 && idx < bestIdx) {
      bestIdx = idx;
      best = cand;
    }
  }
  const uid = String(best.unit_id ?? '').trim();
  return uid ? `device-${uid}` : 'host-unassigned';
}

function buildRingValue(
  item: Stage4ItemListItem,
  idx: number,
  hwMap: Map<string, HardwareUnitInfo>,
  evidenceMap: ReadonlyMap<string, Stage4EvidenceItem>,
  sourceField: string
): SceneRingValue {
  const rmnRes = evaluateRuntimeItemV2Rmn(item, hwMap);
  const refs = resolveEvidenceRefs(item.evidence_ids, evidenceMap, sourceField, idx, item.location);
  const primaryRef: EvidenceRef = refs[0] ?? {
    quote: item.metric_verbatim ? String(item.metric_verbatim) : '',
    location: item.location ? String(item.location) : 'Not stated',
    field: sourceField,
    itemIndex: idx,
  };
  return {
    value: String(item.value ?? ''),
    unit: String(item.unit ?? ''),
    ...(item.statistic ? { statistic: String(item.statistic) } : {}),
    ...(item.metric_verbatim ? { metricVerbatim: String(item.metric_verbatim) } : {}),
    ...(item.scope ? { scope: String(item.scope) } : {}),
    ...(item.measured_on ? { measuredOn: String(item.measured_on) } : {}),
    ...(item.phase ? { phase: String(item.phase) } : {}),
    rmn: rmnRes.rmn,
    reasons: rmnRes.reasons,
    evidence: primaryRef,
  };
}

export function buildVitalRings(
  payload: Stage4Payload,
  hwItems: readonly Stage4ItemListItem[],
  evidenceMap: ReadonlyMap<string, Stage4EvidenceItem>,
  template: AnatomyTemplate
): SceneRing[] {
  const rtEntry = payload.fields[template.vitals.source];
  const rtItems = rtEntry && isStage4FieldItemList(rtEntry) && rtEntry.status === 'CODED'
    ? rtEntry.items
    : [];
  const hwMap = buildHardwareMap(hwItems);
  const hostId = resolveVitalHostId(hwItems, template);

  return template.vitals.dimensions.map((dim) => {
    const dimItems = rtItems
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => String(item[template.vitals.group_by] ?? '').trim().toUpperCase() === dim);

    if (dimItems.length === 0) {
      return {
        id: `ring-${dim}`,
        hostId,
        dimension: dim,
        status: 'N',
        style: template.vitals.styles.N,
        label: `${dim}: not reported`,
        values: [],
      };
    }

    const values = dimItems.map(({ item, idx }) =>
      buildRingValue(item, idx, hwMap, evidenceMap, template.vitals.source)
    );
    const hasR = values.some((v) => v.rmn === 'R');
    const status: SceneStatus = hasR ? 'R' : 'M';
    return {
      id: `ring-${dim}`,
      hostId,
      dimension: dim,
      status,
      style: hasR ? template.vitals.styles.R : template.vitals.styles.M,
      label: hasR ? `${dim}: reported (R)` : `${dim}: mentioned (not R)`,
      values,
    };
  });
}

const TIME_UNIT_TO_MS: Readonly<Record<string, number>> = {
  ns: 1e-6,
  us: 1e-3,
  'µs': 1e-3,
  'μs': 1e-3,
  ms: 1,
  s: 1000,
};

function parseScalarTimeMs(valueStr: string, unitStr: string): number | null {
  const cleanVal = valueStr.trim();
  if (!/^\d+(?:\.\d+)?$/.test(cleanVal)) return null;
  const num = Number(cleanVal);
  if (num <= 0) return null;
  const mult = TIME_UNIT_TO_MS[unitStr.trim().toLowerCase()];
  if (mult === undefined) return null;
  return num * mult;
}

function statPriority(stat: string): number {
  const s = stat.trim().toUpperCase();
  if (s === 'MEAN' || s === 'MEDIAN' || s === 'NOT_STATED' || s === '') return 2;
  return 1;
}

const DEFAULT_PULSE_MS = 1600;

export function computeWithinPaperPulseFromItems(
  rtItems: readonly Stage4ItemListItem[],
  hwItems: readonly Stage4ItemListItem[],
  template: AnatomyTemplate
): ScenePulse {
  const hwMap = buildHardwareMap(hwItems);
  const allowedTypes = template.vitals.pulse_from.metric_types;
  const rCandidates = rtItems
    .filter((it) => {
      const mt = String(it.metric_type ?? '').trim().toUpperCase();
      return allowedTypes.includes(mt) && evaluateRuntimeItemV2Rmn(it, hwMap).rmn === 'R';
    })
    .sort((a, b) => {
      const depDiff = (b.deployed === true ? 1 : 0) - (a.deployed === true ? 1 : 0);
      if (depDiff !== 0) return depDiff;
      const mtA = allowedTypes.indexOf(String(a.metric_type).trim().toUpperCase());
      const mtB = allowedTypes.indexOf(String(b.metric_type).trim().toUpperCase());
      if (mtA !== mtB) return mtA - mtB;
      return statPriority(String(b.statistic ?? '')) - statPriority(String(a.statistic ?? ''));
    });

  if (rCandidates.length === 0) {
    return { active: false, periodMs: DEFAULT_PULSE_MS, sourceMetricType: null, verbatimLabel: 'no measured loop time' };
  }

  const chosen = rCandidates[0]!;
  const valStr = String(chosen.value).trim();
  const unitStr = String(chosen.unit).trim();
  const metricType = String(chosen.metric_type).trim().toUpperCase();
  const verbatimLabel = `${valStr} ${unitStr}`;
  const ms = parseScalarTimeMs(valStr, unitStr);
  if (ms === null) {
    return { active: false, periodMs: DEFAULT_PULSE_MS, sourceMetricType: metricType, verbatimLabel };
  }

  const [minMs, maxMs] = template.vitals.pulse_from.clamp_ms;
  const clamped = Math.min(maxMs, Math.max(minMs, ms));
  const minLog = Math.log10(minMs);
  const maxLog = Math.log10(maxMs);
  const norm = (Math.log10(clamped) - minLog) / (maxLog - minLog);
  const periodMs = Math.round(500 + norm * 2500);
  return { active: true, periodMs, sourceMetricType: metricType, verbatimLabel };
}
