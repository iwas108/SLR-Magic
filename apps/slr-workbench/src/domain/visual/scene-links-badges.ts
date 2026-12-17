import {
  isStage4FieldItemList,
  isStage4FieldMeasurement,
  type CodingDerivedVariables,
  type Stage4EvidenceItem,
  type Stage4FieldMeasurement,
  type Stage4ItemListItem,
  type Stage4Payload,
} from '@/domain/coding/types';
import type { AnatomyTemplate } from './template-schema';
import {
  getEntryEvidence,
  getSingleCode,
  type SceneBadge,
  type SceneLink,
  type SceneNode,
  type SceneProtocolLayerGroup,
  type SceneZone,
} from './scene-builders';
import { resolveEvidenceRefs, type SceneStatus } from './scene-vitals';

type EvidenceRef = ReturnType<typeof getEntryEvidence>[number];

function groupProtocolsByLayer(
  items: readonly Stage4ItemListItem[],
  layerField: string
): SceneProtocolLayerGroup[] {
  const byLayer = new Map<string, string[]>();
  for (const it of items) {
    const name = String(it.name_verbatim ?? '').trim();
    if (!name) continue;
    const layer = String(it[layerField] ?? 'UNSPECIFIED').trim().toUpperCase() || 'UNSPECIFIED';
    const list = byLayer.get(layer) ?? [];
    list.push(name);
    byLayer.set(layer, list);
  }
  const order = ['LINK', 'TRANSPORT', 'APPLICATION', 'UNSPECIFIED'];
  return Array.from(byLayer.entries())
    .sort((a, b) => (order.indexOf(a[0]) === -1 ? 99 : order.indexOf(a[0])) - (order.indexOf(b[0]) === -1 ? 99 : order.indexOf(b[0])))
    .map(([layer, names]) => ({ layer, names }));
}

function resolveBadgeZone(field: string): SceneZone {
  if (field === 'test_setting' || field === 'trial_duration') return 'physical';
  if (field === 'data_model' || field === 'control_paradigm') return 'bridge';
  return 'digital_edge';
}

export function buildTopologyAndActuation(params: {
  readonly payload: Stage4Payload;
  readonly deviceNodes: readonly SceneNode[];
  readonly modelNodes?: readonly SceneNode[];
  readonly hostId: string;
  readonly pulseActive: boolean;
  readonly evidenceMap: ReadonlyMap<string, Stage4EvidenceItem>;
  readonly template: AnatomyTemplate;
}): {
  readonly extraNodes: SceneNode[];
  readonly links: SceneLink[];
  readonly topologyStatus: SceneStatus;
  readonly actuationStatus: SceneStatus;
} {
  const { payload, deviceNodes, modelNodes = [], hostId, pulseActive, evidenceMap, template } = params;
  const extraNodes: SceneNode[] = [];
  const links: SceneLink[] = [];

  const topoEntry = payload.fields[template.links.topology_field];
  const topoCode = getSingleCode(topoEntry);
  const topoEv = getEntryEvidence(topoEntry, evidenceMap, template.links.topology_field);
  const topoStatus: SceneStatus = topoCode === 'NR' ? 'N' : 'R';

  const protoEntry = payload.fields[template.links.protocols_source];
  const protoItems: readonly Stage4ItemListItem[] =
    protoEntry && isStage4FieldItemList(protoEntry) && protoEntry.status === 'CODED' ? protoEntry.items : [];
  const protoLabel = protoItems.map((p) => String(p.name_verbatim ?? '').trim()).filter(Boolean).join(', ') || undefined;
  const protocolLayers = groupProtocolsByLayer(protoItems, template.links.protocol_layer_field ?? 'layer');
  const protoEv = protoItems.flatMap((p, i) =>
    resolveEvidenceRefs(p.evidence_ids, evidenceMap, template.links.protocols_source, i)
  );
  const uplinkEv = [...protoEv, ...topoEv];

  const sensingNodes = deviceNodes.filter((n) => n.role === 'SENSING');
  if (sensingNodes.length > 0) {
    for (let i = 0; i < sensingNodes.length; i++) {
      const sn = sensingNodes[i]!;
      links.push({
        id: i === 0 ? 'link-asset-sensing' : `link-asset-sensing-${i + 1}`,
        from: 'asset-main',
        to: sn.id,
        zone: 'physical',
        kind: 'data',
        label: protoLabel,
        animated: false,
        status: protoLabel ? 'R' : topoStatus,
        evidence: uplinkEv,
      });
      links.push({
        id: i === 0 ? 'link-sensing-host' : `link-sensing-host-${i + 1}`,
        from: sn.id,
        to: hostId,
        zone: 'bridge',
        kind: 'data',
        label: protoLabel,
        ...(protocolLayers.length > 0 ? { protocolLayers } : {}),
        animated: false,
        status: topoStatus,
        evidence: uplinkEv,
      });
    }
  } else {
    links.push({
      id: 'link-asset-host',
      from: 'asset-main',
      to: hostId,
      zone: 'bridge',
      kind: 'data',
      label: protoLabel,
      ...(protocolLayers.length > 0 ? { protocolLayers } : {}),
      animated: false,
      status: topoStatus,
      evidence: uplinkEv,
    });
  }

  const gatewayNodes = deviceNodes.filter((n) => n.role === 'GATEWAY');
  const outerDeviceNodes = deviceNodes.filter((n) => n.band === 'outer');
  const edgeExitId = gatewayNodes[0]?.id ?? hostId;
  for (let i = 0; i < gatewayNodes.length; i++) {
    links.push({
      id: `link-host-gateway-${i + 1}`,
      from: hostId,
      to: gatewayNodes[i]!.id,
      zone: 'digital_edge',
      kind: 'data',
      label: protoLabel,
      animated: false,
      status: topoStatus,
      evidence: uplinkEv,
    });
  }

  for (let i = 0; i < outerDeviceNodes.length; i++) {
    const out = outerDeviceNodes[i]!;
    links.push({
      id: `link-outer-device-${i + 1}`,
      from: edgeExitId,
      to: out.id,
      zone: 'digital_outer',
      kind: 'data',
      label: protoLabel,
      animated: false,
      status: 'R',
      evidence: uplinkEv,
    });
  }

  const hasOuterServerOrSim = outerDeviceNodes.some((n) => n.tier === 'EDGE_SERVER' || n.tier === 'RT_SIM');
  const hasOuterCloud = outerDeviceNodes.some((n) => n.tier === 'CLOUD');

  if ((topoCode === 'EDGE_FOG' || topoCode === 'FOG_CENTRED') && !hasOuterServerOrSim) {
    extraNodes.push({ id: 'band-fog', kind: 'fog', zone: 'digital_outer', shape: 'fog_band', style: 'solid', label: 'Fog / local server', band: 'outer', status: 'R', evidence: topoEv });
    links.push({ id: 'link-host-fog', from: edgeExitId, to: 'band-fog', zone: 'digital_outer', kind: 'data', label: protoLabel, animated: false, status: 'R', evidence: uplinkEv });
  } else if (topoCode === 'EDGE_CLOUD' && !hasOuterCloud) {
    extraNodes.push({ id: 'band-cloud', kind: 'cloud', zone: 'digital_outer', shape: 'cloud_band', style: 'solid', label: 'Cloud', band: 'outer', status: 'R', evidence: topoEv });
    links.push({ id: 'link-host-cloud', from: edgeExitId, to: 'band-cloud', zone: 'digital_outer', kind: 'data', label: protoLabel, animated: false, status: 'R', evidence: uplinkEv });
  } else if (topoCode === 'NR' && outerDeviceNodes.length === 0) {
    extraNodes.push({ id: 'band-nr', kind: 'fog', zone: 'digital_outer', shape: 'NR', style: 'ghost', label: 'Topology: not reported', band: 'outer', status: 'N', evidence: [] });
  }

  const offEdgeCode = template.models.off_edge_update_code ?? 'UPDATED_OFF_EDGE';
  const offEdgeSource = outerDeviceNodes[0]?.id ?? extraNodes.find((n) => n.band === 'outer' && n.style !== 'ghost')?.id;
  if (offEdgeSource) {
    modelNodes
      .filter((m) => m.updateMode === offEdgeCode)
      .forEach((m, idx) => {
        links.push({
          id: `link-offedge-update-${idx + 1}`,
          from: offEdgeSource,
          to: m.id,
          zone: 'digital_outer',
          kind: 'training',
          label: 'Off-edge model update',
          animated: false,
          dashed: true,
          status: 'R',
          evidence: m.evidence,
        });
      });
  }

  const actEntry = payload.fields[template.links.actuation_field];
  const actCode = getSingleCode(actEntry);
  const actEv = getEntryEvidence(actEntry, evidenceMap, template.links.actuation_field);
  const actStatus: SceneStatus = actCode === 'NR' ? 'N' : 'R';
  const ctrlCode = getSingleCode(payload.fields[template.links.control_paradigm_field ?? 'control_paradigm']);
  const controlParadigm = ctrlCode !== 'NR' && ctrlCode !== 'NA' ? ctrlCode : undefined;

  if (actCode === 'AUTO') {
    links.push({ id: 'link-actuation-auto', from: hostId, to: 'asset-main', zone: 'bridge', kind: 'actuation', label: 'Automatic actuation', ...(controlParadigm ? { controlParadigm } : {}), animated: pulseActive, status: 'R', evidence: actEv });
  } else if (actCode === 'ADVISORY' || actCode === 'HUMAN') {
    extraNodes.push({ id: 'person-operator', kind: 'person', zone: 'bridge', shape: 'person', style: 'solid', label: actCode === 'HUMAN' ? 'Human operator (in loop)' : 'Human operator (advisory)', status: 'R', evidence: actEv });
    links.push({ id: 'link-actuation-person', from: hostId, to: 'person-operator', zone: 'bridge', kind: 'advisory', label: actCode === 'HUMAN' ? 'Human approval' : 'Advisory', ...(controlParadigm ? { controlParadigm } : {}), animated: false, dashed: actCode === 'ADVISORY', status: 'R', evidence: actEv });
    if (actCode === 'HUMAN') {
      links.push({ id: 'link-person-asset', from: 'person-operator', to: 'asset-main', zone: 'bridge', kind: 'actuation', label: 'Approved actuation', ...(controlParadigm ? { controlParadigm } : {}), animated: false, status: 'R', evidence: actEv });
    }
  } else {
    links.push({ id: 'link-actuation-nr', from: hostId, to: 'asset-main', zone: 'bridge', kind: 'actuation', label: 'Actuation: not reported', animated: false, dashed: true, status: 'N', evidence: [] });
  }

  return { extraNodes, links, topologyStatus: topoStatus, actuationStatus: actStatus };
}

function formatMeasurementBadge(
  entry: Stage4FieldMeasurement,
  evidenceMap: ReadonlyMap<string, Stage4EvidenceItem>,
  fieldId: string
): { readonly value: string; readonly status: SceneStatus; readonly evidence: EvidenceRef[] } {
  const val = entry.value === undefined || entry.value === null ? '' : String(entry.value).trim();
  const unit = (entry.unit ?? '').trim();
  const status = entry.status ?? (val ? 'CODED' : 'NR');
  if (status === 'NR') {
    return { value: 'not reported', status: 'N', evidence: [] };
  }
  const formatted = val ? [val, unit].filter(Boolean).join(' ') : entry.single_run ? 'Single run' : 'Reported';
  return { value: formatted, status: 'R', evidence: getEntryEvidence(entry, evidenceMap, fieldId) };
}

export function buildSceneBadges(params: {
  readonly payload: Stage4Payload;
  readonly derived: CodingDerivedVariables;
  readonly qaBand: string | null;
  readonly companionRecordIds: readonly string[];
  readonly evidenceMap: ReadonlyMap<string, Stage4EvidenceItem>;
  readonly template: AnatomyTemplate;
}): SceneBadge[] {
  const { payload, derived, qaBand, companionRecordIds, evidenceMap, template } = params;

  return template.badges.map((b) => {
    const label = b.label ?? b.field;
    const zone = resolveBadgeZone(b.field);
    if (b.field === 'qa_band') {
      const val = qaBand && qaBand.trim() ? qaBand.trim() : 'not reported';
      return { id: `badge-${b.field}`, field: b.field, zone, label, value: val, status: val === 'not reported' ? 'N' : 'R', evidence: [] };
    }
    if (b.field === 'companion_record_ids') {
      const val = companionRecordIds.length > 0 ? companionRecordIds.map((id) => id.slice(-8)).join(', ') : 'None';
      return { id: `badge-${b.field}`, field: b.field, zone, label, value: val, status: companionRecordIds.length > 0 ? 'R' : 'ABSENT', evidence: [] };
    }
    if (b.field === 'footprint_status') {
      const fpVal = String(derived.footprint_status ?? 'NR');
      const fpEntry = payload.fields.physical_footprint;
      const fpEv = fpEntry && isStage4FieldItemList(fpEntry) && fpEntry.status === 'CODED'
        ? fpEntry.items.flatMap((it, i) => resolveEvidenceRefs(it.evidence_ids, evidenceMap, 'physical_footprint', i))
        : [];
      const isGhost = fpVal === (b.ghost_when ?? 'NR');
      return { id: `badge-${b.field}`, field: b.field, zone, label, value: isGhost ? 'not reported' : fpVal, status: isGhost ? 'N' : 'R', evidence: fpEv };
    }
    const entry = payload.fields[b.field];
    if (entry && isStage4FieldMeasurement(entry)) {
      const m = formatMeasurementBadge(entry, evidenceMap, b.field);
      return { id: `badge-${b.field}`, field: b.field, zone, label, value: m.value, status: m.status, evidence: m.evidence };
    }
    const code = getSingleCode(entry);
    const isGhost = b.ghost_when ? code === b.ghost_when : code === 'NR';
    return {
      id: `badge-${b.field}`,
      field: b.field,
      zone,
      label,
      value: isGhost ? 'not reported' : code,
      status: isGhost ? 'N' : 'R',
      evidence: getEntryEvidence(entry, evidenceMap, b.field),
    };
  });
}
