import {
  isStage4FieldItemList,
  type CodingDerivedVariables,
  type RuntimeDimension,
  type RuntimeReportingStatus,
  type Stage4FieldEntry,
  type Stage4ItemListItem,
  type Stage4Payload,
} from './types';
import type { CodebookDef } from './validate';
import { isEdgeDtCodebook } from './generic-consistency-dsl';

export const HARDWARE_TIER_HIERARCHY: readonly string[] = [
  'MCU',
  'FPGA_SOC',
  'SBC',
  'MOBILE',
  'ACCEL',
  'IPC_PLC',
  'EDGE_SERVER',
  'RT_SIM',
  'CLOUD',
];

export const RUNTIME_DIMENSIONS: readonly RuntimeDimension[] = [
  'LATENCY',
  'MEMORY',
  'ENERGY',
  'THERMAL',
  'NETWORK',
  'COMPUTE_UTIL',
  'SIZE_MASS',
];

import {
  RUNTIME_DIMENSIONS_V2,
  V2_METRIC_TYPES,
  V2_EDGE_TIERS,
  V2_DEFAULT_TIER_ORDER,
  buildHardwareMap,
  deriveCodingVariablesV2,
  evaluateRuntimeItemV2Rmn,
  isCodebookAtLeast220,
  type RuntimeItemMReasonCode,
  type RuntimeItemRmnResult,
} from './derive-v2';

export {
  RUNTIME_DIMENSIONS_V2,
  V2_METRIC_TYPES,
  V2_EDGE_TIERS,
  V2_DEFAULT_TIER_ORDER,
  buildHardwareMap,
  deriveCodingVariablesV2,
  evaluateRuntimeItemV2Rmn,
  isCodebookAtLeast220,
  type RuntimeItemMReasonCode,
  type RuntimeItemRmnResult,
};

export function parseCodebookMajorVersion(versionStr?: string): number {
  if (!versionStr || typeof versionStr !== 'string' || !versionStr.trim()) {
    throw new Error(
      `Codebook version is missing or empty: "${versionStr}". Expected semver (e.g. 1.0.0 or 2.0.0-draft).`
    );
  }
  const trimmed = versionStr.trim().replace(/^v/i, '');
  const match = /^(\d+)/.exec(trimmed);
  if (!match || !match[1]) {
    throw new Error(
      `Unparseable codebook version: "${versionStr}". Expected semver (e.g. 1.0.0 or 2.0.0-draft).`
    );
  }
  const major = parseInt(match[1], 10);
  if (major === 1 || major === 2) {
    return major;
  }
  throw new Error(
    `Unsupported codebook major version: ${major} (from "${versionStr}"). Supported versions are 1.x and 2.x.`
  );
}

function isNonEmptyString(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    val.trim().length > 0 &&
    val.trim() !== 'NR' &&
    val.trim() !== 'NA'
  );
}

export function evaluateRuntimeItemV1Rmn(
  item: Stage4ItemListItem
): RuntimeItemRmnResult {
  const reasons: RuntimeItemMReasonCode[] = [];
  if (!isNonEmptyString(item.value)) reasons.push('MISSING_VALUE');
  if (!isNonEmptyString(item.unit)) reasons.push('MISSING_UNIT');
  if (!isNonEmptyString(item.location)) reasons.push('MISSING_LOCATION');

  const measuredOn = String(item.measured_on ?? '').trim().toUpperCase();
  if (measuredOn !== 'TARGET') {
    if (measuredOn === 'HOST') reasons.push('MEASURED_ON_HOST');
    else if (measuredOn === 'SIMULATED') reasons.push('MEASURED_ON_SIMULATED');
    else if (measuredOn === 'NR' || measuredOn === '') reasons.push('MEASURED_ON_NR');
    else reasons.push('MEASURED_ON_NON_TARGET');
  }

  const phase = String(item.phase ?? '').trim().toUpperCase();
  if (phase !== 'RUNTIME') {
    if (phase === 'TRAINING') reasons.push('PHASE_TRAINING');
    else if (phase === 'NR' || phase === '') reasons.push('PHASE_NR');
    else reasons.push('PHASE_NON_RUNTIME');
  }

  return { rmn: reasons.length === 0 ? 'R' : 'M', reasons };
}

export function deriveDimensionReportingStatus(
  dimension: RuntimeDimension,
  items: readonly Stage4ItemListItem[]
): RuntimeReportingStatus {
  const dimensionItems = items.filter(
    (item) => String(item.dimension ?? '').trim().toUpperCase() === dimension
  );
  if (dimensionItems.length === 0) {
    return 'N';
  }

  const hasFullRuntimeTargetMetric = dimensionItems.some(
    (item) => evaluateRuntimeItemV1Rmn(item).rmn === 'R'
  );

  return hasFullRuntimeTargetMetric ? 'R' : 'M';
}

export function deriveLowestTwinTier(
  hardwareItems: readonly Stage4ItemListItem[]
): string {
  const twinHosts = hardwareItems.filter(
    (item) => String(item.role ?? '').trim().toUpperCase() === 'TWIN_HOST'
  );
  if (twinHosts.length === 0) {
    return 'NR';
  }

  let bestIndex = Infinity;
  let bestTier = 'NR';

  for (const host of twinHosts) {
    const tier = String(host.tier ?? '').trim().toUpperCase();
    const idx = HARDWARE_TIER_HIERARCHY.indexOf(tier);
    if (idx !== -1 && idx < bestIndex) {
      bestIndex = idx;
      bestTier = tier;
    } else if (idx === -1 && bestIndex === Infinity) {
      bestTier = tier || 'NR';
    }
  }

  return bestTier;
}

export function deriveAgriLabel(domainCodes: readonly string[]): string {
  const normalized = domainCodes.map((c) => c.trim().toUpperCase());
  if (normalized.includes('AGRI_CEA')) {
    return 'Agricultural (CEA)';
  }
  if (normalized.includes('AGRI_OTHER')) {
    return 'Agricultural use case (non-CEA)';
  }
  return 'Non-agricultural';
}

function getFieldCodes(field?: Stage4FieldEntry): readonly string[] {
  if (!field) return [];
  if (isStage4FieldItemList(field)) {
    return [];
  }
  return field.codes ?? [];
}

export function deriveCodingVariables(
  payload: Stage4Payload,
  codebookOrVersion?: string | CodebookDef | { version?: string },
  codebook?: CodebookDef
): CodingDerivedVariables {
  let versionStr: string | undefined;
  let codebookDef: CodebookDef | undefined;

  if (typeof codebookOrVersion === 'string') {
    versionStr = codebookOrVersion;
    codebookDef = codebook;
  } else if (codebookOrVersion && typeof codebookOrVersion === 'object') {
    codebookDef = codebookOrVersion as CodebookDef;
    versionStr = (codebookOrVersion as { version?: string }).version;
  }

  if (codebookDef && !isEdgeDtCodebook(codebookDef)) {
    return {
      status_LATENCY: 'N',
      status_MEMORY: 'N',
      status_ENERGY: 'N',
      status_THERMAL: 'N',
      status_NETWORK: 'N',
      status_COMPUTE_UTIL: 'N',
      status_SIZE_MASS: 'N',
      lowest_twin_tier: 'NA',
      agri_label: 'N/A',
      full_footprint: false,
      hil_flag: false,
    };
  }

  const major = parseCodebookMajorVersion(versionStr);
  if (major === 2) {
    return deriveCodingVariablesV2(payload, codebookDef);
  }
  return deriveCodingVariablesV1(payload);
}

function deriveCodingVariablesV1(
  payload: Stage4Payload
): CodingDerivedVariables {
  const fields = payload.fields ?? {};

  const runtimeField = fields['runtime_measurements'];
  const runtimeItems: readonly Stage4ItemListItem[] =
    runtimeField &&
    isStage4FieldItemList(runtimeField) &&
    runtimeField.status === 'CODED'
      ? runtimeField.items
      : [];

  const hardwareField = fields['hardware_units'];
  const hardwareItems: readonly Stage4ItemListItem[] =
    hardwareField &&
    isStage4FieldItemList(hardwareField) &&
    hardwareField.status === 'CODED'
      ? hardwareField.items
      : [];

  const status_LATENCY = deriveDimensionReportingStatus('LATENCY', runtimeItems);
  const status_MEMORY = deriveDimensionReportingStatus('MEMORY', runtimeItems);
  const status_ENERGY = deriveDimensionReportingStatus('ENERGY', runtimeItems);
  const status_THERMAL = deriveDimensionReportingStatus('THERMAL', runtimeItems);
  const status_NETWORK = deriveDimensionReportingStatus('NETWORK', runtimeItems);
  const status_COMPUTE_UTIL = deriveDimensionReportingStatus(
    'COMPUTE_UTIL',
    runtimeItems
  );
  const status_SIZE_MASS = deriveDimensionReportingStatus(
    'SIZE_MASS',
    runtimeItems
  );

  const lowest_twin_tier = deriveLowestTwinTier(hardwareItems);
  const agri_label = deriveAgriLabel(getFieldCodes(fields['domain']));

  const full_footprint =
    status_LATENCY === 'R' && status_MEMORY === 'R' && status_ENERGY === 'R';

  const twinTypeCodes = getFieldCodes(fields['physical_twin_type']);
  const testSettingCodes = getFieldCodes(fields['test_setting']);
  const hil_flag =
    twinTypeCodes.includes('EMULATED') || testSettingCodes.includes('HIL');

  return {
    status_LATENCY,
    status_MEMORY,
    status_ENERGY,
    status_THERMAL,
    status_NETWORK,
    status_COMPUTE_UTIL,
    status_SIZE_MASS,
    lowest_twin_tier,
    agri_label,
    full_footprint,
    hil_flag,
  };
}
