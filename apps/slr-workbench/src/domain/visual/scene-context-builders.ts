import {
  isStage4FieldItemList,
  type CodingDerivedVariables,
  type Stage4EvidenceItem,
  type Stage4ItemListItem,
  type Stage4Payload,
} from '@/domain/coding/types';
import { getEntryEvidence, getMultiCodes, getSingleCode, type SceneZone } from './scene-builders';
import { resolveEvidenceRefs, type EvidenceRef } from './scene-vitals';
import type { AnatomyTemplate } from './template-schema';

export interface SceneBarrierPin {
  readonly id: string;
  readonly code: string;
  readonly zone: SceneZone;
  readonly evidence: readonly EvidenceRef[];
}

export interface SceneResourceBudget {
  readonly id: string;
  readonly resource: string;
  readonly limitValue: string;
  readonly unit: string;
  readonly dimensionHint: string;
  readonly evidence: readonly EvidenceRef[];
}

export interface SceneFootprintItem {
  readonly id: string;
  readonly kind: string;
  readonly value: string;
  readonly unit: string;
  readonly deviceRef: string;
  readonly location: string;
  readonly evidence: readonly EvidenceRef[];
}

export interface SceneTwinContext {
  readonly twinLabel: string;
  readonly optimisation: readonly string[];
  readonly controlParadigm: string;
  readonly resourceBudgets: readonly SceneResourceBudget[];
  readonly barriers: readonly SceneBarrierPin[];
  readonly footprintItems: readonly SceneFootprintItem[];
  readonly coreTriadR: boolean;
  readonly accuracyOffTargetAfterOptimisation: boolean;
  readonly assetNatures: readonly string[];
  readonly testSetting: string;
  readonly domainLabels: readonly string[];
}

const PHYSICAL_BARRIERS = new Set(['SENSOR', 'THERMAL_ENV']);
const BRIDGE_BARRIERS = new Set(['NETWORK', 'INTEROP', 'SECURITY']);

function mapBarrierZone(code: string): SceneZone {
  if (PHYSICAL_BARRIERS.has(code)) return 'physical';
  if (BRIDGE_BARRIERS.has(code)) return 'bridge';
  return 'digital_edge';
}

function inferDimensionHint(resource: string): string {
  const low = resource.toLowerCase();
  if (/lat|cycle|time|delay|ms|us|hz/.test(low)) return 'LATENCY';
  if (/ram|sram|flash|mem|kb|mb|gb/.test(low)) return 'MEMORY';
  if (/power|watt|energy|batt|mah|mw/.test(low)) return 'ENERGY';
  if (/temp|therm/.test(low)) return 'THERMAL';
  if (/net|band|can|payload|mtu|rate/.test(low)) return 'NETWORK';
  return 'COMPUTE_UTIL';
}

export function buildSceneTwinContext(params: {
  readonly payload: Stage4Payload;
  readonly derived: CodingDerivedVariables;
  readonly evidenceMap: ReadonlyMap<string, Stage4EvidenceItem>;
  readonly template: AnatomyTemplate;
}): SceneTwinContext {
  const { payload, derived, evidenceMap, template } = params;
  const ctxCfg = template.context;

  const twinLabelField = ctxCfg?.twin_label_field ?? 'twin_label';
  const twinLabel = getSingleCode(payload.fields[twinLabelField]);

  const optField = ctxCfg?.optimisation_field ?? 'optimisation';
  const optimisation = getMultiCodes(payload.fields[optField]);

  const ctrlField = template.links.control_paradigm_field ?? 'control_paradigm';
  const controlParadigm = getSingleCode(payload.fields[ctrlField]);

  const testSetting = getSingleCode(payload.fields[ctxCfg?.test_setting_field ?? 'test_setting']);
  const domainLabels = getMultiCodes(payload.fields[template.asset.shape_by_multi.source]);

  const budgetField = template.vitals.resource_budget_source ?? 'resource_budget';
  const budgetEntry = payload.fields[budgetField];
  const budgetItems: readonly Stage4ItemListItem[] =
    budgetEntry && isStage4FieldItemList(budgetEntry) && budgetEntry.status === 'CODED' ? budgetEntry.items : [];
  const resourceBudgets: SceneResourceBudget[] = budgetItems.map((it, idx) => {
    const resource = String(it.resource ?? '').trim() || 'Resource';
    return {
      id: `budget-${idx + 1}`,
      resource,
      limitValue: String(it.limit_value ?? '').trim(),
      unit: String(it.unit ?? '').trim(),
      dimensionHint: inferDimensionHint(resource),
      evidence: resolveEvidenceRefs(it.evidence_ids, evidenceMap, budgetField, idx),
    };
  });

  const barrierField = ctxCfg?.barriers_field ?? 'barriers';
  const barrierEntry = payload.fields[barrierField];
  const barrierCodes = getMultiCodes(barrierEntry).filter((c) => c !== 'NR' && c !== 'NA');
  const barrierEv = getEntryEvidence(barrierEntry, evidenceMap, barrierField);
  const barriers: SceneBarrierPin[] = barrierCodes.map((code, idx) => ({
    id: `barrier-${code}-${idx}`,
    code,
    zone: mapBarrierZone(code),
    evidence: barrierEv,
  }));

  const fpField = ctxCfg?.footprint_source ?? 'physical_footprint';
  const fpEntry = payload.fields[fpField];
  const fpList: readonly Stage4ItemListItem[] =
    fpEntry && isStage4FieldItemList(fpEntry) && fpEntry.status === 'CODED' ? fpEntry.items : [];
  const footprintItems: SceneFootprintItem[] = fpList.map((it, idx) => ({
    id: `footprint-${idx + 1}`,
    kind: String(it.kind ?? '').trim().toUpperCase() || 'ENCLOSURE',
    value: String(it.value ?? '').trim(),
    unit: String(it.unit ?? '').trim(),
    deviceRef: String(it.device_ref ?? 'NR').trim() || 'NR',
    location: String(it.location ?? '').trim(),
    evidence: resolveEvidenceRefs(it.evidence_ids, evidenceMap, fpField, idx, it.location),
  }));

  const modEntry = payload.fields[template.models.source];
  const modItems: readonly Stage4ItemListItem[] =
    modEntry && isStage4FieldItemList(modEntry) && modEntry.status === 'CODED' ? modEntry.items : [];
  const natureField = template.models.asset_nature_field ?? 'asset_nature';
  const assetNatures = Array.from(
    new Set(
      modItems
        .map((m) => String(m[natureField] ?? '').trim().toUpperCase())
        .filter((v) => v && v !== 'NR' && v !== 'NA')
    )
  );

  return {
    twinLabel,
    optimisation,
    controlParadigm,
    resourceBudgets,
    barriers,
    footprintItems,
    coreTriadR: Boolean(derived.core_triad_R),
    accuracyOffTargetAfterOptimisation: Boolean(derived.accuracy_off_target_after_optimisation),
    assetNatures,
    testSetting,
    domainLabels,
  };
}
