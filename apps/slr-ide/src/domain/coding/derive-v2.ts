import {
  isStage4FieldItemList,
  type CodingDerivedVariables,
  type RuntimeReportingStatus,
  type Stage4FieldEntry,
  type Stage4ItemListItem,
  type Stage4Payload,
} from './types';
import type { CodebookDef } from './validate';
import {
  isNonEmptyString,
  isCodebookAtLeast220,
  RUNTIME_DIMENSIONS_V2,
  V2_METRIC_TYPES,
  V2_EDGE_TIERS,
  V2_DEFAULT_TIER_ORDER,
  deriveAgriLabel,
  type HardwareUnitInfo,
  type RuntimeItemMReasonCode,
  type RuntimeItemRmnResult,
  buildHardwareMap,
  checkItemMeetsV2R,
  computeDimensionStatus,
  evaluateRuntimeItemV2Rmn,
} from './derive-v2-constants';

export {
  isNonEmptyString,
  isCodebookAtLeast220,
  RUNTIME_DIMENSIONS_V2,
  V2_METRIC_TYPES,
  V2_EDGE_TIERS,
  V2_DEFAULT_TIER_ORDER,
  buildHardwareMap,
  evaluateRuntimeItemV2Rmn,
  type RuntimeItemMReasonCode,
  type RuntimeItemRmnResult,
};

function getFieldCodes(field?: Stage4FieldEntry): readonly string[] {
  if (!field) return [];
  if (isStage4FieldItemList(field)) return [];
  return field.codes ?? [];
}

function deriveModelVariablesV2(
  modelItems: readonly Stage4ItemListItem[],
  hwMap: Map<string, HardwareUnitInfo>,
  optCodes: readonly string[],
  codebook?: CodebookDef
): {
  readonly edge_functions: readonly string[] | 'NR';
  readonly edge_model_families: readonly string[] | 'NR';
  readonly updated_on_edge: boolean | 'NR';
  readonly function: readonly string[] | 'NR';
  readonly model_update: readonly string[] | 'NR';
  readonly accuracy_on_edge_level: 'ON_TARGET' | 'OFF_TARGET_ONLY' | 'NR' | 'NA';
  readonly accuracy_off_target_after_optimisation: boolean | 'NR';
} {
  const is200 =
    codebook?.version === '2.0.0' ||
    (codebook?.version?.startsWith('2.0') ?? false) ||
    (!codebook?.version && modelItems.length > 0 && modelItems.every((m) => m.function === undefined));

  if (is200) {
    return {
      edge_functions: 'NR',
      edge_model_families: 'NR',
      updated_on_edge: 'NR',
      function: 'NR',
      model_update: 'NR',
      accuracy_on_edge_level: 'NR',
      accuracy_off_target_after_optimisation: 'NR',
    };
  }

  const isEdgeDeployed = (m: Stage4ItemListItem): boolean => {
    if (m.role !== 'DEPLOYED') return false;
    if (isNonEmptyString(m.device_ref)) {
      const hw = hwMap.get(m.device_ref.trim());
      if (!hw || hw.role !== 'TWIN_HOST') return false;
      return V2_EDGE_TIERS.has(hw.tier);
    }
    return m.host === 'EDGE';
  };
  const edgeDeployed = modelItems.filter(isEdgeDeployed);

  const getCleanCodes = (items: readonly Stage4ItemListItem[], key: string) =>
    Array.from(
      new Set(
        items
          .map((m) => String(m[key] ?? '').trim().toUpperCase())
          .filter((v) => v && v !== 'NR' && v !== 'NA')
      )
    ).sort();

  const isDeployedModelUpdatedOnEdge = (m: Stage4ItemListItem): boolean => {
    if (m.role !== 'DEPLOYED') return false;
    return m.model_update === 'UPDATED_ON_EDGE';
  };
  const updated_on_edge = modelItems.some(isDeployedModelUpdatedOnEdge);

  const isBelow220 =
    codebook?.version === '2.1.0' ||
    (codebook?.version?.startsWith('2.1') ?? false) ||
    (!codebook?.version && modelItems.length > 0 && modelItems.every((m) => m.accuracy_reporting === undefined));

  let accuracy_on_edge_level: 'ON_TARGET' | 'OFF_TARGET_ONLY' | 'NR' | 'NA' = 'NA';
  let accuracy_off_target_after_optimisation: boolean | 'NR' = false;

  if (isBelow220) {
    accuracy_on_edge_level = 'NR';
    accuracy_off_target_after_optimisation = 'NR';
  } else if (edgeDeployed.length === 0) {
    accuracy_on_edge_level = 'NA';
    accuracy_off_target_after_optimisation = false;
  } else {
    const accReportingCodes = edgeDeployed.map((m) =>
      String(m.accuracy_reporting ?? '').trim().toUpperCase()
    );
    if (accReportingCodes.includes('ON_TARGET')) {
      accuracy_on_edge_level = 'ON_TARGET';
    } else if (accReportingCodes.includes('OFF_TARGET_ONLY')) {
      accuracy_on_edge_level = 'OFF_TARGET_ONLY';
    } else {
      accuracy_on_edge_level = 'NR';
    }

    const hasOptimisation = optCodes.some(
      (c) => c !== 'NONE' && c !== 'NR' && c !== 'NA' && c.trim().length > 0
    );
    accuracy_off_target_after_optimisation =
      accuracy_on_edge_level === 'OFF_TARGET_ONLY' && hasOptimisation;
  }

  return {
    edge_functions: getCleanCodes(edgeDeployed, 'function'),
    edge_model_families: getCleanCodes(edgeDeployed, 'family'),
    updated_on_edge,
    function: getCleanCodes(modelItems, 'function'),
    model_update: getCleanCodes(modelItems, 'model_update'),
    accuracy_on_edge_level,
    accuracy_off_target_after_optimisation,
  };
}

export function deriveCodingVariablesV2(
  payload: Stage4Payload,
  codebook?: CodebookDef
): CodingDerivedVariables {
  const fields = payload.fields ?? {};
  const getItems = (id: string): readonly Stage4ItemListItem[] => {
    const f = fields[id];
    return f && isStage4FieldItemList(f) && f.status === 'CODED' ? f.items : [];
  };
  const runtimeItems = getItems('runtime_measurements');
  const hardwareItems = getItems('hardware_units');
  const footprintItems = getItems('physical_footprint');
  const modelItems = getItems('models');

  const hwMap = buildHardwareMap(hardwareItems);

  // Status per metric_type
  const metricTypeStatuses: Record<string, RuntimeReportingStatus> = {};
  for (const mt of V2_METRIC_TYPES) {
    const items = runtimeItems.filter(
      (it) => String(it.metric_type ?? '').trim().toUpperCase() === mt
    );
    metricTypeStatuses[`status_${mt}`] =
      items.length === 0 ? 'N' : items.some((it) => checkItemMeetsV2R(it, hwMap)) ? 'R' : 'M';
  }

  // Tier order from codebook or default
  const hwFieldDef = codebook?.fields.find((f) => f.id === 'hardware_units');
  const tierOrder: readonly string[] =
    hwFieldDef?.tier_order_low_to_high && Array.isArray(hwFieldDef.tier_order_low_to_high)
      ? hwFieldDef.tier_order_low_to_high
      : V2_DEFAULT_TIER_ORDER;

  // lowest_edge_twin_tier
  const edgeTwinHosts = Array.from(hwMap.values()).filter(
    (h) => h.role === 'TWIN_HOST' && V2_EDGE_TIERS.has(h.tier)
  );
  let lowest_edge_twin_tier = 'NR';
  let bestIdx = Infinity;
  for (const host of edgeTwinHosts) {
    const idx = tierOrder.indexOf(host.tier);
    if (idx !== -1 && idx < bestIdx) {
      bestIdx = idx;
      lowest_edge_twin_tier = host.tier;
    }
  }

  // off_edge_twin_host
  const offEdgeTiers = new Set(['EDGE_SERVER', 'RT_SIM', 'CLOUD']);
  const off_edge_twin_host = Array.from(hwMap.values()).some(
    (h) => h.role === 'TWIN_HOST' && offEdgeTiers.has(h.tier)
  );

  // footprint_status
  let footprint_status: 'SIZE_MASS' | 'ENCLOSURE_ONLY' | 'NR' = 'NR';
  if (footprintItems.length > 0) {
    const hasSizeOrMass = footprintItems.some((it) => {
      const k = String(it.kind ?? '').trim().toUpperCase();
      return (
        (k === 'SIZE' || k === 'MASS') &&
        isNonEmptyString(it.value) &&
        isNonEmptyString(it.unit)
      );
    });
    footprint_status = hasSizeOrMass ? 'SIZE_MASS' : 'ENCLOSURE_ONLY';
  }

  // agri_label
  const agri_label = deriveAgriLabel(getFieldCodes(fields['domain']));

  // Status per dimension
  const status_LATENCY = computeDimensionStatus(runtimeItems, hwMap, 'LATENCY');
  const status_MEMORY = computeDimensionStatus(runtimeItems, hwMap, 'MEMORY');
  const status_ENERGY = computeDimensionStatus(runtimeItems, hwMap, 'ENERGY');
  const status_THERMAL = computeDimensionStatus(runtimeItems, hwMap, 'THERMAL');
  const status_NETWORK = computeDimensionStatus(runtimeItems, hwMap, 'NETWORK');
  const status_COMPUTE_UTIL = computeDimensionStatus(runtimeItems, hwMap, 'COMPUTE_UTIL');
  const core_triad_R = status_LATENCY === 'R' && status_MEMORY === 'R' && status_ENERGY === 'R';

  // hil_flag & partial_emulation_flag
  const twinTypeCodes = getFieldCodes(fields['physical_twin_type']);
  const testSettingCodes = getFieldCodes(fields['test_setting']);
  const hil_flag = twinTypeCodes.includes('EMULATED') || testSettingCodes.includes('HIL');
  const partial_emulation_flag = twinTypeCodes.includes('PARTLY_EMULATED');

  // Review flags
  let TARGET_NOT_EDGE_TWIN_HOST = false;
  for (const it of runtimeItems) {
    if (String(it.measured_on ?? '').trim().toUpperCase() === 'TARGET') {
      const hw = hwMap.get(String(it.device_ref ?? '').trim());
      if (!hw || hw.role !== 'TWIN_HOST' || !V2_EDGE_TIERS.has(hw.tier)) {
        TARGET_NOT_EDGE_TWIN_HOST = true;
        break;
      }
    }
  }

  const allStatuses = [status_LATENCY, status_MEMORY, status_ENERGY, status_THERMAL, status_NETWORK, status_COMPUTE_UTIL];
  const NO_R_DESPITE_EC6 = !allStatuses.includes('R');
  const optCodes = getFieldCodes(fields['optimisation']);
  const modelDerived = deriveModelVariablesV2(modelItems, hwMap, optCodes, codebook);

  return {
    status_LATENCY,
    status_MEMORY,
    status_ENERGY,
    status_THERMAL,
    status_NETWORK,
    status_COMPUTE_UTIL,
    status_SIZE_MASS: 'N',
    lowest_twin_tier: lowest_edge_twin_tier,
    lowest_edge_twin_tier,
    off_edge_twin_host,
    footprint_status,
    agri_label,
    core_triad_R,
    hil_flag,
    partial_emulation_flag,
    TARGET_NOT_EDGE_TWIN_HOST,
    NO_R_DESPITE_EC6,
    ...metricTypeStatuses,
    ...modelDerived,
  };
}
