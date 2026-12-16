import type { Stage4ItemListItem, Stage4Payload } from '../coding/types';
import {
  compareNumericOrStringValues,
  comparePairedItemValues,
  compareUnits,
  getItemKey,
  getItemListItems,
} from './coding-item-comparison';

export interface DeviceInfo {
  readonly tier: string;
  readonly role: string;
}

export interface CodedSubfieldSpec {
  readonly name: string;
  readonly mode: 'code' | 'num_or_str' | 'unit' | 'bool';
  readonly get: (item: Stage4ItemListItem, deviceLookup: ReadonlyMap<string, DeviceInfo>) => string;
}

export interface MatchedItemPair {
  readonly humanItem: Stage4ItemListItem | null;
  readonly aiItem: Stage4ItemListItem | null;
  readonly agreed: boolean;
  readonly differingSubfields: readonly string[];
}

const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v).trim());

export function buildDeviceLookup(payload: Stage4Payload): ReadonlyMap<string, DeviceInfo> {
  const map = new Map<string, DeviceInfo>();
  for (const hw of getItemListItems(payload, 'hardware_units')) {
    const unitId = str(hw.unit_id).toUpperCase();
    if (!unitId) continue;
    map.set(unitId, {
      tier: str(hw.tier).toUpperCase() || 'NR',
      role: str(hw.role).toUpperCase() || 'NR',
    });
  }
  return map;
}

export function resolveDeviceInfo(
  item: Stage4ItemListItem,
  deviceLookup: ReadonlyMap<string, DeviceInfo>
): DeviceInfo {
  const ref = str(item.device_ref).toUpperCase();
  if (ref && ref !== 'NR') {
    const found = deviceLookup.get(ref);
    if (found) return found;
  }
  return { tier: 'NR', role: 'NR' };
}

export const CODED_SUBFIELD_SPECS: Readonly<Record<string, readonly CodedSubfieldSpec[]>> = {
  hardware_units: [
    { name: 'tier', mode: 'code', get: (it) => str(it.tier) },
    { name: 'role', mode: 'code', get: (it) => str(it.role) },
  ],
  runtime_measurements: [
    { name: 'dimension', mode: 'code', get: (it) => str(it.dimension) },
    { name: 'metric_type', mode: 'code', get: (it) => str(it.metric_type) },
    { name: 'measured_on', mode: 'code', get: (it) => str(it.measured_on) },
    { name: 'phase', mode: 'code', get: (it) => str(it.phase) },
    { name: 'value', mode: 'num_or_str', get: (it) => str(it.value) },
    { name: 'unit', mode: 'unit', get: (it) => str(it.unit) },
    { name: 'statistic', mode: 'code', get: (it) => str(it.statistic) },
    { name: 'scope', mode: 'code', get: (it) => str(it.scope) },
    { name: 'deployed', mode: 'bool', get: (it) => (it.deployed === undefined ? '' : String(Boolean(it.deployed))) },
    { name: 'device_tier', mode: 'code', get: (it, dev) => resolveDeviceInfo(it, dev).tier },
    { name: 'device_role', mode: 'code', get: (it, dev) => resolveDeviceInfo(it, dev).role },
  ],
  models: [
    { name: 'family', mode: 'code', get: (it) => str(it.family) },
    { name: 'function', mode: 'code', get: (it) => str(it.function) },
    { name: 'role', mode: 'code', get: (it) => str(it.role) },
    { name: 'host', mode: 'code', get: (it) => str(it.host) },
    { name: 'model_update', mode: 'code', get: (it) => str(it.model_update) },
    { name: 'accuracy_reporting', mode: 'code', get: (it) => str(it.accuracy_reporting) },
    { name: 'asset_nature', mode: 'code', get: (it) => str(it.asset_nature ?? it.nature) },
  ],
  protocols: [
    { name: 'layer', mode: 'code', get: (it) => str(it.layer) },
  ],
  resource_budget: [
    { name: 'value', mode: 'num_or_str', get: (it) => str(it.limit_value ?? it.value) },
    { name: 'unit', mode: 'unit', get: (it) => str(it.unit) },
  ],
  physical_footprint: [
    { name: 'kind', mode: 'code', get: (it) => str(it.kind) },
    { name: 'value', mode: 'num_or_str', get: (it) => str(it.value) },
    { name: 'unit', mode: 'unit', get: (it) => str(it.unit) },
  ],
};

function codedValueEqual(mode: CodedSubfieldSpec['mode'], a: string, b: string): boolean {
  if (mode === 'code') return a.toUpperCase() === b.toUpperCase();
  if (mode === 'num_or_str') return compareNumericOrStringValues(a, b);
  if (mode === 'unit') return compareUnits(a, b);
  return a === b;
}

function compareCodedItems(
  specs: readonly CodedSubfieldSpec[],
  hItem: Stage4ItemListItem,
  aItem: Stage4ItemListItem,
  hDev: ReadonlyMap<string, DeviceInfo>,
  aDev: ReadonlyMap<string, DeviceInfo>
): { readonly equalCount: number; readonly diffs: readonly string[] } {
  if (specs.length === 0) {
    const eq = JSON.stringify(hItem) === JSON.stringify(aItem);
    return { equalCount: eq ? 1 : 0, diffs: eq ? [] : ['item_mismatch'] };
  }
  let equalCount = 0;
  const diffs: string[] = [];
  for (const spec of specs) {
    const hVal = spec.get(hItem, hDev);
    const aVal = spec.get(aItem, aDev);
    if (codedValueEqual(spec.mode, hVal, aVal)) {
      equalCount += 1;
    } else {
      diffs.push(`${spec.name} (human="${hVal}" vs ai="${aVal}")`);
    }
  }
  return { equalCount, diffs };
}

export function matchItemListBest(
  fieldId: string,
  humanItems: readonly Stage4ItemListItem[],
  aiItems: readonly Stage4ItemListItem[],
  humanPayload: Stage4Payload,
  aiPayload: Stage4Payload
): readonly MatchedItemPair[] {
  const specs = CODED_SUBFIELD_SPECS[fieldId] ?? [];
  const totalSpecs = specs.length === 0 ? 1 : specs.length;
  const hDev = buildDeviceLookup(humanPayload);
  const aDev = buildDeviceLookup(aiPayload);

  const usedH = new Set<number>();
  const usedA = new Set<number>();
  const matched: MatchedItemPair[] = [];

  for (let hIdx = 0; hIdx < humanItems.length; hIdx++) {
    for (let aIdx = 0; aIdx < aiItems.length; aIdx++) {
      if (usedA.has(aIdx)) continue;
      const cmp = compareCodedItems(specs, humanItems[hIdx]!, aiItems[aIdx]!, hDev, aDev);
      if (cmp.equalCount === totalSpecs) {
        usedH.add(hIdx);
        usedA.add(aIdx);
        matched.push({ humanItem: humanItems[hIdx]!, aiItem: aiItems[aIdx]!, agreed: true, differingSubfields: [] });
        break;
      }
    }
  }

  const candidates: Array<{ hIdx: number; aIdx: number; score: number; diffs: readonly string[] }> = [];
  for (let hIdx = 0; hIdx < humanItems.length; hIdx++) {
    if (usedH.has(hIdx)) continue;
    for (let aIdx = 0; aIdx < aiItems.length; aIdx++) {
      if (usedA.has(aIdx)) continue;
      const cmp = compareCodedItems(specs, humanItems[hIdx]!, aiItems[aIdx]!, hDev, aDev);
      if (cmp.equalCount > 0) {
        candidates.push({ hIdx, aIdx, score: cmp.equalCount, diffs: cmp.diffs });
      }
    }
  }
  candidates.sort((x, y) => y.score - x.score || x.hIdx - y.hIdx || x.aIdx - y.aIdx);

  for (const c of candidates) {
    if (usedH.has(c.hIdx) || usedA.has(c.aIdx)) continue;
    usedH.add(c.hIdx);
    usedA.add(c.aIdx);
    matched.push({
      humanItem: humanItems[c.hIdx]!,
      aiItem: aiItems[c.aIdx]!,
      agreed: false,
      differingSubfields: c.diffs,
    });
  }

  for (let hIdx = 0; hIdx < humanItems.length; hIdx++) {
    if (!usedH.has(hIdx)) {
      matched.push({ humanItem: humanItems[hIdx]!, aiItem: null, agreed: false, differingSubfields: ['unmatched_human_only'] });
    }
  }
  for (let aIdx = 0; aIdx < aiItems.length; aIdx++) {
    if (!usedA.has(aIdx)) {
      matched.push({ humanItem: null, aiItem: aiItems[aIdx]!, agreed: false, differingSubfields: ['unmatched_ai_only'] });
    }
  }

  return matched;
}

export function evaluateItemListStrictPair(
  fieldId: string,
  aiItems: readonly Stage4ItemListItem[],
  humanItems: readonly Stage4ItemListItem[]
): { readonly totalUnits: number; readonly matchedUnits: number; readonly paperAgreed: boolean } {
  if (aiItems.length === 0 && humanItems.length === 0) {
    return { totalUnits: 1, matchedUnits: 1, paperAgreed: true };
  }
  const aiGroups = new Map<string, Stage4ItemListItem[]>();
  const humanGroups = new Map<string, Stage4ItemListItem[]>();
  for (const it of aiItems) {
    const k = getItemKey(fieldId, it);
    const list = aiGroups.get(k) ?? [];
    list.push(it);
    aiGroups.set(k, list);
  }
  for (const it of humanItems) {
    const k = getItemKey(fieldId, it);
    const list = humanGroups.get(k) ?? [];
    list.push(it);
    humanGroups.set(k, list);
  }
  const allKeys = new Set([...aiGroups.keys(), ...humanGroups.keys()]);
  let totalUnits = 0;
  let matchedUnits = 0;
  let paperAgreed = true;
  for (const k of allKeys) {
    const aList = aiGroups.get(k) ?? [];
    const hList = humanGroups.get(k) ?? [];
    totalUnits += Math.max(aList.length, hList.length);
    if (aList.length !== hList.length) paperAgreed = false;
    const pairCount = Math.min(aList.length, hList.length);
    for (let i = 0; i < pairCount; i++) {
      if (comparePairedItemValues(fieldId, aList[i]!, hList[i]!)) {
        matchedUnits += 1;
      } else {
        paperAgreed = false;
      }
    }
  }
  return { totalUnits, matchedUnits, paperAgreed };
}
