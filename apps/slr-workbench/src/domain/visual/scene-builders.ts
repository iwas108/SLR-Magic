import {
  isStage4FieldItemList,
  isStage4FieldMeasurement,
  type CodingDerivedVariables,
  type Stage4EvidenceItem,
  type Stage4FieldEntry,
  type Stage4ItemListItem,
  type Stage4Payload,
} from '@/domain/coding/types';
import type { AnatomyTemplate } from './template-schema';
import {
  resolveEvidenceRefs,
  type EvidenceRef,
  type SceneStatus,
} from './scene-vitals';

export type NodeStyle = 'solid' | 'wireframe' | 'split' | 'scaled' | 'ghost';
export type SceneZone = 'physical' | 'bridge' | 'digital_edge' | 'digital_outer';

export interface SceneProtocolLayerGroup {
  readonly layer: string;
  readonly names: readonly string[];
}

export interface SceneNode {
  readonly id: string;
  readonly kind: 'asset' | 'device' | 'model' | 'cloud' | 'fog' | 'person';
  readonly zone: SceneZone;
  readonly shape: string;
  readonly style: NodeStyle;
  readonly label: string;
  readonly sublabel?: string;
  readonly role?: string;
  readonly tier?: string;
  readonly band?: 'inner' | 'outer';
  readonly dimmed?: boolean;
  readonly highlighted?: boolean;
  readonly hasUpdateLoop?: boolean;
  readonly updateMode?: string;
  readonly specVerbatim?: string;
  readonly costVerbatim?: string;
  readonly modelHost?: string;
  readonly accuracyReporting?: string;
  readonly accuracyMetricVerbatim?: string;
  readonly assetNature?: string;
  readonly domainLabels?: readonly string[];
  readonly parentId?: string;
  readonly status: SceneStatus;
  readonly evidence: readonly EvidenceRef[];
}

export interface SceneLink {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly zone: SceneZone;
  readonly kind: 'data' | 'actuation' | 'advisory' | 'training';
  readonly label?: string;
  readonly protocolLayers?: readonly SceneProtocolLayerGroup[];
  readonly controlParadigm?: string;
  readonly animated: boolean;
  readonly dashed?: boolean;
  readonly status: SceneStatus;
  readonly evidence: readonly EvidenceRef[];
}

export interface SceneBadge {
  readonly id: string;
  readonly field: string;
  readonly zone: SceneZone;
  readonly label: string;
  readonly value: string;
  readonly status: SceneStatus;
  readonly evidence: readonly EvidenceRef[];
}

export function getSingleCode(entry: Stage4FieldEntry | undefined): string {
  if (!entry || isStage4FieldItemList(entry) || isStage4FieldMeasurement(entry)) return 'NR';
  const code = entry.codes?.[0];
  return code && code.trim() ? code.trim().toUpperCase() : 'NR';
}

export function getMultiCodes(entry: Stage4FieldEntry | undefined): readonly string[] {
  if (!entry || isStage4FieldItemList(entry) || isStage4FieldMeasurement(entry)) return [];
  return (entry.codes ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean);
}

export function getEntryEvidence(
  entry: Stage4FieldEntry | undefined,
  evidenceMap: ReadonlyMap<string, Stage4EvidenceItem>,
  fieldId: string
): EvidenceRef[] {
  if (!entry || isStage4FieldItemList(entry)) return [];
  const loc = isStage4FieldMeasurement(entry) ? entry.location : undefined;
  return resolveEvidenceRefs(entry.evidence_ids, evidenceMap, fieldId, undefined, loc);
}

export function buildAssetNodes(params: {
  readonly payload: Stage4Payload;
  readonly derived: CodingDerivedVariables;
  readonly hwItems: readonly Stage4ItemListItem[];
  readonly evidenceMap: ReadonlyMap<string, Stage4EvidenceItem>;
  readonly template: AnatomyTemplate;
}): SceneNode[] {
  const { payload, derived, hwItems, evidenceMap, template } = params;
  const twinEntry = payload.fields[template.asset.source];
  const twinCode = getSingleCode(twinEntry);
  const style: NodeStyle = template.asset.style_by[twinCode] ?? 'ghost';

  const domEntry = payload.fields[template.asset.shape_by_multi.source];
  const domCodes = getMultiCodes(domEntry);
  let shape = template.asset.shape_by_multi.fallback;
  for (const prio of template.asset.shape_by_multi.priority) {
    if (domCodes.includes(prio)) {
      shape = template.asset.shape_by_multi.map[prio] ?? template.asset.shape_by_multi.fallback;
      break;
    }
  }

  const assetStatus: SceneStatus = twinCode === 'NR' ? 'N' : 'R';
  const domainText = domCodes.length > 0 ? domCodes.join(', ') : 'domain not reported';
  const assetEvidence = [
    ...getEntryEvidence(twinEntry, evidenceMap, template.asset.source),
    ...getEntryEvidence(domEntry, evidenceMap, template.asset.shape_by_multi.source),
  ];

  const nodes: SceneNode[] = [
    {
      id: 'asset-main',
      kind: 'asset',
      zone: 'physical',
      shape,
      style,
      label: twinCode === 'NR' ? `Asset: not reported (${domainText})` : `Asset (${domainText})`,
      domainLabels: domCodes,
      status: assetStatus,
      evidence: assetEvidence,
    },
  ];

  for (const att of template.asset.attachments) {
    const matches = Object.entries(att.when).every(([k, expected]) => Boolean(derived[k]) === expected);
    const hasDedupeUnit = att.dedupe_with_device_role
      ? hwItems.some((h) => String(h.role ?? '').trim().toUpperCase() === att.dedupe_with_device_role)
      : false;
    if (matches && !hasDedupeUnit) {
      nodes.push({
        id: 'asset-hil-rack', kind: att.node.kind, zone: 'physical', shape: att.node.shape,
        style: 'wireframe', label: att.node.label, role: att.dedupe_with_device_role,
        parentId: 'asset-main', status: 'R',
        evidence: getEntryEvidence(twinEntry, evidenceMap, template.asset.source),
      });
    }
  }
  return nodes;
}

export function buildDeviceNodes(params: {
  readonly hwItems: readonly Stage4ItemListItem[];
  readonly evidenceMap: ReadonlyMap<string, Stage4EvidenceItem>;
  readonly template: AnatomyTemplate;
}): { readonly nodes: SceneNode[]; readonly deviceIdSet: Set<string>; readonly hostId: string } {
  const { hwItems, evidenceMap, template } = params;
  const dimSet = new Set(template.devices.dim_roles);
  const outerSet = new Set(template.devices.outer_band_tiers);
  const deviceIdSet = new Set<string>();
  const nodes: SceneNode[] = [];

  for (let i = 0; i < hwItems.length; i++) {
    const item = hwItems[i]!;
    const uid = String(item[template.devices.key] ?? '').trim() || `H${i + 1}`;
    deviceIdSet.add(uid);
    const role = String(item[template.devices.role_field] ?? 'NR').trim().toUpperCase();
    const tier = String(item[template.devices.shape_by] ?? 'NR').trim().toUpperCase();
    const rawLabel = String(item[template.devices.label] ?? '').trim();
    const isNr = role === 'NR' || tier === 'NR';
    const isPlantEmulator = role === 'PLANT_EMULATOR';
    const isOuter = !isPlantEmulator && outerSet.has(tier);
    const zone: SceneZone = isPlantEmulator || role === 'SENSING' ? 'physical' : isOuter ? 'digital_outer' : 'digital_edge';
    const specVerbatim = String(item[template.devices.spec_field ?? 'spec_verbatim'] ?? '').trim() || undefined;
    const costVerbatim = String(item[template.devices.cost_field ?? 'cost_verbatim'] ?? '').trim() || undefined;

    nodes.push({
      id: `device-${uid}`, kind: 'device', zone, shape: tier,
      style: isNr && template.devices.ghost_on_nr ? 'ghost' : 'solid',
      label: rawLabel && rawLabel !== 'NR' ? rawLabel : `${uid} (${tier === 'NR' ? 'tier not reported' : tier})`,
      role, tier, band: isOuter ? 'outer' : 'inner',
      highlighted: role === template.devices.highlight.role, dimmed: dimSet.has(role),
      ...(specVerbatim ? { specVerbatim } : {}), ...(costVerbatim ? { costVerbatim } : {}),
      ...(isPlantEmulator ? { parentId: 'asset-main' } : {}),
      status: isNr ? 'N' : 'R',
      evidence: resolveEvidenceRefs(item.evidence_ids, evidenceMap, template.devices.source, i),
    });
  }

  const hostNode = nodes.find((n) => n.role === template.devices.highlight.role);
  if (!hostNode) {
    nodes.push({
      id: 'host-unassigned', kind: 'device', zone: 'digital_edge', shape: 'NR', style: 'ghost',
      label: 'Twin host: not reported', role: template.devices.highlight.role, band: 'inner', status: 'N', evidence: [],
    });
  }
  return { nodes, deviceIdSet, hostId: hostNode?.id ?? 'host-unassigned' };
}

export function buildModelNodes(params: {
  readonly modelItems: readonly Stage4ItemListItem[];
  readonly deviceIdSet: ReadonlySet<string>;
  readonly evidenceMap: ReadonlyMap<string, Stage4EvidenceItem>;
  readonly template: AnatomyTemplate;
}): { readonly nodes: SceneNode[]; readonly hasDeployedOrSupportingModel: boolean } {
  const { modelItems, deviceIdSet, evidenceMap, template } = params;
  const omitSet = new Set(template.models.omit_roles);
  const dimSet = new Set(template.models.dim_roles);
  const nodes: SceneNode[] = [];
  let needsUnassignedSocket = false;
  let visibleCount = 0;

  for (let i = 0; i < modelItems.length; i++) {
    const item = modelItems[i]!;
    const role = String(item[template.models.role_field] ?? 'DEPLOYED').trim().toUpperCase();
    if (omitSet.has(role)) continue;
    visibleCount += 1;

    const devRef = String(item[template.models.attach_to] ?? '').trim();
    const resolved = devRef && devRef !== 'NR' && deviceIdSet.has(devRef);
    if (!resolved) needsUnassignedSocket = true;

    const func = String(item[template.models.glyph_by] ?? 'OTHER').trim().toUpperCase();
    const family = String(item[template.models.sublabel] ?? '').trim();
    const name = String(item[template.models.label] ?? '').trim() || `Model ${i + 1}`;
    const updateMode = String(item.model_update ?? 'NR').trim().toUpperCase();
    const hasLoop = updateMode === template.models.marker_when.model_update;
    const modelHost = String(item[template.models.host_field ?? 'host'] ?? '').trim().toUpperCase() || undefined;
    const accuracyReporting = String(item[template.models.accuracy_field ?? 'accuracy_reporting'] ?? '').trim().toUpperCase() || undefined;
    const accuracyMetricVerbatim = String(item[template.models.accuracy_metric_field ?? 'accuracy_metric_verbatim'] ?? '').trim() || undefined;
    const assetNature = String(item[template.models.asset_nature_field ?? 'asset_nature'] ?? '').trim().toUpperCase() || undefined;

    nodes.push({
      id: `model-${i + 1}`,
      kind: 'model',
      zone: 'digital_edge',
      shape: func,
      style: resolved ? 'solid' : 'ghost',
      label: name,
      sublabel: family || undefined,
      role,
      dimmed: dimSet.has(role),
      hasUpdateLoop: hasLoop,
      updateMode,
      ...(modelHost ? { modelHost } : {}),
      ...(accuracyReporting ? { accuracyReporting } : {}),
      ...(accuracyMetricVerbatim ? { accuracyMetricVerbatim } : {}),
      ...(assetNature ? { assetNature } : {}),
      parentId: resolved ? `device-${devRef}` : 'device-unassigned',
      status: resolved ? 'R' : 'M',
      evidence: resolveEvidenceRefs(item.evidence_ids, evidenceMap, template.models.source, i),
    });
  }

  if (needsUnassignedSocket) {
    nodes.push({
      id: 'device-unassigned',
      kind: 'device',
      zone: 'digital_edge',
      shape: 'NR',
      style: 'ghost',
      label: template.models.unassigned_label,
      band: 'inner',
      status: 'N',
      evidence: [],
    });
  }

  return { nodes, hasDeployedOrSupportingModel: visibleCount > 0 };
}
