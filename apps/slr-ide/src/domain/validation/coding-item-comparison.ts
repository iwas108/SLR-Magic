import type { Stage4ItemListItem, Stage4Payload } from '../coding/types';

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function getSingleChoiceCode(payload: Stage4Payload, fieldId: string): string {
  const f = payload.fields[fieldId];
  if (!f) return 'NR';
  if ('codes' in f && Array.isArray(f.codes) && f.codes.length > 0 && f.codes[0]) {
    return f.codes[0].trim();
  }
  return 'NR';
}

export function getMultiChoiceCodes(payload: Stage4Payload, fieldId: string): Set<string> {
  const f = payload.fields[fieldId];
  if (!f) return new Set();
  if ('codes' in f && Array.isArray(f.codes)) {
    return new Set(f.codes.map((c) => c.trim()));
  }
  return new Set();
}

export function getItemListItems(payload: Stage4Payload, fieldId: string): readonly Stage4ItemListItem[] {
  const f = payload.fields[fieldId];
  if (!f) return [];
  if ('items' in f && Array.isArray(f.items)) {
    return f.items;
  }
  return [];
}

export function normalizeUnit(unit: string): string {
  const trimmed = unit.trim().replace(/\s+/g, ' ');
  const lower = trimmed.toLowerCase();
  if (lower === 'us' || lower === 'µs' || lower === '\u03BCs' || lower === '\u00B5s') {
    return 'µs';
  }
  if (lower === 's' || lower === 'sec' || lower === 'secs' || lower === 'second' || lower === 'seconds') {
    return 's';
  }
  if (trimmed === 'ms' || lower === 'msec' || lower === 'msecs' || lower === 'millisecond' || lower === 'milliseconds') {
    return 'ms';
  }
  const compact = lower.replace(/\s+/g, '');
  if (
    compact === 'e6' ||
    compact === '1e6' ||
    compact === '10^6' ||
    compact === '10⁶' ||
    compact === '×10^6' ||
    compact === 'x10^6' ||
    compact === '×10⁶' ||
    compact === 'x10⁶'
  ) {
    return 'e6';
  }
  if (trimmed === 'kB' || trimmed === 'KB') {
    return 'KB';
  }
  return trimmed;
}

export function compareUnits(unitA: string, unitB: string): boolean {
  return normalizeUnit(unitA) === normalizeUnit(unitB);
}

export function compareNumericOrStringValues(valA: string, valB: string): boolean {
  const cleanA = valA.replace(/,/g, '').trim();
  const cleanB = valB.replace(/,/g, '').trim();
  const numA = Number(cleanA);
  const numB = Number(cleanB);
  if (!Number.isNaN(numA) && !Number.isNaN(numB) && cleanA.length > 0 && cleanB.length > 0) {
    const diff = Math.abs(numA - numB);
    const scale = Math.max(Math.abs(numA), Math.abs(numB));
    return scale === 0 ? diff === 0 : diff / scale <= 1e-6;
  }
  return valA.trim() === valB.trim();
}

export function parseDurationToSeconds(val: string, unit: string): number | null {
  const cleanVal = val.replace(/,/g, '').trim();
  const num = Number.parseFloat(cleanVal);
  if (Number.isNaN(num)) return null;
  const u = unit.trim().toLowerCase();
  if (u === 's' || u === 'sec' || u === 'seconds') return num;
  if (u === 'min' || u === 'mins' || u === 'minutes') return num * 60;
  if (u === 'h' || u === 'hr' || u === 'hrs' || u === 'hours') return num * 3600;
  if (u === 'days' || u === 'day' || u === 'd') return num * 86400;
  if (u === 'months' || u === 'month') return num * 2592000;
  return null;
}

export function compareMeasurementField(
  aiPayload: Stage4Payload,
  humanPayload: Stage4Payload,
  fieldId: string
): boolean {
  const fAi = aiPayload.fields[fieldId] as Record<string, unknown> | undefined;
  const fHuman = humanPayload.fields[fieldId] as Record<string, unknown> | undefined;

  if (!fAi && !fHuman) return true;
  if (!fAi || !fHuman) return false;

  const isNrAi = fAi.status === 'NR' || (Array.isArray(fAi.codes) && fAi.codes[0] === 'NR');
  const isNrHuman = fHuman.status === 'NR' || (Array.isArray(fHuman.codes) && fHuman.codes[0] === 'NR');

  if (isNrAi && isNrHuman) return true;
  if (isNrAi !== isNrHuman) return false;

  const valAi = String(fAi.value ?? '');
  const valHuman = String(fHuman.value ?? '');
  const unitAi = String(fAi.unit ?? '');
  const unitHuman = String(fHuman.unit ?? '');
  const singleAi = Boolean(fAi.single_run);
  const singleHuman = Boolean(fHuman.single_run);

  if (singleAi !== singleHuman) return false;

  const secAi = parseDurationToSeconds(valAi, unitAi);
  const secHuman = parseDurationToSeconds(valHuman, unitHuman);

  if (secAi !== null && secHuman !== null) {
    const diff = Math.abs(secAi - secHuman);
    const scale = Math.max(Math.abs(secAi), Math.abs(secHuman));
    return scale === 0 ? diff === 0 : diff / scale <= 1e-6;
  }

  return compareNumericOrStringValues(valAi, valHuman) && compareUnits(unitAi, unitHuman);
}

export function computeCategoricalKappa(
  pairs: ReadonlyArray<{ readonly a: string; readonly b: string }>
): number | null {
  const n = pairs.length;
  if (n === 0) return null;
  const categories = new Set<string>();
  const countA = new Map<string, number>();
  const countB = new Map<string, number>();
  let agreed = 0;

  for (const p of pairs) {
    categories.add(p.a);
    categories.add(p.b);
    countA.set(p.a, (countA.get(p.a) ?? 0) + 1); // invariant-ok: coding agreement frequency counter initialization
    countB.set(p.b, (countB.get(p.b) ?? 0) + 1); // invariant-ok: coding agreement frequency counter initialization
    if (p.a === p.b) agreed += 1;
  }

  if (categories.size <= 1) return null;

  const po = agreed / n;
  let pe = 0;
  for (const cat of categories) {
    pe += ((countA.get(cat) ?? 0) / n) * ((countB.get(cat) ?? 0) / n); // invariant-ok: coding agreement frequency counter lookup
  }

  const denom = 1 - pe;
  const k = (po - pe) / denom;
  return round4(Math.max(-1, Math.min(1, k)));
}

export function getItemKey(fieldId: string, item: Stage4ItemListItem): string {
  if (fieldId === 'hardware_units') {
    const model = String(item.model_verbatim ?? '').trim().toLowerCase();
    const tier = String(item.tier ?? '').trim().toUpperCase();
    return `${model}|${tier}`;
  }
  if (fieldId === 'runtime_measurements') {
    const dim = String(item.dimension ?? '').trim().toUpperCase();
    const measuredOn = String(item.measured_on ?? '').trim().toUpperCase();
    const phase = String(item.phase ?? '').trim().toUpperCase();
    const metricType = String(item.metric_type ?? '').trim().toUpperCase();
    return metricType ? `${dim}|${measuredOn}|${phase}|${metricType}` : `${dim}|${measuredOn}|${phase}`;
  }
  if (fieldId === 'resource_budget') {
    return String(item.resource ?? '').trim().toLowerCase();
  }
  if (fieldId === 'physical_footprint') {
    const kind = String(item.kind ?? '').trim().toUpperCase();
    const unit = normalizeUnit(String(item.unit ?? ''));
    return `${kind}|${unit}`;
  }
  if (fieldId === 'models') {
    const name = String(item.name_verbatim ?? '').trim().toLowerCase();
    const family = String(item.family ?? '').trim().toUpperCase();
    const func = String(item.function ?? '').trim().toUpperCase();
    return func ? `${name}|${family}|${func}` : `${name}|${family}`;
  }
  if (fieldId === 'protocols') {
    return String(item.name_verbatim ?? '').trim().toLowerCase();
  }
  return JSON.stringify(item);
}

export function normalizeTrialDurationKey(field: unknown): string {
  if (!field || typeof field !== 'object') return 'NR';
  const f = field as Record<string, unknown>;
  const isNr = f.status === 'NR' || (Array.isArray(f.codes) && f.codes[0] === 'NR');
  if (isNr) return 'NR';
  const val = String(f.value ?? '').trim();
  const unit = String(f.unit ?? '').trim();
  const single = Boolean(f.single_run);
  const secs = parseDurationToSeconds(val, unit);
  if (secs !== null) {
    return `SEC:${secs}|SINGLE:${single ? '1' : '0'}`;
  }
  return `RAW:${val.replace(/,/g, '')}_${normalizeUnit(unit)}|SINGLE:${single ? '1' : '0'}`;
}

export function comparePairedItemValues(
  fieldId: string,
  a: Stage4ItemListItem,
  b: Stage4ItemListItem
): boolean {
  if (fieldId === 'runtime_measurements') {
    const mtA = String(a.metric_type ?? '').trim().toUpperCase();
    const mtB = String(b.metric_type ?? '').trim().toUpperCase();
    const metricA = String(a.metric_verbatim ?? a.metric ?? '').trim().toLowerCase();
    const metricB = String(b.metric_verbatim ?? b.metric ?? '').trim().toLowerCase();
    const valA = String(a.value ?? '').trim();
    const valB = String(b.value ?? '').trim();
    const unitA = String(a.unit ?? '').trim();
    const unitB = String(b.unit ?? '').trim();
    const statA = String(a.statistic ?? '').trim().toUpperCase();
    const statB = String(b.statistic ?? '').trim().toUpperCase();
    const scopeA = String(a.scope ?? '').trim().toUpperCase();
    const scopeB = String(b.scope ?? '').trim().toUpperCase();
    const depA = a.deployed === undefined ? '' : String(Boolean(a.deployed));
    const depB = b.deployed === undefined ? '' : String(Boolean(b.deployed));
    const cfgA = String(a.configuration ?? '').trim().toLowerCase();
    const cfgB = String(b.configuration ?? '').trim().toLowerCase();
    const locA = String(a.location ?? '').trim().toLowerCase();
    const locB = String(b.location ?? '').trim().toLowerCase();
    return (
      mtA === mtB &&
      metricA === metricB &&
      compareNumericOrStringValues(valA, valB) &&
      compareUnits(unitA, unitB) &&
      statA === statB &&
      scopeA === scopeB &&
      depA === depB &&
      cfgA === cfgB &&
      locA === locB
    );
  }
  if (fieldId === 'hardware_units') {
    return String(a.role ?? '').trim().toUpperCase() === String(b.role ?? '').trim().toUpperCase();
  }
  if (fieldId === 'resource_budget') {
    const valA = String(a.limit_value ?? a.value ?? '').trim();
    const valB = String(b.limit_value ?? b.value ?? '').trim();
    const unitA = String(a.unit ?? '').trim();
    const unitB = String(b.unit ?? '').trim();
    return compareNumericOrStringValues(valA, valB) && compareUnits(unitA, unitB);
  }
  if (fieldId === 'physical_footprint') {
    const kindA = String(a.kind ?? '').trim().toUpperCase();
    const kindB = String(b.kind ?? '').trim().toUpperCase();
    const valA = String(a.value ?? '').trim();
    const valB = String(b.value ?? '').trim();
    const unitA = String(a.unit ?? '').trim();
    const unitB = String(b.unit ?? '').trim();
    return kindA === kindB && compareNumericOrStringValues(valA, valB) && compareUnits(unitA, unitB);
  }
  if (fieldId === 'models') {
    const roleA = String(a.role ?? '').trim().toUpperCase();
    const roleB = String(b.role ?? '').trim().toUpperCase();
    const hostA = String(a.host ?? '').trim().toUpperCase();
    const hostB = String(b.host ?? '').trim().toUpperCase();
    const natureA = String(a.asset_nature ?? a.nature ?? '').trim().toUpperCase();
    const natureB = String(b.asset_nature ?? b.nature ?? '').trim().toUpperCase();
    const funcA = String(a.function ?? '').trim().toUpperCase();
    const funcB = String(b.function ?? '').trim().toUpperCase();
    const updA = String(a.model_update ?? '').trim().toUpperCase();
    const updB = String(b.model_update ?? '').trim().toUpperCase();
    if (roleA !== roleB || hostA !== hostB || natureA !== natureB || funcA !== funcB || updA !== updB) return false;
    const accA = a.accuracy_reporting ? String(a.accuracy_reporting).trim().toUpperCase() : '';
    const accB = b.accuracy_reporting ? String(b.accuracy_reporting).trim().toUpperCase() : '';
    const accMetA = String(a.accuracy_metric_verbatim ?? '').trim().toLowerCase();
    const accMetB = String(b.accuracy_metric_verbatim ?? '').trim().toLowerCase();
    return accA === accB && accMetA === accMetB;
  }
  if (fieldId === 'protocols') {
    return String(a.layer ?? '').trim().toUpperCase() === String(b.layer ?? '').trim().toUpperCase();
  }
  return true;
}
