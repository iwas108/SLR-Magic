import {
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  EdgesGeometry,
  Group,
  IcosahedronGeometry,
  LineLoop,
  LineSegments,
  Mesh,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { SceneNode } from '@/domain/visual/scene-builders';
import type { SceneRing } from '@/domain/visual/scene-vitals';
import type { MaterialPool } from './scene-materials';
import type { PickTarget } from './scene-navigation';
import type { TagPickFn, TrackGeoFn } from './physical-asset-builders';

type GenericTagPickFn = (mesh: Mesh, target: PickTarget) => void;

export function buildDigitalPlinths(
  pool: MaterialPool,
  trackGeo: TrackGeoFn,
  hasOuterDeck: boolean
): Group {
  const g = new Group();
  const edgeGeo = trackGeo(new BoxGeometry(4.2, 0.16, 5.2));
  const edgePlinth = new Mesh(edgeGeo, pool.plinthDigitalEdge);
  edgePlinth.position.set(3.1, 0.08, 0);
  const edgeLines = new LineSegments(trackGeo(new EdgesGeometry(edgeGeo)), pool.plinthEdgeLine);
  edgeLines.position.copy(edgePlinth.position);
  g.add(edgePlinth, edgeLines);

  if (hasOuterDeck) {
    const outerGeo = trackGeo(new BoxGeometry(2.4, 0.14, 5.2));
    const outerPlinth = new Mesh(outerGeo, pool.plinthDigitalOuter);
    outerPlinth.position.set(6.8, 0.07, 0);
    const outerLines = new LineSegments(trackGeo(new EdgesGeometry(outerGeo)), pool.plinthEdgeLine);
    outerLines.position.copy(outerPlinth.position);
    g.add(outerPlinth, outerLines);
  }
  return g;
}

export function buildHardwareDeviceMesh(
  node: SceneNode,
  pool: MaterialPool,
  trackGeo: TrackGeoFn,
  tagPick: TagPickFn
): Group {
  const g = new Group();
  const mainMat = node.style === 'ghost'
    ? pool.nodeMaterials.ghost
    : node.highlighted
      ? pool.hostHighlighted
      : node.dimmed
        ? pool.dimmed
        : pool.nodeMaterials[node.style];
  const tier = node.tier ?? node.shape;

  if (tier === 'MCU' || tier === 'SBC' || tier === 'FPGA_SOC') {
    const pcb = new Mesh(trackGeo(new BoxGeometry(0.84, 0.08, 0.62)), node.style === 'ghost' ? mainMat : pool.pcbBoard);
    pcb.position.y = 0.04;
    const chip = new Mesh(trackGeo(new BoxGeometry(0.32, 0.12, 0.32)), mainMat);
    chip.position.set(0, 0.14, 0);
    const header = new Mesh(trackGeo(new BoxGeometry(0.68, 0.08, 0.08)), pool.heatsinkMetal);
    header.position.set(0, 0.12, -0.22);
    g.add(pcb, chip, header);
  } else if (tier === 'ACCEL') {
    const base = new Mesh(trackGeo(new BoxGeometry(0.86, 0.12, 0.64)), mainMat);
    base.position.y = 0.06;
    g.add(base);
    for (let i = -2; i <= 2; i++) {
      const fin = new Mesh(trackGeo(new BoxGeometry(0.7, 0.22, 0.05)), pool.heatsinkMetal);
      fin.position.set(0, 0.23, i * 0.11);
      g.add(fin);
    }
  } else if (tier === 'IPC_PLC' || tier === 'EMBEDDED_OBC') {
    const boxGeo = trackGeo(new BoxGeometry(0.76, 0.56, 0.64));
    const housing = new Mesh(boxGeo, mainMat);
    housing.position.y = 0.28;
    const edges = new LineSegments(trackGeo(new EdgesGeometry(boxGeo)), pool.plinthEdgeLine);
    edges.position.copy(housing.position);
    const rail = new Mesh(trackGeo(new BoxGeometry(0.84, 0.1, 0.16)), pool.heatsinkMetal);
    rail.position.set(0, 0.08, 0);
    g.add(housing, edges, rail);
  } else if (tier === 'MOBILE') {
    const slate = new Mesh(trackGeo(new BoxGeometry(0.46, 0.08, 0.84)), mainMat);
    slate.position.y = 0.12;
    const screen = new Mesh(trackGeo(new BoxGeometry(0.38, 0.02, 0.72)), pool.assetGlass);
    screen.position.y = 0.17;
    g.add(slate, screen);
  } else if (tier === 'EDGE_SERVER' || tier === 'RT_SIM') {
    const towerGeo = trackGeo(new BoxGeometry(0.68, 1.02, 0.68));
    const tower = new Mesh(towerGeo, mainMat);
    tower.position.y = 0.51;
    const edges = new LineSegments(trackGeo(new EdgesGeometry(towerGeo)), pool.plinthEdgeLine);
    edges.position.copy(tower.position);
    g.add(tower, edges);
  } else if (tier === 'CLOUD' || node.kind === 'cloud' || node.kind === 'fog') {
    for (const dx of [-0.22, 0.22]) {
      const rack = new Mesh(trackGeo(new BoxGeometry(0.32, 0.88, 0.42)), mainMat);
      rack.position.set(dx, 0.44, 0);
      g.add(rack);
    }
  } else {
    const fallbackGeo = trackGeo(new BoxGeometry(0.66, 0.36, 0.66));
    const fallback = new Mesh(fallbackGeo, mainMat);
    fallback.position.y = 0.18;
    const edges = new LineSegments(trackGeo(new EdgesGeometry(fallbackGeo)), pool.plinthEdgeLine);
    edges.position.copy(fallback.position);
    g.add(fallback, edges);
  }

  g.traverse((obj) => {
    if (obj instanceof Mesh) tagPick(obj, { kind: 'node', id: node.id });
  });
  return g;
}

export function buildModelMesh(
  node: SceneNode,
  pool: MaterialPool,
  trackGeo: TrackGeoFn,
  tagPick: TagPickFn
): Group {
  const g = new Group();
  const mat = node.style === 'ghost' ? pool.nodeMaterials.ghost : node.dimmed ? pool.dimmed : pool.nodeMaterials.solid;
  let geo: BufferGeometry;
  if (node.shape === 'FORECAST') geo = trackGeo(new ConeGeometry(0.22, 0.44, 14));
  else if (node.shape === 'STATE_ESTIMATION') geo = trackGeo(new OctahedronGeometry(0.24, 0));
  else if (node.shape === 'DIAGNOSIS') geo = trackGeo(new CylinderGeometry(0.18, 0.22, 0.36, 6));
  else if (node.shape === 'PROGNOSIS') geo = trackGeo(new BoxGeometry(0.3, 0.34, 0.3));
  else if (node.shape === 'CONTROL') geo = trackGeo(new TorusGeometry(0.2, 0.06, 10, 22));
  else if (node.shape === 'PERCEPTION') geo = trackGeo(new SphereGeometry(0.2, 16, 12));
  else geo = trackGeo(new IcosahedronGeometry(0.22, 0));

  const mesh = new Mesh(geo, mat);
  g.add(mesh);
  tagPick(mesh, { kind: 'node', id: node.id });

  if (node.sublabel?.startsWith('NN_')) {
    const layer2 = new Mesh(trackGeo(new BoxGeometry(0.32, 0.05, 0.32)), pool.heatsinkMetal);
    layer2.position.y = -0.22;
    g.add(layer2);
    tagPick(layer2, { kind: 'node', id: node.id });
  }
  if (node.hasUpdateLoop) {
    const loop = new Mesh(trackGeo(new TorusGeometry(0.32, 0.025, 8, 24)), pool.modelLoopMarker);
    loop.rotation.x = Math.PI / 2;
    g.add(loop);
    tagPick(loop, { kind: 'node', id: node.id });
  }
  return g;
}

export function buildPowerModuleMesh(
  powerCode: string,
  pool: MaterialPool,
  trackGeo: TrackGeoFn,
  tagPick?: GenericTagPickFn
): Group {
  const g = new Group();
  const isNr = !powerCode || powerCode === 'NR';
  const mat = isNr ? pool.nodeMaterials.ghost : pool.pcbBoard;
  const body = new Mesh(trackGeo(new BoxGeometry(0.48, 0.24, 0.34)), mat);
  body.position.y = 0.12;
  g.add(body);
  if (powerCode === 'HARVEST') {
    const panel = new Mesh(trackGeo(new BoxGeometry(0.56, 0.04, 0.42)), pool.hostHighlighted);
    panel.position.y = 0.34;
    panel.rotation.x = -0.4;
    g.add(panel);
  } else if (powerCode === 'BATTERY') {
    for (const dx of [-0.12, 0.12]) {
      const cell = new Mesh(trackGeo(new CylinderGeometry(0.08, 0.08, 0.28, 12)), pool.ringR);
      cell.position.set(dx, 0.28, 0);
      g.add(cell);
    }
  }
  if (tagPick) {
    g.traverse((obj) => {
      if (obj instanceof Mesh) tagPick(obj, { kind: 'badge', id: 'badge-power_source' });
    });
  }
  return g;
}

export function buildVitalRingsGroup(
  rings: readonly SceneRing[],
  hostPos: { x: number; y: number; z: number },
  pool: MaterialPool,
  trackGeo: TrackGeoFn,
  tagPickRing: (obj: Mesh, ringId: string) => void
): Group {
  const g = new Group();
  rings.forEach((ring, idx) => {
    const angle = (idx / Math.max(1, rings.length)) * Math.PI * 2;
    const rx = hostPos.x + Math.cos(angle) * 1.18;
    const rz = hostPos.z + Math.sin(angle) * 1.18;
    const ry = hostPos.y - 0.12;

    const ringGeo = trackGeo(new TorusGeometry(0.34, 0.045, 10, 28));
    const mat = ring.status === 'R' ? pool.ringR : ring.status === 'M' ? pool.ringM : pool.ringN;
    const mesh = new Mesh(ringGeo, mat);
    mesh.position.set(rx, ry, rz);
    mesh.rotation.x = Math.PI / 2;
    tagPickRing(mesh, ring.id);
    g.add(mesh);

    if (ring.status === 'M' || ring.status === 'N') {
      const segs = 36;
      const pts: Vector3[] = [];
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        pts.push(new Vector3(Math.cos(a) * 0.38, 0, Math.sin(a) * 0.38));
      }
      const circle = trackGeo(new BufferGeometry().setFromPoints(pts));
      const line = new LineLoop(circle, ring.status === 'M' ? pool.ringMAccentLine : pool.ringNLine);
      line.position.copy(mesh.position);
      line.computeLineDistances();
      g.add(line);
    }
  });
  return g;
}

export function buildContextMarkersGroup(params: {
  readonly optimisation: readonly string[];
  readonly hasFootprint: boolean;
  readonly hasCoreTriadR: boolean;
  readonly assetNatures: readonly string[];
  readonly hostPos: { x: number; y: number; z: number };
  readonly pool: MaterialPool;
  readonly trackGeo: TrackGeoFn;
  readonly tagPick?: GenericTagPickFn;
}): Group {
  const { optimisation, hasFootprint, hasCoreTriadR, assetNatures, hostPos, pool, trackGeo, tagPick } = params;
  const g = new Group();
  const activeOpts = optimisation.filter((o) => o !== 'NONE' && o !== 'NR');
  activeOpts.slice(0, 4).forEach((_, idx) => {
    const chip = new Mesh(trackGeo(new BoxGeometry(0.16, 0.06, 0.16)), pool.hostHighlighted);
    chip.position.set(hostPos.x - 0.3 + idx * 0.22, hostPos.y + 0.72, hostPos.z);
    if (tagPick) tagPick(chip, { kind: 'context', id: 'optimisation' });
    g.add(chip);
  });
  if (hasFootprint) {
    for (const [dx, dz] of [[-0.58, -0.52], [0.58, -0.52], [-0.58, 0.52], [0.58, 0.52]] as const) {
      const tick = new Mesh(trackGeo(new BoxGeometry(0.08, 0.12, 0.08)), pool.heatsinkMetal);
      tick.position.set(hostPos.x + dx, hostPos.y + 0.06, hostPos.z + dz);
      if (tagPick) tagPick(tick, { kind: 'badge', id: 'badge-footprint_status' });
      g.add(tick);
    }
  }
  if (hasCoreTriadR) {
    const triad = new Mesh(trackGeo(new CylinderGeometry(0.14, 0.14, 0.08, 3)), pool.ringR);
    triad.position.set(hostPos.x, hostPos.y + 0.9, hostPos.z - 0.55);
    if (tagPick) tagPick(triad, { kind: 'context', id: 'core_triad' });
    g.add(triad);
  }
  if (assetNatures.length > 0) {
    const marker = new Mesh(trackGeo(new BoxGeometry(0.24, 0.08, 0.24)), pool.ringR);
    marker.position.set(-6.45, 0.2, 2.05);
    if (tagPick) tagPick(marker, { kind: 'context', id: 'asset_nature' });
    g.add(marker);
  }
  return g;
}
