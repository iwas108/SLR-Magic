import type { SceneBadge } from './scene-builders';
import type { SceneModel } from './scene-model';
import type { EvidenceRef, SceneRingValue, SceneStatus } from './scene-vitals';

export interface DiffSetComparison {
  readonly shared: readonly string[];
  readonly leftOnly: readonly string[];
  readonly rightOnly: readonly string[];
}

export interface VitalDiffRow {
  readonly dimension: string;
  readonly leftStatus: SceneStatus;
  readonly rightStatus: SceneStatus;
  readonly change: 'upgraded' | 'downgraded' | 'same';
  readonly leftValues: readonly SceneRingValue[];
  readonly rightValues: readonly SceneRingValue[];
  readonly leftQuotes: readonly EvidenceRef[];
  readonly rightQuotes: readonly EvidenceRef[];
}

export interface ContextDiffRow {
  readonly key: string;
  readonly label: string;
  readonly leftValue: string;
  readonly rightValue: string;
  readonly differs: boolean;
  readonly leftQuotes: readonly EvidenceRef[];
  readonly rightQuotes: readonly EvidenceRef[];
}

export interface CompletenessDiffRow {
  readonly part: string;
  readonly label: string;
  readonly leftStatus: SceneStatus;
  readonly rightStatus: SceneStatus;
  readonly differs: boolean;
}

export interface StudyAnatomyDiff {
  readonly left: SceneModel;
  readonly right: SceneModel;
  readonly qaDelta: {
    readonly leftTotal: number | null;
    readonly rightTotal: number | null;
    readonly delta: number | null;
    readonly leftBand: string | null;
    readonly rightBand: string | null;
    readonly bandChanged: boolean;
  };
  readonly vitalDeltas: readonly VitalDiffRow[];
  readonly hardwareTiers: DiffSetComparison;
  readonly modelFunctions: DiffSetComparison;
  readonly modelFamilies: DiffSetComparison;
  readonly contextRows: readonly ContextDiffRow[];
  readonly completenessDeltas: readonly CompletenessDiffRow[];
  readonly summary: {
    readonly upgradedVitals: number;
    readonly downgradedVitals: number;
    readonly differingContextFields: number;
    readonly sharedHardwareTiers: number;
  };
}

function statusRank(status: SceneStatus): number {
  if (status === 'R') return 2;
  if (status === 'M') return 1;
  return 0;
}

function diffStringSets(leftItems: Iterable<string>, rightItems: Iterable<string>): DiffSetComparison {
  const leftSet = new Set(leftItems);
  const rightSet = new Set(rightItems);
  const shared: string[] = [];
  const leftOnly: string[] = [];
  const rightOnly: string[] = [];
  for (const item of leftSet) {
    if (rightSet.has(item)) shared.push(item);
    else leftOnly.push(item);
  }
  for (const item of rightSet) {
    if (!leftSet.has(item)) rightOnly.push(item);
  }
  return {
    shared: shared.sort(),
    leftOnly: leftOnly.sort(),
    rightOnly: rightOnly.sort(),
  };
}

function extractHardwareTiers(scene: SceneModel): string[] {
  return scene.nodes
    .filter((n) => n.kind === 'device')
    .map((n) => n.tier ?? 'NR');
}

function extractModelProps(scene: SceneModel, prop: 'shape' | 'sublabel'): string[] {
  return scene.nodes
    .filter((n) => n.kind === 'model' && Boolean(n[prop]))
    .map((n) => n[prop]!);
}

function findBadge(scene: SceneModel, field: string): SceneBadge | undefined {
  return scene.badges.find((b) => b.field === field);
}

function collectRingQuotes(values: readonly SceneRingValue[]): EvidenceRef[] {
  return values.map((v) => v.evidence);
}

function buildContextRows(left: SceneModel, right: SceneModel): ContextDiffRow[] {
  const badgeRow = (field: string, label: string): ContextDiffRow => {
    const lb = findBadge(left, field);
    const rb = findBadge(right, field);
    const lv = lb ? lb.value : 'NR';
    const rv = rb ? rb.value : 'NR';
    return {
      key: field,
      label,
      leftValue: lv,
      rightValue: rv,
      differs: lv !== rv,
      leftQuotes: lb ? lb.evidence : [],
      rightQuotes: rb ? rb.evidence : [],
    };
  };

  const formatList = (items: readonly string[] | undefined): string =>
    items && items.length > 0 ? [...items].sort().join(', ') : 'NR';

  const makeCtxRow = (key: string, label: string, lv: string, rv: string): ContextDiffRow => ({
    key,
    label,
    leftValue: lv,
    rightValue: rv,
    differs: lv !== rv,
    leftQuotes: [],
    rightQuotes: [],
  });

  const lc = left.twinContext;
  const rc = right.twinContext;
  return [
    badgeRow('topology', 'Topology'),
    badgeRow('actuation_mode', 'Actuation mode'),
    makeCtxRow('control_paradigm', 'Control paradigm', lc?.controlParadigm ?? 'NR', rc?.controlParadigm ?? 'NR'),
    badgeRow('data_model', 'Data model'),
    makeCtxRow('test_setting', 'Test setting', lc?.testSetting ?? 'NR', rc?.testSetting ?? 'NR'),
    badgeRow('power_source', 'Power source'),
    badgeRow('twin_framing', 'Twin framing'),
    makeCtxRow('optimisation', 'Optimisation', formatList(lc?.optimisation), formatList(rc?.optimisation)),
    makeCtxRow(
      'barriers',
      'Barriers',
      formatList(lc?.barriers.map((b) => b.code)),
      formatList(rc?.barriers.map((b) => b.code))
    ),
    makeCtxRow('core_triad_r', 'Core triad R', lc?.coreTriadR ? 'Yes' : 'No', rc?.coreTriadR ? 'Yes' : 'No'),
  ];
}

export function computeStudyAnatomyDiff(left: SceneModel, right: SceneModel): StudyAnatomyDiff {
  const leftTotal = left.qaTotal;
  const rightTotal = right.qaTotal;
  const delta = leftTotal !== null && rightTotal !== null ? Number((rightTotal - leftTotal).toFixed(2)) : null;

  const rightRingsByDim = new Map(right.rings.map((r) => [r.dimension, r]));
  const seenDims = new Set<string>();
  const dims: string[] = [];
  for (const r of left.rings) {
    seenDims.add(r.dimension);
    dims.push(r.dimension);
  }
  for (const r of right.rings) {
    if (!seenDims.has(r.dimension)) dims.push(r.dimension);
  }

  const leftRingsByDim = new Map(left.rings.map((r) => [r.dimension, r]));
  const vitalDeltas: VitalDiffRow[] = dims.map((dim) => {
    const lr = leftRingsByDim.get(dim);
    const rr = rightRingsByDim.get(dim);
    const ls: SceneStatus = lr?.status ?? 'N';
    const rs: SceneStatus = rr?.status ?? 'N';
    const diff = statusRank(rs) - statusRank(ls);
    return {
      dimension: dim,
      leftStatus: ls,
      rightStatus: rs,
      change: diff > 0 ? 'upgraded' : diff < 0 ? 'downgraded' : 'same',
      leftValues: lr?.values ?? [],
      rightValues: rr?.values ?? [],
      leftQuotes: collectRingQuotes(lr?.values ?? []),
      rightQuotes: collectRingQuotes(rr?.values ?? []),
    };
  });

  const hardwareTiers = diffStringSets(extractHardwareTiers(left), extractHardwareTiers(right));
  const modelFunctions = diffStringSets(extractModelProps(left, 'shape'), extractModelProps(right, 'shape'));
  const modelFamilies = diffStringSets(extractModelProps(left, 'sublabel'), extractModelProps(right, 'sublabel'));
  const contextRows = buildContextRows(left, right);

  const rightCompByPart = new Map(right.completeness.map((c) => [c.part, c]));
  const completenessDeltas: CompletenessDiffRow[] = left.completeness.map((lc) => {
    const rc = rightCompByPart.get(lc.part);
    const rs: SceneStatus = rc?.status ?? 'N';
    return {
      part: lc.part,
      label: lc.label,
      leftStatus: lc.status,
      rightStatus: rs,
      differs: lc.status !== rs,
    };
  });

  return {
    left,
    right,
    qaDelta: {
      leftTotal,
      rightTotal,
      delta,
      leftBand: left.qaBand,
      rightBand: right.qaBand,
      bandChanged: left.qaBand !== right.qaBand,
    },
    vitalDeltas,
    hardwareTiers,
    modelFunctions,
    modelFamilies,
    contextRows,
    completenessDeltas,
    summary: {
      upgradedVitals: vitalDeltas.filter((v) => v.change === 'upgraded').length,
      downgradedVitals: vitalDeltas.filter((v) => v.change === 'downgraded').length,
      differingContextFields: contextRows.filter((c) => c.differs).length,
      sharedHardwareTiers: hardwareTiers.shared.length,
    },
  };
}
