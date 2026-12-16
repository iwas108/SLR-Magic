import type { SceneModel } from './scene-model';
import type { SceneStatus } from './scene-vitals';

export interface CohortPartPrevalence {
  readonly part: string;
  readonly label: string;
  readonly reportedCount: number;
  readonly mentionedCount: number;
  readonly notReportedCount: number;
  readonly totalStudies: number;
  readonly prevalenceLabel: string;
}

export interface CohortDimensionCounts {
  readonly dimension: string;
  readonly R: number;
  readonly M: number;
  readonly N: number;
}

export interface CohortCrossTabEntry {
  readonly rowKey: string;
  readonly colKey: string;
  readonly count: number;
}

export interface CohortSummary {
  readonly totalStudies: number;
  readonly parts: readonly CohortPartPrevalence[];
  readonly rmnCounts: readonly CohortDimensionCounts[];
  readonly tierByFunction: readonly CohortCrossTabEntry[];
  readonly tierByFamily: readonly CohortCrossTabEntry[];
}

function incrementMap(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1); // invariant-ok: counter accumulator
}

function mapToCrossTab(map: ReadonlyMap<string, number>): CohortCrossTabEntry[] {
  return Array.from(map.entries())
    .map(([compound, count]) => {
      const sep = compound.indexOf('::');
      return {
        rowKey: compound.slice(0, sep),
        colKey: compound.slice(sep + 2),
        count,
      };
    })
    .sort((a, b) => a.rowKey.localeCompare(b.rowKey) || a.colKey.localeCompare(b.colKey));
}

export function computeCohortSummary(scenes: readonly SceneModel[]): CohortSummary {
  const totalStudies = scenes.length;
  const partOrder: string[] = [];
  const partLabels = new Map<string, string>();
  const partCounts = new Map<string, { r: number; m: number; n: number }>();
  const dimOrder: string[] = [];
  const dimCounts = new Map<string, { R: number; M: number; N: number }>();
  const tierFuncMap = new Map<string, number>();
  const tierFamMap = new Map<string, number>();

  for (const scene of scenes) {
    for (const c of scene.completeness) {
      if (!partCounts.has(c.part)) {
        partOrder.push(c.part);
        partLabels.set(c.part, c.label);
        partCounts.set(c.part, { r: 0, m: 0, n: 0 });
      }
      const bucket = partCounts.get(c.part)!;
      if (c.status === 'R') bucket.r += 1;
      else if (c.status === 'M') bucket.m += 1;
      else if (c.status === 'N') bucket.n += 1;
    }

    for (const ring of scene.rings) {
      if (!dimCounts.has(ring.dimension)) {
        dimOrder.push(ring.dimension);
        dimCounts.set(ring.dimension, { R: 0, M: 0, N: 0 });
      }
      const db = dimCounts.get(ring.dimension)!;
      if (ring.status === 'R') db.R += 1;
      else if (ring.status === 'M') db.M += 1;
      else db.N += 1;
    }

    const deviceTierById = new Map<string, string>();
    for (const n of scene.nodes) {
      if (n.kind === 'device') {
        deviceTierById.set(n.id, n.tier ?? 'NR');
      }
    }
    for (const m of scene.nodes) {
      if (m.kind === 'model' && m.role === 'DEPLOYED') {
        const tier = deviceTierById.get(m.parentId!) ?? 'NR';
        incrementMap(tierFuncMap, `${tier}::${m.shape}`);
        if (m.sublabel) incrementMap(tierFamMap, `${tier}::${m.sublabel}`);
      }
    }
  }

  const parts: CohortPartPrevalence[] = partOrder.map((part) => {
    const b = partCounts.get(part)!;
    return {
      part,
      label: partLabels.get(part)!,
      reportedCount: b.r,
      mentionedCount: b.m,
      notReportedCount: b.n,
      totalStudies,
      prevalenceLabel: `${b.r} of ${totalStudies} studies reported (R)`,
    };
  });

  const rmnCounts: CohortDimensionCounts[] = dimOrder.map((dimension) => {
    const d = dimCounts.get(dimension)!;
    return { dimension, R: d.R, M: d.M, N: d.N };
  });

  return {
    totalStudies,
    parts,
    rmnCounts,
    tierByFunction: mapToCrossTab(tierFuncMap),
    tierByFamily: mapToCrossTab(tierFamMap),
  };
}

export function formatCohortPartStatus(status: SceneStatus): string {
  if (status === 'R') return 'reported';
  if (status === 'M') return 'mentioned (not R)';
  return 'not reported';
}
