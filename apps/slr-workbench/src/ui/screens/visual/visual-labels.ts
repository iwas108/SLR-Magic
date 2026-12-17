import type { CoderType } from '@/domain/coding/types';
import type { AnatomyFilterChip, AnatomyFilterState } from '@/domain/visual/scene-filters';
import type { SceneStatus } from '@/domain/visual/scene-vitals';
import { ENUM_DISPLAY_LABELS } from '@/ui/lib/enum-labels';

const VISUAL_EXTRA_LABELS: Readonly<Record<string, string>> = {
  // Dimensions
  LATENCY: 'Latency',
  MEMORY: 'Memory',
  ENERGY: 'Energy and power',
  THERMAL: 'Thermal',
  NETWORK: 'Network',
  COMPUTE_UTIL: 'Compute utilisation',
  // Zones
  physical: 'Physical asset',
  bridge: 'Sync bridge',
  digital_edge: 'Digital twin (edge)',
  digital_outer: 'Digital twin (outer)',
  // Tiers & hardware
  CLOUD: 'Cloud server',
  TWIN_HOST: 'Twin host',
  SENSING: 'Sensing',
  GATEWAY: 'Gateway',
  PLANT_EMULATOR: 'Plant emulator',
  TRAINING_ONLY: 'Training only',
  // Model families, hosts & updates
  PHYSICS: 'Physics-based',
  NN_MLP: 'Neural network (MLP)',
  NN_CNN: 'Neural network (CNN)',
  NN_RNN: 'Neural network (RNN/LSTM)',
  NN_TRANSFORMER: 'Neural network (Transformer)',
  NN_OTHER: 'Neural network (other)',
  ESTIMATOR: 'State estimator',
  HYBRID: 'Hybrid physics + ML',
  ROM: 'Reduced-order model',
  CLASSICAL_ML: 'Classical machine learning',
  RL_POLICY: 'Reinforcement learning policy',
  UPDATED_ON_EDGE: 'Updated on edge',
  UPDATED_OFF_EDGE: 'Updated off-edge',
  STATIC: 'Static (not updated)',
  ON_TARGET: 'On-target accuracy',
  OFF_TARGET_ONLY: 'Off-target accuracy only',
  EDGE: 'Edge device',
  FOG: 'Local PC / gateway / server',
  PHYSICAL: 'Physical / technical asset',
  BIOLOGICAL: 'Biological asset',
  // Twin framing & context
  twin_label: 'Twin framing',
  control_paradigm: 'Control paradigm',
  optimisation: 'Optimisation',
  barriers: 'Barriers',
  // Runtime M-downgrade reason codes
  CHART_ONLY: 'Chart / figure only',
  MISSING_VALUE: 'Missing numeric value',
  MISSING_UNIT: 'Missing unit',
  MISSING_LOCATION: 'Missing location',
  MEASURED_ON_HOST: 'Measured on host / desktop',
  MEASURED_ON_SIMULATED: 'Simulated / estimated',
  MEASURED_ON_NR: 'Measurement device not reported',
  MEASURED_ON_NON_TARGET: 'Not measured on target edge device',
  PHASE_TRAINING: 'Measured during training phase',
  PHASE_NR: 'Measurement phase not reported',
  PHASE_NON_RUNTIME: 'Not measured at runtime',
  METRIC_TYPE_LAT_STARTUP: 'Startup latency (not cycle time)',
  METRIC_TYPE_CU_FPGA_RES: 'Static FPGA resource utilisation',
  METRIC_TYPE_CU_OPS: 'Static operation / parameter count',
  SCOPE_NR: 'Measurement scope not reported',
  SCOPE_NON_EDGE: 'Non-edge scope',
  DEVICE_REF_UNRESOLVED: 'Device reference unresolved',
  NOT_TWIN_HOST: 'Device is not a twin host',
  NOT_EDGE_TIER: 'Device is not an edge tier',
  // Data models
  ONTOLOGY: 'Ontology / knowledge graph',
  AAS: 'Asset Administration Shell',
  OPCUA_IM: 'OPC UA information model',
  TEXT_SCHEMA: 'Defined textual schema',
  BINARY_SCHEMA: 'Binary serialisation schema',
  RAW: 'Raw / ad hoc structs',
  // Control paradigms
  PID: 'PID / classical feedback',
  MPC: 'Model predictive control',
  RL: 'Reinforcement learning',
  RULE: 'Rule-based / thresholds / fuzzy',
  STATE_FB: 'State feedback / LQR',
  SMC: 'Sliding mode / robust nonlinear',
  // Optimisations
  QUANT: 'Quantisation',
  PRUNE: 'Pruning / sparsity',
  DISTIL: 'Knowledge distillation',
  COMPILER: 'Edge compiler / runtime',
  LIGHT_ARCH: 'Lightweight architecture',
  MODEL_REDUCTION: 'Model-order reduction',
  OFFLOAD: 'Computation offloading',
  // Barriers
  COMPUTE: 'Compute / memory limits',
  THERMAL_ENV: 'Thermal / environmental stress',
  COST: 'Cost',
  INTEROP: 'Interoperability',
  SENSOR: 'Sensor degradation / data quality',
  MODEL_DRIFT: 'Model drift / generalisation',
  SECURITY: 'Security / privacy',
  // Measurement & footprint enums
  SIZE: 'Dimensions',
  MASS: 'Mass',
  ENCLOSURE: 'Enclosure only',
  NOT_STATED: 'Single value',
  MEAN: 'Mean',
  MEDIAN: 'Median',
  MAX: 'Maximum',
  MIN: 'Minimum',
  PERCENTILE: 'Percentile',
  RANGE: 'Range',
  UPPER_BOUND: 'Upper bound',
  MODEL: 'Twin model only',
  DEVICE: 'Whole edge device',
  EDGE_LOOP: 'Edge loop',
  END_TO_END: 'End-to-end',
  // Protocol layers & link kinds
  LINK: 'Link layer',
  TRANSPORT: 'Transport layer',
  APPLICATION: 'Application layer',
  UNSPECIFIED: 'Unspecified layer',
  data: 'Telemetry / data link',
  advisory: 'Advisory link',
  training: 'Off-edge update link',
  // Topology & actuation
  EDGE_ONLY: 'Edge only',
  FOG_CENTRED: 'Fog-centred',
  EDGE_FOG: 'Edge and fog',
  EDGE_CLOUD: 'Edge and cloud',
  AUTO: 'Automated closed loop',
  ADVISORY: 'Advisory to human',
  HUMAN: 'Human in the loop',
  // Domains & physical twin
  AGRI_CEA: 'Controlled-environment agriculture',
  AGRI_FIELD: 'Open-field agriculture',
  AGRI_LIVESTOCK: 'Livestock agriculture',
  AGRI_OTHER: 'Agricultural (other)',
  OTHER: 'Other',
  // Parts & badge fields
  asset: 'Physical asset',
  twin_host: 'Twin host',
  models: 'Models',
  topology: 'Topology',
  actuation: 'Actuation',
  power_source: 'Power source',
  footprint_status: 'Physical footprint',
  data_model: 'Data model',
  test_setting: 'Test setting',
  trial_duration: 'Trial duration',
  qa_band: 'Quality band',
  companion_record_ids: 'Companion report (D23)',
  // Styles & node kinds
  solid: 'Coded (solid)',
  wireframe: 'Wireframe (emulated)',
  split: 'Split (partly emulated / mixed)',
  scaled: 'Scaled testbed',
  ghost: 'Not reported (ghost)',
  node: 'Component',
  link: 'Connection',
  ring: 'Vital ring',
  badge: 'Context attribute',
  barrier: 'Deployment barrier',
  context: 'Context marker',
  device: 'Hardware unit',
  model: 'Model',
  cloud: 'Outer compute',
  fog: 'Fog compute',
  person: 'Human operator',
  // QA bands
  HIGH: 'High',
  MODERATE: 'Moderate',
  LOW: 'Low',
};

const BARRIER_SPECIFIC_LABELS: Readonly<Record<string, string>> = {
  NETWORK: 'Network latency / loss / bandwidth',
  ENERGY: 'Energy / power limits',
};

const DOMAIN_SPECIFIC_LABELS: Readonly<Record<string, string>> = {
  ENERGY: 'Energy and power systems',
  OTHER: 'Other domain',
};

function humanizeFallback(raw: string): string {
  const cleaned = raw.replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return 'Not specified';
  const lower = cleaned.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function formatVisualLabel(raw: string | null | undefined): string {
  if (!raw) return 'Not specified';
  const trimmed = raw.trim();
  if (!trimmed) return 'Not specified';
  return VISUAL_EXTRA_LABELS[trimmed] ?? ENUM_DISPLAY_LABELS[trimmed] ?? humanizeFallback(trimmed);
}

const VERBATIM_BADGE_FIELDS = new Set(['trial_duration', 'companion_record_ids']);

export function formatBadgeValue(field: string, value: string | null | undefined, status?: SceneStatus): string {
  if (status === 'N') return 'not reported';
  if (!value || !value.trim()) return 'Not specified';
  if (VERBATIM_BADGE_FIELDS.has(field)) return value.trim();
  return formatVisualLabel(value);
}

export function formatDomainLabel(code: string | null | undefined): string {
  if (!code) return 'Not specified';
  const trimmed = code.trim();
  return DOMAIN_SPECIFIC_LABELS[trimmed] ?? formatVisualLabel(trimmed);
}

export function formatBarrierLabel(code: string | null | undefined): string {
  if (!code) return 'Not specified';
  const trimmed = code.trim();
  return BARRIER_SPECIFIC_LABELS[trimmed] ?? formatVisualLabel(trimmed);
}

export function formatSceneNodeLabel(node: {
  readonly kind: string;
  readonly label: string;
  readonly status?: SceneStatus;
  readonly domainLabels?: readonly string[];
  readonly tier?: string;
}): string {
  if (node.kind === 'asset' && node.domainLabels && node.domainLabels.length > 0) {
    const doms = node.domainLabels.map((d) => formatDomainLabel(d)).join(', ');
    return node.status === 'N' ? `Asset: not reported (${doms})` : `Asset (${doms})`;
  }
  if (node.kind === 'device' && node.tier && node.label.endsWith(`(${node.tier})`)) {
    return node.label.slice(0, -(node.tier.length + 2)) + `(${formatVisualLabel(node.tier)})`;
  }
  return node.label;
}

export function formatDimensionLabel(dim: string): string {
  return formatVisualLabel(dim);
}

export function formatStatusLabel(status: SceneStatus): string {
  if (status === 'R') return 'Reported (R)';
  if (status === 'M') return 'Mentioned (M)';
  if (status === 'N') return 'Not reported (N)';
  return 'Not applicable';
}

export function formatPartLabel(part: string): string {
  if (part.startsWith('vitals.')) {
    return `${formatDimensionLabel(part.slice(7))} vital`;
  }
  return formatVisualLabel(part);
}

export function formatCoderLabel(coderType: CoderType): string {
  if (coderType === 'HUMAN') return 'Human';
  if (coderType === 'CONSENSUS') return 'Consensus';
  return 'AI';
}

export function formatNodeKindLabel(kind: string): string {
  return formatVisualLabel(kind);
}

export function formatStyleLabel(style: string): string {
  return formatVisualLabel(style);
}

export function formatAnatomyFilterChipLabel(
  chip: AnatomyFilterChip,
  filters: AnatomyFilterState
): string {
  if (chip.key === 'domain') return `Domain: ${formatDomainLabel(filters.domain)}`;
  if (chip.key === 'qaBand') return `QA: ${formatVisualLabel(filters.qaBand)}`;
  if (chip.key === 'coreTriadOnly') return 'Core triad R';
  if (chip.key === 'partFilter' && filters.partFilter) {
    return `${formatPartLabel(filters.partFilter.part)}: ${formatStatusLabel(filters.partFilter.status)}`;
  }
  if (chip.key === 'dimensionFilter' && filters.dimensionFilter) {
    return `${formatDimensionLabel(filters.dimensionFilter.dimension)}: ${formatStatusLabel(filters.dimensionFilter.status)}`;
  }
  if (chip.key === 'tierFunctionFilter' && filters.tierFunctionFilter) {
    return `${formatVisualLabel(filters.tierFunctionFilter.tier)} × ${formatVisualLabel(filters.tierFunctionFilter.func)}`;
  }
  return chip.label;
}
