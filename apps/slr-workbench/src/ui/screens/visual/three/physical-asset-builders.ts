import {
  BoxGeometry,
  CylinderGeometry,
  EdgesGeometry,
  ExtrudeGeometry,
  GridHelper,
  Group,
  LineSegments,
  Mesh,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
} from 'three';
import type { SceneNode } from '@/domain/visual/scene-builders';
import type { MaterialPool } from './scene-materials';

export type TrackGeoFn = <T extends BufferGeometry>(g: T) => T;
export type TagPickFn = (obj: Mesh, target: { kind: 'node'; id: string }) => void;

function addEdgeOutline(
  group: Group,
  geo: BufferGeometry,
  mat: Material,
  trackGeo: TrackGeoFn,
  pos?: [number, number, number],
  rot?: [number, number, number]
): Mesh {
  const m = new Mesh(geo, mat);
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  group.add(m);
  return m;
}

export function buildPhysicalPlinth(
  pool: MaterialPool,
  trackGeo: TrackGeoFn,
  testSetting: string
): Group {
  const g = new Group();
  const baseGeo = trackGeo(new BoxGeometry(4.4, 0.16, 5.2));
  const base = new Mesh(baseGeo, pool.plinthPhysical);
  base.position.set(-4.8, 0.08, 0);
  g.add(base);

  const edgeGeo = trackGeo(new EdgesGeometry(baseGeo));
  const edge = new LineSegments(edgeGeo, pool.plinthEdgeLine);
  edge.position.copy(base.position);
  g.add(edge);

  if (testSetting === 'FIELD') {
    const grid = new GridHelper(4.0, 8, pool.palette.bandRing, pool.palette.floorGrid);
    grid.position.set(-4.8, 0.165, 0);
    g.add(grid);
  } else if (testSetting === 'LAB' || testSetting === 'HIL') {
    const rimGeo = trackGeo(new BoxGeometry(4.15, 0.04, 4.95));
    const rimEdge = new LineSegments(trackGeo(new EdgesGeometry(rimGeo)), pool.plinthEdgeLine);
    rimEdge.position.set(-4.8, 0.18, 0);
    g.add(rimEdge);
  }
  return g;
}

function buildDomainParts(
  shape: string,
  mat: Material,
  glassMat: Material,
  metalMat: Material,
  trackGeo: TrackGeoFn
): Group {
  const g = new Group();
  if (shape === 'greenhouse') {
    const frameBase = trackGeo(new BoxGeometry(1.5, 0.55, 1.1));
    addEdgeOutline(g, frameBase, glassMat, trackGeo, [0, 0.28, 0]);
    const roofShape = new Shape();
    roofShape.moveTo(-0.78, 0);
    roofShape.lineTo(0, 0.44);
    roofShape.lineTo(0.78, 0);
    roofShape.closePath();
    const roofGeo = trackGeo(new ExtrudeGeometry(roofShape, { depth: 1.12, bevelEnabled: false }));
    roofGeo.translate(0, 0.55, -0.56);
    addEdgeOutline(g, roofGeo, mat, trackGeo);
    addEdgeOutline(g, trackGeo(new BoxGeometry(1.2, 0.12, 0.35)), metalMat, trackGeo, [0, 0.12, -0.25]);
    addEdgeOutline(g, trackGeo(new BoxGeometry(1.2, 0.12, 0.35)), metalMat, trackGeo, [0, 0.12, 0.25]);
  } else if (shape === 'machine') {
    addEdgeOutline(g, trackGeo(new BoxGeometry(1.45, 0.24, 1.05)), metalMat, trackGeo, [0, 0.12, 0]);
    addEdgeOutline(g, trackGeo(new BoxGeometry(0.42, 0.92, 0.85)), mat, trackGeo, [-0.45, 0.58, 0]);
    addEdgeOutline(g, trackGeo(new BoxGeometry(0.95, 0.22, 0.44)), mat, trackGeo, [0.05, 0.92, 0]);
    addEdgeOutline(g, trackGeo(new CylinderGeometry(0.11, 0.08, 0.42, 16)), metalMat, trackGeo, [0.28, 0.62, 0]);
  } else if (shape === 'converter') {
    addEdgeOutline(g, trackGeo(new BoxGeometry(1.1, 0.85, 0.82)), mat, trackGeo, [-0.15, 0.43, 0]);
    for (let i = -2; i <= 2; i++) {
      addEdgeOutline(g, trackGeo(new BoxGeometry(0.06, 0.72, 0.88)), metalMat, trackGeo, [-0.15 + i * 0.18, 0.46, 0]);
    }
    addEdgeOutline(g, trackGeo(new CylinderGeometry(0.18, 0.18, 0.6, 18)), metalMat, trackGeo, [0.58, 0.3, 0]);
  } else if (shape === 'vehicle') {
    addEdgeOutline(g, trackGeo(new BoxGeometry(1.55, 0.28, 0.82)), mat, trackGeo, [0, 0.26, 0]);
    addEdgeOutline(g, trackGeo(new BoxGeometry(0.82, 0.32, 0.72)), glassMat, trackGeo, [-0.08, 0.54, 0]);
    const wheelGeo = trackGeo(new CylinderGeometry(0.18, 0.18, 0.14, 18));
    for (const wx of [-0.48, 0.48]) {
      for (const wz of [-0.44, 0.44]) {
        addEdgeOutline(g, wheelGeo, metalMat, trackGeo, [wx, 0.18, wz], [Math.PI / 2, 0, 0]);
      }
    }
  } else if (shape === 'aircraft') {
    addEdgeOutline(g, trackGeo(new CylinderGeometry(0.18, 0.14, 1.55, 18)), mat, trackGeo, [0, 0.52, 0], [0, 0, Math.PI / 2]);
    addEdgeOutline(g, trackGeo(new BoxGeometry(0.45, 0.06, 1.55)), mat, trackGeo, [0.05, 0.52, 0]);
    addEdgeOutline(g, trackGeo(new BoxGeometry(0.28, 0.36, 0.06)), metalMat, trackGeo, [-0.62, 0.72, 0]);
  } else if (shape === 'building') {
    addEdgeOutline(g, trackGeo(new BoxGeometry(1.15, 0.55, 1.05)), mat, trackGeo, [0, 0.28, 0]);
    addEdgeOutline(g, trackGeo(new BoxGeometry(0.76, 0.55, 0.72)), mat, trackGeo, [-0.08, 0.82, 0]);
    addEdgeOutline(g, trackGeo(new BoxGeometry(0.42, 0.35, 0.42)), metalMat, trackGeo, [-0.08, 1.24, 0]);
  } else {
    addEdgeOutline(g, trackGeo(new BoxGeometry(1.15, 0.62, 0.9)), mat, trackGeo, [0, 0.31, 0]);
    addEdgeOutline(g, trackGeo(new BoxGeometry(0.85, 0.16, 0.66)), metalMat, trackGeo, [0, 0.7, 0]);
  }
  return g;
}

export function buildPhysicalAssetNode(
  node: SceneNode,
  pool: MaterialPool,
  trackGeo: TrackGeoFn,
  tagPick: TagPickFn
): Group {
  const root = new Group();
  const solidMat = pool.nodeMaterials[node.style === 'ghost' ? 'ghost' : 'solid'];
  const wireMat = pool.nodeMaterials.wireframe;

  if (node.style === 'split') {
    const left = buildDomainParts(node.shape, solidMat, pool.assetGlass, pool.heatsinkMetal, trackGeo);
    left.scale.set(0.52, 1, 1);
    left.position.x = -0.34;
    const right = buildDomainParts(node.shape, wireMat, wireMat, wireMat, trackGeo);
    right.scale.set(0.52, 1, 1);
    right.position.x = 0.34;
    const seam = new Mesh(trackGeo(new PlaneGeometry(1.2, 1.1)), pool.assetGlass);
    seam.rotation.y = Math.PI / 2;
    seam.position.set(0, 0.55, 0);
    root.add(left, right, seam);
  } else {
    const mat = node.style === 'wireframe' ? wireMat : node.style === 'ghost' ? pool.nodeMaterials.ghost : solidMat;
    const glass = node.style === 'wireframe' || node.style === 'ghost' ? mat : pool.assetGlass;
    const metal = node.style === 'wireframe' || node.style === 'ghost' ? mat : pool.heatsinkMetal;
    const parts = buildDomainParts(node.shape, mat, glass, metal, trackGeo);
    if (node.style === 'scaled') {
      parts.scale.setScalar(0.68);
      parts.position.y = 0.18;
      const pedGeo = trackGeo(new BoxGeometry(1.5, 0.18, 1.2));
      const ped = new Mesh(pedGeo, pool.heatsinkMetal);
      ped.position.set(0, 0.09, 0);
      const pedEdge = new LineSegments(trackGeo(new EdgesGeometry(pedGeo)), pool.plinthEdgeLine);
      pedEdge.position.copy(ped.position);
      root.add(ped, pedEdge);
    }
    root.add(parts);
  }

  root.traverse((obj) => {
    if (obj instanceof Mesh) {
      tagPick(obj, { kind: 'node', id: node.id });
    }
  });
  return root;
}

export function buildHilRackOrSensorMesh(
  node: SceneNode,
  pool: MaterialPool,
  trackGeo: TrackGeoFn,
  tagPick: TagPickFn
): Group {
  const g = new Group();
  if (node.role === 'SENSING') {
    const body = new Mesh(trackGeo(new CylinderGeometry(0.18, 0.22, 0.38, 16)), pool.dimmed);
    body.position.y = 0.2;
    const lens = new Mesh(trackGeo(new SphereGeometry(0.1, 14, 12)), pool.hostHighlighted);
    lens.position.y = 0.44;
    g.add(body, lens);
  } else {
    const rackGeo = trackGeo(new BoxGeometry(0.62, 0.92, 0.52));
    const rack = new Mesh(rackGeo, node.style === 'wireframe' ? pool.nodeMaterials.wireframe : pool.heatsinkMetal);
    rack.position.y = 0.46;
    const edges = new LineSegments(trackGeo(new EdgesGeometry(rackGeo)), pool.plinthEdgeLine);
    edges.position.copy(rack.position);
    const badge = new Mesh(trackGeo(new TorusGeometry(0.12, 0.025, 8, 18)), pool.linkActuation);
    badge.position.set(0, 0.72, 0.27);
    g.add(rack, edges, badge);
  }
  g.traverse((obj) => {
    if (obj instanceof Mesh) tagPick(obj, { kind: 'node', id: node.id });
  });
  return g;
}
