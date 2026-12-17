import {
  BufferGeometry,
  Group,
  LineLoop,
  Mesh,
  Vector3,
} from 'three';
import type { SceneModel } from '@/domain/visual/scene-model';
import {
  formatBarrierLabel,
  formatDimensionLabel,
  formatNodeKindLabel,
  formatSceneNodeLabel,
  formatStatusLabel,
  formatVisualLabel,
} from '../visual-labels';
import {
  buildBarriersGroup,
  buildBridgeLinks,
  buildControlParadigmBlock,
  buildDataModelIngressBlock,
  buildOperatorConsoleMesh,
  type AnimatedPulse,
} from './bridge-builders';
import {
  buildContextMarkersGroup,
  buildDigitalPlinths,
  buildHardwareDeviceMesh,
  buildModelMesh,
  buildPowerModuleMesh,
  buildVitalRingsGroup,
} from './digital-twin-builders';
import {
  buildHilRackOrSensorMesh,
  buildPhysicalAssetNode,
  buildPhysicalPlinth,
} from './physical-asset-builders';
import { computeTwoPartLayout } from './scene-layout';
import type { MaterialPool } from './scene-materials';
import {
  pickKey,
  type ComponentHoverMeta,
  type LabelAnchor,
  type PickTarget,
} from './scene-navigation';

export type { PickTarget };

export interface BuiltSceneGraph {
  readonly root: Group;
  readonly barriersGroup: Group;
  readonly clickableMeshes: Mesh[];
  readonly pulses: AnimatedPulse[];
  readonly selectionRing: LineLoop;
  readonly targetAnchors: ReadonlyMap<string, Vector3>;
  readonly targetMeta: ReadonlyMap<string, ComponentHoverMeta>;
  readonly labelAnchors: readonly LabelAnchor[];
  dispose(): void;
}

export function buildAnatomySceneGraph(
  scene: SceneModel,
  pool: MaterialPool,
  showIdealGhost: boolean
): BuiltSceneGraph {
  const root = new Group();
  const geos: BufferGeometry[] = [];
  const trackGeo = <T extends BufferGeometry>(g: T): T => { geos.push(g); return g; };
  const clickableMeshes: Mesh[] = [];
  const targetAnchors = new Map<string, Vector3>();
  const targetMeta = new Map<string, ComponentHoverMeta>();
  const labelAnchors: LabelAnchor[] = [];

  const tagPick = (m: Mesh, t: PickTarget) => { m.userData.pickTarget = t; clickableMeshes.push(m); };
  const tagPickNode = (m: Mesh, t: { kind: 'node'; id: string }) => tagPick(m, t);
  const tagPickRing = (m: Mesh, id: string) => tagPick(m, { kind: 'ring', id });
  const tagPickLink = (m: Mesh, id: string) => tagPick(m, { kind: 'link', id });

  const layout = computeTwoPartLayout(scene);
  root.add(buildPhysicalPlinth(pool, trackGeo, scene.twinContext?.testSetting ?? 'NR'));
  root.add(buildDigitalPlinths(pool, trackGeo, layout.hasOuterDeck));

  for (const node of scene.nodes) {
    if (!showIdealGhost && node.style === 'ghost') continue;
    const pos = layout.positions.get(node.id);
    if (!pos) continue;
    let obj: Group;
    if (node.kind === 'asset') obj = buildPhysicalAssetNode(node, pool, trackGeo, tagPickNode);
    else if (node.kind === 'model') obj = buildModelMesh(node, pool, trackGeo, tagPickNode);
    else if (node.kind === 'person') obj = buildOperatorConsoleMesh(node, pool, trackGeo, tagPickNode);
    else if (node.id === 'asset-hil-rack' || node.role === 'PLANT_EMULATOR' || node.role === 'SENSING') {
      obj = buildHilRackOrSensorMesh(node, pool, trackGeo, tagPickNode);
    } else obj = buildHardwareDeviceMesh(node, pool, trackGeo, tagPickNode);

    obj.position.copy(pos);
    root.add(obj);
    const displayLabel = formatSceneNodeLabel(node);
    const isPrimary = node.kind === 'asset' || Boolean(node.highlighted) || node.kind === 'person' || node.band === 'outer';
    const yOffset = node.kind === 'model' ? 0.42 : isPrimary ? 1.12 : 0.78;
    const subtitle = node.kind === 'model'
      ? [node.sublabel ? formatVisualLabel(node.sublabel) : null, formatVisualLabel(node.shape)].filter(Boolean).join(' · ')
      : node.role
        ? formatVisualLabel(node.role)
        : formatVisualLabel(node.style);

    targetAnchors.set(`node:${node.id}`, pos.clone().add(new Vector3(0, 0.25, 0)));
    targetMeta.set(`node:${node.id}`, {
      title: displayLabel,
      category: formatNodeKindLabel(node.kind),
      summary: `${subtitle} · ${formatStatusLabel(node.status)}`,
      zone: node.zone,
    });
    labelAnchors.push({
      id: `node:${node.id}`,
      text: displayLabel,
      subtext: isPrimary ? undefined : subtitle,
      zone: node.zone,
      tier: isPrimary ? 'primary' : 'detail',
      pos: pos.clone().add(new Vector3(0, yOffset, 0)),
    });
  }

  const pwrBadge = scene.badges.find((b) => b.field === 'power_source');
  const pwrCode = pwrBadge?.value ?? 'NR';
  const pwrIsGhost = !pwrBadge || pwrBadge.status === 'N' || pwrCode === 'NR';
  if (showIdealGhost || !pwrIsGhost) {
    const pwrMesh = buildPowerModuleMesh(pwrCode, pool, trackGeo, tagPick);
    pwrMesh.position.set(1.95, 0.16, 1.85);
    root.add(pwrMesh);
    const pwrLabel = pwrIsGhost ? 'Not reported' : formatVisualLabel(pwrCode);
    targetAnchors.set('badge:badge-power_source', new Vector3(1.95, 0.32, 1.85));
    targetMeta.set('badge:badge-power_source', { title: `Power: ${pwrLabel}`, category: 'Power module', summary: formatStatusLabel(pwrBadge?.status ?? 'N'), zone: 'digital_edge' });
    labelAnchors.push({ id: 'badge:power', text: `Power: ${pwrLabel}`, zone: 'digital_edge', tier: 'detail', pos: new Vector3(1.95, 0.65, 1.85) });
  }

  const dmBadge = scene.badges.find((b) => b.field === 'data_model');
  const dmCode = dmBadge?.value ?? 'NR';
  const dmIsGhost = !dmBadge || dmBadge.status === 'N' || dmCode === 'NR';
  if (showIdealGhost || !dmIsGhost) {
    root.add(buildDataModelIngressBlock(pool, trackGeo, dmCode, tagPick));
    const dmLabel = dmIsGhost ? 'Not reported' : formatVisualLabel(dmCode);
    targetAnchors.set('badge:badge-data_model', new Vector3(0.95, 0.45, -0.7));
    targetMeta.set('badge:badge-data_model', { title: `Data model: ${dmLabel}`, category: 'Ingress schema', summary: formatStatusLabel(dmBadge?.status ?? 'N'), zone: 'bridge' });
    labelAnchors.push({ id: 'badge:data_model', text: `Data model: ${dmLabel}`, zone: 'bridge', tier: 'detail', pos: new Vector3(0.95, 0.88, -0.7) });
  }

  const ctrlCode = scene.twinContext?.controlParadigm ?? 'NA';
  const ctrlBadge = scene.badges.find((b) => b.field === 'control_paradigm');
  const ctrlIsGhost = ctrlCode === 'NR' || ctrlBadge?.status === 'N';
  if (ctrlCode && ctrlCode !== 'NA' && (showIdealGhost || !ctrlIsGhost)) {
    root.add(buildControlParadigmBlock(pool, trackGeo, ctrlCode, tagPick));
    const ctrlLabel = ctrlIsGhost ? 'Not reported' : formatVisualLabel(ctrlCode);
    targetAnchors.set('badge:badge-control_paradigm', new Vector3(-0.75, 0.48, 0.95));
    targetMeta.set('badge:badge-control_paradigm', { title: `Control: ${ctrlLabel}`, category: 'Control paradigm', summary: formatStatusLabel(ctrlBadge?.status ?? (ctrlIsGhost ? 'N' : 'R')), zone: 'bridge' });
    labelAnchors.push({ id: 'badge:control_paradigm', text: `Control: ${ctrlLabel}`, zone: 'bridge', tier: 'detail', pos: new Vector3(-0.75, 0.92, 0.95) });
  }

  const visibleRings = showIdealGhost ? scene.rings : scene.rings.filter((r) => r.status !== 'N');
  root.add(buildVitalRingsGroup(visibleRings, layout.primaryHostPos, pool, trackGeo, tagPickRing));
  visibleRings.forEach((ring, idx) => {
    const angle = (idx / Math.max(1, visibleRings.length)) * Math.PI * 2;
    const rPos = new Vector3(
      layout.primaryHostPos.x + Math.cos(angle) * 1.18,
      layout.primaryHostPos.y - 0.1,
      layout.primaryHostPos.z + Math.sin(angle) * 1.18
    );
    const dimLabel = formatDimensionLabel(ring.dimension);
    const firstVal = ring.values[0] ? `${ring.values[0].value} ${ring.values[0].unit}`.trim() : '';
    targetAnchors.set(`ring:${ring.id}`, rPos);
    targetMeta.set(`ring:${ring.id}`, {
      title: `${dimLabel} (${ring.status})`,
      category: 'Vital ring',
      summary: firstVal ? `${formatStatusLabel(ring.status)} · ${firstVal}` : formatStatusLabel(ring.status),
      zone: 'digital_edge',
    });
    labelAnchors.push({
      id: `ring:${ring.id}`,
      text: `${dimLabel.split(' ')[0]} · ${ring.status}`,
      subtext: firstVal || undefined,
      zone: 'digital_edge',
      tier: 'detail',
      pos: rPos.clone().add(new Vector3(0, 0.32, 0)),
    });
  });

  const visibleLinks = showIdealGhost ? scene.links : scene.links.filter((l) => l.status !== 'N');
  const linkRes = buildBridgeLinks({ links: visibleLinks, positions: layout.positions, pulsePeriodMs: scene.pulse.periodMs, pool, trackGeo, tagPickLink });
  root.add(linkRes.group);
  for (const lk of visibleLinks) {
    const mid = linkRes.linkMidpoints.get(lk.id);
    if (!mid) continue;
    const lkTitle = lk.label ? lk.label : formatVisualLabel(lk.kind);
    targetAnchors.set(`link:${lk.id}`, mid.clone());
    targetMeta.set(`link:${lk.id}`, {
      title: lkTitle,
      category: formatVisualLabel(lk.kind),
      summary: lk.controlParadigm ? `${formatVisualLabel(lk.controlParadigm)} · ${formatStatusLabel(lk.status)}` : formatStatusLabel(lk.status),
      zone: lk.zone,
    });
    labelAnchors.push({ id: `link:${lk.id}`, text: lkTitle, zone: lk.zone, tier: 'detail', pos: mid.clone().add(new Vector3(0, 0.25, 0)) });
  }

  const barriers = scene.twinContext?.barriers ?? [];
  const barRes = buildBarriersGroup(barriers, pool, trackGeo, tagPick);
  root.add(barRes.group);
  for (const b of barriers) {
    const anchor = barRes.anchors.get(b.id);
    if (!anchor) continue;
    const bLabel = formatBarrierLabel(b.code);
    targetAnchors.set(pickKey({ kind: 'barrier', id: b.id }), anchor.clone().add(new Vector3(0, -0.3, 0)));
    targetMeta.set(pickKey({ kind: 'barrier', id: b.id }), {
      title: bLabel,
      category: 'Deployment barrier',
      summary: `Zone: ${formatVisualLabel(b.zone)}`,
      zone: b.zone,
    });
    labelAnchors.push({ id: `barrier:${b.id}`, text: `Barrier: ${bLabel}`, zone: b.zone, tier: 'detail', pos: anchor, isBarrier: true });
  }

  if (scene.twinContext) {
    const ctx = scene.twinContext;
    root.add(buildContextMarkersGroup({
      optimisation: ctx.optimisation, hasFootprint: ctx.footprintItems.length > 0,
      hasCoreTriadR: ctx.coreTriadR, assetNatures: ctx.assetNatures,
      hostPos: layout.primaryHostPos, pool, trackGeo, tagPick,
    }));
    const activeOpts = ctx.optimisation.filter((o) => o !== 'NONE' && o !== 'NR');
    if (activeOpts.length > 0) {
      const optSummary = activeOpts.map((o) => formatVisualLabel(o)).join(', ');
      const optPos = new Vector3(layout.primaryHostPos.x, layout.primaryHostPos.y + 0.85, layout.primaryHostPos.z);
      targetAnchors.set('context:optimisation', optPos);
      targetMeta.set('context:optimisation', { title: 'Edge optimisation', category: 'Context marker', summary: optSummary, zone: 'digital_edge' });
      labelAnchors.push({ id: 'ctx:optimisation', text: `Opt: ${optSummary}`, zone: 'digital_edge', tier: 'detail', pos: optPos.clone().add(new Vector3(0, 0.22, 0)) });
    }
    if (ctx.footprintItems.length > 0) {
      const fpPos = new Vector3(layout.primaryHostPos.x + 0.65, layout.primaryHostPos.y + 0.22, layout.primaryHostPos.z + 0.6);
      targetAnchors.set('badge:badge-footprint_status', fpPos);
      targetMeta.set('badge:badge-footprint_status', { title: 'Physical footprint', category: 'Context attribute', summary: `${ctx.footprintItems.length} item(s) reported`, zone: 'digital_edge' });
      labelAnchors.push({ id: 'badge:footprint', text: 'Physical footprint', subtext: `${ctx.footprintItems.length} item(s)`, zone: 'digital_edge', tier: 'detail', pos: fpPos.clone().add(new Vector3(0, 0.34, 0)) });
    }
    if (ctx.coreTriadR) {
      const triadPos = new Vector3(layout.primaryHostPos.x, layout.primaryHostPos.y + 0.96, layout.primaryHostPos.z - 0.55);
      targetAnchors.set('context:core_triad', triadPos);
      targetMeta.set('context:core_triad', { title: 'Core triad reported (R)', category: 'Completeness marker', summary: 'Latency, Memory & Energy all reported (R)', zone: 'digital_edge' });
      labelAnchors.push({ id: 'ctx:core_triad', text: 'Core triad R', zone: 'digital_edge', tier: 'detail', pos: triadPos.clone().add(new Vector3(0, 0.2, 0)) });
    }
    if (ctx.assetNatures.length > 0) {
      const natLabel = ctx.assetNatures.map((n) => formatVisualLabel(n)).join(', ');
      const natPos = new Vector3(-6.45, 0.3, 2.05);
      targetAnchors.set('context:asset_nature', natPos);
      targetMeta.set('context:asset_nature', { title: 'Asset nature', category: 'Physical context', summary: natLabel, zone: 'physical' });
      labelAnchors.push({ id: 'ctx:asset_nature', text: natLabel, zone: 'physical', tier: 'detail', pos: natPos.clone().add(new Vector3(0, 0.32, 0)) });
    }
  }

  const selPts: Vector3[] = [];
  for (let s = 0; s < 40; s++) {
    const a = (s / 40) * Math.PI * 2;
    selPts.push(new Vector3(Math.cos(a) * 0.68, 0, Math.sin(a) * 0.68));
  }
  const selGeo = trackGeo(new BufferGeometry().setFromPoints(selPts));
  const selectionRing = new LineLoop(selGeo, pool.selectionRing);
  selectionRing.visible = false;
  root.add(selectionRing);

  return {
    root, barriersGroup: barRes.group, clickableMeshes, pulses: linkRes.pulses,
    selectionRing, targetAnchors, targetMeta, labelAnchors,
    dispose: () => { for (const g of geos) g.dispose(); },
  };
}
