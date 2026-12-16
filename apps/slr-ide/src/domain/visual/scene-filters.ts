import type { SceneModel } from './scene-model';
import type { SceneStatus } from './scene-vitals';

export type AnatomyQaBandFilter = 'ALL' | 'HIGH' | 'MODERATE' | 'LOW';

export interface AnatomyPartFilter {
  readonly part: string;
  readonly status: SceneStatus;
}

export interface AnatomyDimensionFilter {
  readonly dimension: string;
  readonly status: SceneStatus;
}

export interface AnatomyTierFunctionFilter {
  readonly tier: string;
  readonly func: string;
}

export interface AnatomyFilterState {
  readonly query: string;
  readonly domain: string;
  readonly qaBand: AnatomyQaBandFilter;
  readonly coreTriadOnly: boolean;
  readonly partFilter: AnatomyPartFilter | null;
  readonly dimensionFilter: AnatomyDimensionFilter | null;
  readonly tierFunctionFilter: AnatomyTierFunctionFilter | null;
}

export const DEFAULT_ANATOMY_FILTERS: AnatomyFilterState = {
  query: '',
  domain: 'ALL',
  qaBand: 'ALL',
  coreTriadOnly: false,
  partFilter: null,
  dimensionFilter: null,
  tierFunctionFilter: null,
};

export interface AnatomyFilterChip {
  readonly key: keyof Pick<
    AnatomyFilterState,
    'domain' | 'qaBand' | 'coreTriadOnly' | 'partFilter' | 'dimensionFilter' | 'tierFunctionFilter'
  >;
  readonly label: string;
}

function resolveSceneQaBand(scene: SceneModel): string | null {
  if (scene.qaBand) return scene.qaBand.trim().toUpperCase();
  const badge = scene.badges.find((b) => b.field === 'qa_band' && b.status === 'R');
  return badge ? badge.value.trim().toUpperCase() : null;
}

function matchesTierFunction(scene: SceneModel, filter: AnatomyTierFunctionFilter): boolean {
  const tierById = new Map<string, string>();
  for (const node of scene.nodes) {
    if (node.kind === 'device') {
      tierById.set(node.id, node.tier ?? 'NR');
    }
  }
  return scene.nodes.some(
    (node) =>
      node.kind === 'model' &&
      node.role === 'DEPLOYED' &&
      (tierById.get(node.parentId!) ?? 'NR') === filter.tier &&
      node.shape === filter.func
  );
}

export function filterAnatomyScenes(
  scenes: readonly SceneModel[],
  filters: AnatomyFilterState
): SceneModel[] {
  const q = filters.query.trim().toLowerCase();
  return scenes.filter((scene) => {
    if (filters.domain !== 'ALL') {
      const asset = scene.nodes.find((n) => n.kind === 'asset');
      if (!asset?.domainLabels?.includes(filters.domain)) return false;
    }
    if (filters.qaBand !== 'ALL' && resolveSceneQaBand(scene) !== filters.qaBand) {
      return false;
    }
    if (filters.coreTriadOnly && !scene.twinContext?.coreTriadR) {
      return false;
    }
    if (filters.partFilter) {
      const pf = filters.partFilter;
      if (!scene.completeness.some((c) => c.part === pf.part && c.status === pf.status)) return false;
    }
    if (filters.dimensionFilter) {
      const df = filters.dimensionFilter;
      if (!scene.rings.some((r) => r.dimension === df.dimension && r.status === df.status)) return false;
    }
    if (filters.tierFunctionFilter && !matchesTierFunction(scene, filters.tierFunctionFilter)) {
      return false;
    }
    if (!q) return true;
    return (
      scene.title.toLowerCase().includes(q) ||
      scene.citationKey.toLowerCase().includes(q) ||
      scene.shortId.toLowerCase().includes(q)
    );
  });
}

export function hasActiveAnatomyFilters(filters: AnatomyFilterState): boolean {
  return (
    filters.query.trim().length > 0 ||
    filters.domain !== 'ALL' ||
    filters.qaBand !== 'ALL' ||
    filters.coreTriadOnly ||
    filters.partFilter !== null ||
    filters.dimensionFilter !== null ||
    filters.tierFunctionFilter !== null
  );
}

export function getActiveAnatomyFilterChips(filters: AnatomyFilterState): AnatomyFilterChip[] {
  const chips: AnatomyFilterChip[] = [];
  if (filters.domain !== 'ALL') chips.push({ key: 'domain', label: `Domain: ${filters.domain}` });
  if (filters.qaBand !== 'ALL') chips.push({ key: 'qaBand', label: `QA: ${filters.qaBand}` });
  if (filters.coreTriadOnly) chips.push({ key: 'coreTriadOnly', label: 'Core triad R' });
  if (filters.partFilter) {
    chips.push({ key: 'partFilter', label: `${filters.partFilter.part}: ${filters.partFilter.status}` });
  }
  if (filters.dimensionFilter) {
    chips.push({
      key: 'dimensionFilter',
      label: `${filters.dimensionFilter.dimension}: ${filters.dimensionFilter.status}`,
    });
  }
  if (filters.tierFunctionFilter) {
    chips.push({
      key: 'tierFunctionFilter',
      label: `${filters.tierFunctionFilter.tier} × ${filters.tierFunctionFilter.func}`,
    });
  }
  return chips;
}
