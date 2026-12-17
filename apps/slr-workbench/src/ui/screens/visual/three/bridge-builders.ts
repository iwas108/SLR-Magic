import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Group,
  Line,
  Mesh,
  OctahedronGeometry,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import type { SceneLink, SceneNode } from '@/domain/visual/scene-builders';
import type { SceneBarrierPin } from '@/domain/visual/scene-context-builders';
import { getZoneAnchor } from './scene-layout';
import type { MaterialPool } from './scene-materials';
import type { PickTarget } from './scene-navigation';
import type { TagPickFn, TrackGeoFn } from './physical-asset-builders';

export interface AnimatedPulse {
  readonly curve: CatmullRomCurve3;
  readonly bead: Mesh;
  readonly periodMs: number;
}

export type GenericTagPickFn = (mesh: Mesh, target: PickTarget) => void;

export function buildOperatorConsoleMesh(
  node: SceneNode,
  pool: MaterialPool,
  trackGeo: TrackGeoFn,
  tagPick: TagPickFn
): Group {
  const g = new Group();
  const desk = new Mesh(trackGeo(new BoxGeometry(0.68, 0.28, 0.42)), pool.heatsinkMetal);
  desk.position.y = 0.14;
  const screen = new Mesh(trackGeo(new BoxGeometry(0.42, 0.24, 0.04)), pool.hostHighlighted);
  screen.position.set(0, 0.4, -0.1);
  const torso = new Mesh(trackGeo(new CylinderGeometry(0.11, 0.14, 0.36, 12)), pool.nodeMaterials.solid);
  torso.position.set(0, 0.38, 0.14);
  const head = new Mesh(trackGeo(new SphereGeometry(0.11, 14, 10)), pool.nodeMaterials.solid);
  head.position.set(0, 0.65, 0.14);
  g.add(desk, screen, torso, head);
  g.traverse((obj) => {
    if (obj instanceof Mesh) tagPick(obj, { kind: 'node', id: node.id });
  });
  return g;
}

export function buildDataModelIngressBlock(
  pool: MaterialPool,
  trackGeo: TrackGeoFn,
  dataModelCode: string,
  tagPick?: GenericTagPickFn
): Group {
  const g = new Group();
  const isNr = !dataModelCode || dataModelCode === 'NR';
  const mat = isNr ? pool.nodeMaterials.ghost : pool.hostHighlighted;
  const block = new Mesh(trackGeo(new BoxGeometry(0.34, 0.34, 0.34)), mat);
  block.position.set(0.95, 0.45, -0.7);
  if (tagPick) tagPick(block, { kind: 'badge', id: 'badge-data_model' });
  g.add(block);
  return g;
}

export function buildControlParadigmBlock(
  pool: MaterialPool,
  trackGeo: TrackGeoFn,
  paradigmCode: string,
  tagPick?: GenericTagPickFn
): Group {
  const g = new Group();
  if (!paradigmCode || paradigmCode === 'NA') return g;
  const mat = paradigmCode === 'NR' ? pool.nodeMaterials.ghost : pool.linkActuation;
  const block = new Mesh(trackGeo(new OctahedronGeometry(0.22, 0)), mat);
  block.position.set(-0.75, 0.48, 0.95);
  if (tagPick) tagPick(block, { kind: 'badge', id: 'badge-control_paradigm' });
  g.add(block);
  return g;
}

export function buildBridgeLinks(params: {
  readonly links: readonly SceneLink[];
  readonly positions: ReadonlyMap<string, Vector3>;
  readonly pulsePeriodMs: number;
  readonly pool: MaterialPool;
  readonly trackGeo: TrackGeoFn;
  readonly tagPickLink: (obj: Mesh, linkId: string) => void;
}): {
  readonly group: Group;
  readonly pulses: AnimatedPulse[];
  readonly linkMidpoints: ReadonlyMap<string, Vector3>;
} {
  const { links, positions, pulsePeriodMs, pool, trackGeo, tagPickLink } = params;
  const group = new Group();
  const pulses: AnimatedPulse[] = [];
  const linkMidpoints = new Map<string, Vector3>();

  for (const link of links) {
    const pFrom = positions.get(link.from);
    const pTo = positions.get(link.to);
    if (!pFrom || !pTo) continue;

    const isAct = link.kind === 'actuation' || link.kind === 'advisory';
    const isTrain = link.kind === 'training';
    const arcY = isTrain ? 2.15 : isAct ? 0.52 : 1.35;
    const arcZ = link.zone === 'bridge' ? (isAct ? 1.05 : -0.72) : (pFrom.z + pTo.z) / 2;
    const mid = new Vector3((pFrom.x + pTo.x) / 2, Math.max(pFrom.y, pTo.y) + arcY, arcZ);
    const curve = new CatmullRomCurve3([pFrom.clone().add(new Vector3(0, 0.3, 0)), mid, pTo.clone().add(new Vector3(0, 0.3, 0))]);
    linkMidpoints.set(link.id, curve.getPointAt(0.5));

    if (link.dashed || link.status === 'N') {
      const pts = curve.getPoints(28);
      const lineGeo = trackGeo(new BufferGeometry().setFromPoints(pts));
      const line = new Line(lineGeo, link.status === 'N' ? pool.linkGhost : pool.linkDashed);
      line.computeLineDistances();
      group.add(line);

      const hitTube = new Mesh(trackGeo(new TubeGeometry(curve, 20, 0.12, 6, false)), pool.pickInvisible);
      tagPickLink(hitTube, link.id);
      group.add(hitTube);
    } else {
      const tubeGeo = trackGeo(new TubeGeometry(curve, 24, link.kind === 'actuation' ? 0.055 : 0.04, 8, false));
      const tube = new Mesh(tubeGeo, link.kind === 'actuation' ? pool.linkActuation : pool.linkData);
      tagPickLink(tube, link.id);
      group.add(tube);

      if (link.animated) {
        const bead = new Mesh(trackGeo(new SphereGeometry(0.11, 12, 10)), pool.pulseBead);
        bead.position.copy(curve.getPointAt(0));
        group.add(bead);
        pulses.push({ curve, bead, periodMs: pulsePeriodMs });
      }
    }
  }
  return { group, pulses, linkMidpoints };
}

export function buildBarriersGroup(
  barriers: readonly SceneBarrierPin[],
  pool: MaterialPool,
  trackGeo: TrackGeoFn,
  tagPick?: GenericTagPickFn
): { readonly group: Group; readonly anchors: ReadonlyMap<string, Vector3> } {
  const g = new Group();
  const anchors = new Map<string, Vector3>();
  const byZone = new Map<string, number>();
  for (const b of barriers) {
    const idx = byZone.get(b.zone) ?? 0;
    byZone.set(b.zone, idx + 1);
    const base = getZoneAnchor(b.zone);
    const px = base.x + idx * 0.42;
    const stem = new Mesh(trackGeo(new CylinderGeometry(0.025, 0.025, 0.55, 8)), pool.barrierPin);
    stem.position.set(px, 0.42, base.z);
    const head = new Mesh(trackGeo(new OctahedronGeometry(0.13, 0)), pool.barrierPin);
    head.position.set(px, 0.74, base.z);
    if (tagPick) {
      tagPick(stem, { kind: 'barrier', id: b.id });
      tagPick(head, { kind: 'barrier', id: b.id });
    }
    anchors.set(b.id, new Vector3(px, 0.96, base.z));
    g.add(stem, head);
  }
  return { group: g, anchors };
}
