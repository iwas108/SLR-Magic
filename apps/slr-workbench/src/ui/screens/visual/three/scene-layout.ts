import { Vector3 } from 'three';
import type { SceneNode, SceneZone } from '@/domain/visual/scene-builders';
import type { SceneModel } from '@/domain/visual/scene-model';

export interface TwoPartLayout {
  readonly positions: ReadonlyMap<string, Vector3>;
  readonly primaryHostPos: Vector3;
  readonly physicalPlinthCenter: Vector3;
  readonly digitalEdgePlinthCenter: Vector3;
  readonly digitalOuterPlinthCenter: Vector3;
  readonly hasOuterDeck: boolean;
}

export function getZoneAnchor(zone: SceneZone): Vector3 {
  if (zone === 'physical') return new Vector3(-4.8, 1.3, 2.2);
  if (zone === 'bridge') return new Vector3(-0.8, 1.3, -1.8);
  if (zone === 'digital_outer') return new Vector3(6.8, 1.3, 2.2);
  return new Vector3(3.1, 1.3, 2.2);
}

export function computeTwoPartLayout(scene: SceneModel): TwoPartLayout {
  const positions = new Map<string, Vector3>();
  const physicalPlinthCenter = new Vector3(-4.8, 0, 0);
  const digitalEdgePlinthCenter = new Vector3(3.1, 0, 0);
  const digitalOuterPlinthCenter = new Vector3(6.8, 0, 0);

  positions.set('asset-main', new Vector3(-5.05, 0.25, 0));

  const hilNodes = scene.nodes.filter(
    (n) => n.id === 'asset-hil-rack' || n.role === 'PLANT_EMULATOR'
  );
  hilNodes.forEach((n, idx) => {
    positions.set(n.id, new Vector3(-5.55 + idx * 1.1, 0.25, -1.75));
  });

  const sensingNodes = scene.nodes.filter((n) => n.role === 'SENSING');
  sensingNodes.forEach((n, idx) => {
    const zSpan = (idx - (sensingNodes.length - 1) / 2) * 1.05;
    positions.set(n.id, new Vector3(-2.95, 0.25, zSpan));
  });

  const edgeTwinHosts = scene.nodes.filter(
    (n) =>
      n.kind === 'device' &&
      n.band !== 'outer' &&
      n.role === 'TWIN_HOST' &&
      n.id !== 'host-unassigned'
  );
  const fallbackHost = scene.nodes.find((n) => n.id === 'host-unassigned');
  const primaryHosts = edgeTwinHosts.length > 0 ? edgeTwinHosts : fallbackHost ? [fallbackHost] : [];

  primaryHosts.forEach((n, idx) => {
    const zOffset = primaryHosts.length === 1 ? 0 : (idx - (primaryHosts.length - 1) / 2) * 1.35;
    positions.set(n.id, new Vector3(2.85, 0.3, zOffset));
  });

  const primaryHostPos = primaryHosts[0]
    ? positions.get(primaryHosts[0].id)!.clone()
    : new Vector3(2.85, 0.3, 0);

  const otherEdgeDevices = scene.nodes.filter(
    (n) =>
      n.kind === 'device' &&
      n.band !== 'outer' &&
      n.role !== 'SENSING' &&
      n.role !== 'PLANT_EMULATOR' &&
      n.role !== 'GATEWAY' &&
      !primaryHosts.some((h) => h.id === n.id) &&
      n.id !== 'device-unassigned'
  );
  otherEdgeDevices.forEach((n, idx) => {
    const zOffset = -1.75 + idx * 0.95;
    positions.set(n.id, new Vector3(4.15, 0.28, Math.min(2.0, zOffset)));
  });

  const gateways = scene.nodes.filter((n) => n.role === 'GATEWAY');
  gateways.forEach((n, idx) => {
    const zOffset = (idx - (gateways.length - 1) / 2) * 1.05;
    positions.set(n.id, new Vector3(4.95, 0.28, zOffset));
  });

  if (scene.nodes.some((n) => n.id === 'device-unassigned')) {
    positions.set('device-unassigned', new Vector3(2.05, 0.25, -1.8));
  }

  const outerNodes = scene.nodes.filter(
    (n) => (n.band === 'outer' || n.kind === 'fog' || n.kind === 'cloud') && n.role !== 'PLANT_EMULATOR'
  );
  outerNodes.forEach((n, idx) => {
    const zOffset = (idx - (outerNodes.length - 1) / 2) * 1.35;
    positions.set(n.id, new Vector3(6.8, 0.3, zOffset));
  });

  if (scene.nodes.some((n) => n.id === 'person-operator')) {
    positions.set('person-operator', new Vector3(-0.75, 0.25, 1.55));
  }

  const modelsByParent = new Map<string, SceneNode[]>();
  for (const m of scene.nodes.filter((n) => n.kind === 'model')) {
    const pKey = m.parentId ?? 'device-unassigned';
    const arr = modelsByParent.get(pKey) ?? [];
    arr.push(m);
    modelsByParent.set(pKey, arr);
  }
  for (const [parentId, mods] of modelsByParent) {
    const parentPos = positions.get(parentId) ?? primaryHostPos;
    mods.forEach((m, idx) => {
      const count = mods.length;
      const spreadAngle = count === 1 ? 0 : ((idx / (count - 1)) - 0.5) * Math.min(Math.PI * 0.9, count * 0.45);
      const radius = count > 4 ? 1.05 : 0.78;
      positions.set(
        m.id,
        new Vector3(
          parentPos.x + Math.sin(spreadAngle) * radius * 0.55,
          parentPos.y + 1.32 + (idx % 2) * 0.16,
          parentPos.z + Math.cos(spreadAngle) * 0.25 + (idx - (count - 1) / 2) * 0.48
        )
      );
    });
  }

  return {
    positions,
    primaryHostPos,
    physicalPlinthCenter,
    digitalEdgePlinthCenter,
    digitalOuterPlinthCenter,
    hasOuterDeck: outerNodes.length > 0,
  };
}
