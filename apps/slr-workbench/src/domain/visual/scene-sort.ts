import type { SceneModel } from './scene-model';

export type AnatomySortBy = 'default' | 'qa_desc' | 'qa_asc' | 'year_desc' | 'vitals_desc';

function qaBandRank(band: string | null | undefined): number {
  if (!band) return -1;
  const upper = band.trim().toUpperCase();
  if (upper === 'HIGH') return 3;
  if (upper === 'MODERATE') return 2;
  if (upper === 'LOW') return 1;
  return -1;
}

function resolveQaBand(scene: SceneModel): string | null {
  if (scene.qaBand) return scene.qaBand;
  const badge = scene.badges.find((b) => b.field === 'qa_band' && b.status === 'R');
  return badge ? badge.value : null;
}

function compareByQaScore(a: SceneModel, b: SceneModel, descending: boolean): number {
  const aScore = a.qaTotal ?? null;
  const bScore = b.qaTotal ?? null;
  if (aScore !== null && bScore !== null) {
    if (aScore !== bScore) return descending ? bScore - aScore : aScore - bScore;
  } else if (aScore !== null) {
    return -1;
  } else if (bScore !== null) {
    return 1;
  }

  const aBand = qaBandRank(resolveQaBand(a));
  const bBand = qaBandRank(resolveQaBand(b));
  if (aBand !== bBand) {
    if (aBand < 0) return 1;
    if (bBand < 0) return -1;
    return descending ? bBand - aBand : aBand - bBand;
  }
  return a.citationKey.localeCompare(b.citationKey);
}

function countReportedVitals(scene: SceneModel): number {
  return scene.rings.filter((r) => r.status === 'R').length;
}

export function sortAnatomyScenes(
  scenes: readonly SceneModel[],
  sortBy: AnatomySortBy
): SceneModel[] {
  const copy = [...scenes];
  if (sortBy === 'default') return copy;
  if (sortBy === 'qa_desc') {
    return copy.sort((a, b) => compareByQaScore(a, b, true));
  }
  if (sortBy === 'qa_asc') {
    return copy.sort((a, b) => compareByQaScore(a, b, false));
  }
  if (sortBy === 'year_desc') {
    return copy.sort((a, b) => {
      if (a.year !== null && b.year !== null && a.year !== b.year) return b.year - a.year;
      if (a.year !== null && b.year === null) return -1;
      if (a.year === null && b.year !== null) return 1;
      return a.citationKey.localeCompare(b.citationKey);
    });
  }
  return copy.sort((a, b) => {
    const diff = countReportedVitals(b) - countReportedVitals(a);
    if (diff !== 0) return diff;
    return compareByQaScore(a, b, true);
  });
}
