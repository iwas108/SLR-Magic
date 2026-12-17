import type { PerspectiveCamera, Vector3 } from 'three';
import type { SceneZone } from '@/domain/visual/scene-builders';

export type LabelTier = 'primary' | 'detail';

export interface LabelAnchor {
  readonly id: string;
  readonly text: string;
  readonly subtext?: string;
  readonly zone: SceneZone;
  readonly tier: LabelTier;
  readonly pos: Vector3;
  readonly isBarrier?: boolean;
}

export interface ProjectedSceneLabel {
  readonly id: string;
  readonly text: string;
  readonly subtext?: string;
  readonly zone: SceneZone;
  readonly tier: LabelTier;
  readonly x: number;
  readonly y: number;
  readonly distance: number;
  readonly visible: boolean;
}

export interface ProjectedLabelsFrame {
  readonly labels: readonly ProjectedSceneLabel[];
  readonly width: number;
  readonly height: number;
}

export interface PlacedSceneLabel {
  readonly label: ProjectedSceneLabel;
  readonly x: number;
  readonly y: number;
  readonly opacity: number;
  readonly scale: number;
}

function clampAxis(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function projectSceneLabels(
  anchors: readonly LabelAnchor[],
  camera: PerspectiveCamera,
  width: number,
  height: number,
  showBarriers: boolean
): ProjectedSceneLabel[] {
  camera.updateMatrixWorld();
  const projected: ProjectedSceneLabel[] = [];
  for (const a of anchors) {
    if (a.isBarrier && !showBarriers) continue;
    const distance = camera.position.distanceTo(a.pos);
    const v = a.pos.clone().project(camera);
    projected.push({
      id: a.id,
      text: a.text,
      subtext: a.subtext,
      zone: a.zone,
      tier: a.tier,
      x: ((v.x + 1) / 2) * width,
      y: ((-v.y + 1) / 2) * height,
      distance,
      visible: v.z >= -1 && v.z <= 1 && v.x >= -1.0 && v.x <= 1.0 && v.y >= -1.0 && v.y <= 1.0,
    });
  }
  return projected;
}

export function layoutProjectedLabels(params: {
  readonly labels: readonly ProjectedSceneLabel[];
  readonly densityMode: 'auto' | 'all' | 'off';
  readonly width: number;
  readonly height: number;
}): PlacedSceneLabel[] {
  if (params.densityMode === 'off') return [];
  const maxW = Math.max(params.width, 320);
  const maxH = Math.max(params.height, 240);
  const showAll = params.densityMode === 'all';

  const minY = 56;
  const maxY = maxH - 42;
  const candidates: Array<{ label: ProjectedSceneLabel; x: number; y: number; opacity: number; scale: number }> = [];
  for (const lbl of params.labels) {
    if (!lbl.visible) continue;
    if (lbl.tier === 'primary') {
      candidates.push({
        label: lbl,
        x: clampAxis(lbl.x, 112, maxW - 112),
        y: clampAxis(lbl.y, minY, maxY),
        opacity: 1,
        scale: 1,
      });
      continue;
    }
    const opacity = showAll
      ? 0.92
      : lbl.distance >= 13.0
        ? 0
        : lbl.distance <= 9.2
          ? 0.95
          : (13.0 - lbl.distance) / (13.0 - 9.2);
    if (opacity <= 0.04) continue;
    const scale = showAll ? 0.86 : Math.min(0.96, Math.max(0.78, 1.18 - lbl.distance * 0.032));
    candidates.push({
      label: lbl,
      x: clampAxis(lbl.x, 102, maxW - 102),
      y: clampAxis(lbl.y, minY, maxY),
      opacity: Number(opacity.toFixed(2)),
      scale: Number(scale.toFixed(2)),
    });
  }

  candidates.sort((a, b) => {
    if (a.label.tier !== b.label.tier) return a.label.tier === 'primary' ? -1 : 1;
    return a.y - b.y;
  });

  const placed: PlacedSceneLabel[] = [];
  const minDx = 132;
  const minDy = 24;
  const hitsNavPad = (x: number, y: number): boolean => maxW >= 360 && x > maxW - 156 && y > maxH - 118;
  const isSlotFree = (x: number, y: number): boolean =>
    y >= minY && y <= maxY && !hitsNavPad(x, y) &&
    !placed.some((p) => Math.abs(p.x - x) < minDx && Math.abs(p.y - y) < minDy);

  for (const c of candidates) {
    const padX = c.label.tier === 'primary' ? 112 : 102;
    let found: { x: number; y: number } | null = isSlotFree(c.x, c.y) ? { x: c.x, y: c.y } : null;
    for (let step = 1; !found && step <= 16; step++) {
      const delta = Math.ceil(step / 2) * minDy;
      const tryY = step % 2 === 1 ? c.y + delta : c.y - delta;
      if (isSlotFree(c.x, tryY)) found = { x: c.x, y: tryY };
    }
    if (!found) {
      for (const dx of [-96, 96]) {
        const tryX = clampAxis(c.x + dx, padX, maxW - padX);
        for (const dy of [0, minDy, -minDy, minDy * 2, -minDy * 2]) {
          if (isSlotFree(tryX, c.y + dy)) { found = { x: tryX, y: c.y + dy }; break; }
        }
        if (found) break;
      }
    }
    if (found) {
      placed.push({ ...c, x: found.x, y: found.y });
    } else if (c.label.tier === 'primary') {
      placed.push({ ...c, y: clampAxis(c.y, minY, maxY) });
    }
  }
  return placed;
}
