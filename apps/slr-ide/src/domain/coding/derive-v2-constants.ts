export function isNonEmptyString(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    val.trim().length > 0 &&
    val.trim() !== 'NR' &&
    val.trim() !== 'NA'
  );
}

export function isCodebookAtLeast220(versionStr?: string): boolean {
  if (!versionStr || typeof versionStr !== 'string' || !versionStr.trim()) {
    return false;
  }
  const clean = versionStr.trim().replace(/^v/i, '');
  const parts = clean.split('.');
  const major = parseInt(parts[0]!, 10);
  const minor = parseInt(parts[1] ?? '0', 10);
  if (isNaN(major) || isNaN(minor) || major < 1) return false;
  if (major > 2) return true;
  return major === 2 && minor >= 2;
}

export const RUNTIME_DIMENSIONS_V2: readonly string[] = [
  'LATENCY',
  'MEMORY',
  'ENERGY',
  'THERMAL',
  'NETWORK',
  'COMPUTE_UTIL',
];

export const V2_METRIC_TYPES: readonly string[] = [
  'LAT_STEP',
  'LAT_CYCLE',
  'LAT_E2E',
  'LAT_STARTUP',
  'MEM_RAM',
  'MEM_STORAGE',
  'EN_POWER',
  'EN_PER_OP',
  'EN_CURRENT',
  'EN_BATTERY',
  'TH_TEMP',
  'NET_DELAY',
  'NET_THROUGHPUT',
  'NET_RELIABILITY',
  'NET_JITTER',
  'CU_UTIL',
  'CU_FPGA_RES',
  'CU_OPS',
];

export const V2_EDGE_TIERS: ReadonlySet<string> = new Set([
  'MCU',
  'FPGA_SOC',
  'SBC',
  'EMBEDDED_OBC',
  'MOBILE',
  'ACCEL',
  'IPC_PLC',
]);

export const V2_DEFAULT_TIER_ORDER: readonly string[] = [
  'MCU',
  'FPGA_SOC',
  'SBC',
  'EMBEDDED_OBC',
  'MOBILE',
  'ACCEL',
  'IPC_PLC',
  'EDGE_SERVER',
  'RT_SIM',
  'CLOUD',
];

export function deriveAgriLabel(domainCodes: readonly string[]): string {
  if (domainCodes.includes('AGRI_CEA')) return 'Agricultural (CEA)';
  if (domainCodes.includes('AGRI_OTHER')) return 'Agricultural (Other)';
  return 'Non-Agricultural';
}

export interface HardwareUnitInfo {
  readonly unitId: string;
  readonly role: string;
  readonly tier: string;
}

export function buildHardwareMap(
  hardwareItems: readonly { unit_id?: string; role?: string; tier?: string }[]
): Map<string, HardwareUnitInfo> {
  const map = new Map<string, HardwareUnitInfo>();
  for (const it of hardwareItems) {
    const uid = String(it.unit_id ?? '').trim();
    if (uid) {
      map.set(uid, {
        unitId: uid,
        role: String(it.role ?? '').trim().toUpperCase(),
        tier: String(it.tier ?? '').trim().toUpperCase(),
      });
    }
  }
  return map;
}

export type RuntimeItemMReasonCode =
  | 'CHART_ONLY'
  | 'MISSING_VALUE'
  | 'MISSING_UNIT'
  | 'MISSING_LOCATION'
  | 'MEASURED_ON_HOST'
  | 'MEASURED_ON_SIMULATED'
  | 'MEASURED_ON_NR'
  | 'MEASURED_ON_NON_TARGET'
  | 'PHASE_TRAINING'
  | 'PHASE_NR'
  | 'PHASE_NON_RUNTIME'
  | 'METRIC_TYPE_LAT_STARTUP'
  | 'METRIC_TYPE_CU_FPGA_RES'
  | 'METRIC_TYPE_CU_OPS'
  | 'END_TO_END'
  | 'SCOPE_NR'
  | 'SCOPE_NON_EDGE'
  | 'DEVICE_REF_UNRESOLVED'
  | 'NOT_TWIN_HOST'
  | 'NOT_EDGE_TIER';

export interface RuntimeItemRmnResult {
  readonly rmn: 'R' | 'M';
  readonly reasons: readonly RuntimeItemMReasonCode[];
}

export interface RuntimeItemEvalInput {
  readonly value?: string;
  readonly unit?: string;
  readonly location?: string;
  readonly measured_on?: string;
  readonly phase?: string;
  readonly metric_type?: string;
  readonly metric_verbatim?: string;
  readonly dimension?: string;
  readonly scope?: string;
  readonly device_ref?: string;
}

const VALID_V2_SCOPES: ReadonlySet<string> = new Set(['MODEL', 'DEVICE', 'EDGE_LOOP']);

function collectCommonItemRmnReasons(
  item: RuntimeItemEvalInput,
  reasons: RuntimeItemMReasonCode[]
): void {
  const isChartOnly = /read\s+from\s+figure\s+only/i.test(String(item.metric_verbatim ?? ''));
  if (isChartOnly) {
    reasons.push('CHART_ONLY');
  } else if (!isNonEmptyString(item.value)) {
    reasons.push('MISSING_VALUE');
  }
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
}

export function evaluateRuntimeItemV2Rmn(
  item: RuntimeItemEvalInput,
  hwMap: Map<string, HardwareUnitInfo>
): RuntimeItemRmnResult {
  const reasons: RuntimeItemMReasonCode[] = [];
  collectCommonItemRmnReasons(item, reasons);

  const metricType = String(item.metric_type ?? '').trim().toUpperCase();
  if (metricType === 'LAT_STARTUP') reasons.push('METRIC_TYPE_LAT_STARTUP');
  else if (metricType === 'CU_FPGA_RES') reasons.push('METRIC_TYPE_CU_FPGA_RES');
  else if (metricType === 'CU_OPS') reasons.push('METRIC_TYPE_CU_OPS');

  const dimension = String(item.dimension ?? '').trim().toUpperCase();
  const scope = String(item.scope ?? '').trim().toUpperCase();
  if (!VALID_V2_SCOPES.has(scope) && dimension !== 'NETWORK') {
    if (scope === 'END_TO_END') reasons.push('END_TO_END');
    else if (scope === 'NR' || scope === '') reasons.push('SCOPE_NR');
    else reasons.push('SCOPE_NON_EDGE');
  }

  const devRef = String(item.device_ref ?? '').trim();
  const hw = hwMap.get(devRef);
  if (!hw) {
    reasons.push('DEVICE_REF_UNRESOLVED');
  } else {
    if (hw.role !== 'TWIN_HOST') reasons.push('NOT_TWIN_HOST');
    if (!V2_EDGE_TIERS.has(hw.tier)) reasons.push('NOT_EDGE_TIER');
  }

  return { rmn: reasons.length === 0 ? 'R' : 'M', reasons };
}

export function checkItemMeetsV2R(
  item: RuntimeItemEvalInput,
  hwMap: Map<string, HardwareUnitInfo>
): boolean {
  return evaluateRuntimeItemV2Rmn(item, hwMap).rmn === 'R';
}

export function computeDimensionStatus(
  runtimeItems: readonly {
    dimension?: string;
    value?: string;
    unit?: string;
    location?: string;
    measured_on?: string;
    phase?: string;
    metric_type?: string;
    scope?: string;
    device_ref?: string;
  }[],
  hwMap: Map<string, HardwareUnitInfo>,
  dim: string
): 'R' | 'M' | 'N' {
  const dimItems = runtimeItems.filter(
    (it) => String(it.dimension ?? '').trim().toUpperCase() === dim
  );
  if (dimItems.length === 0) return 'N';
  return dimItems.some((it) => checkItemMeetsV2R(it, hwMap)) ? 'R' : 'M';
}
