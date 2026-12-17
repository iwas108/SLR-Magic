import type { Stage4ItemListItem } from '../coding/types';
import { resolveDeviceInfo, type DeviceInfo } from './coding-item-matcher';

type DisplaySpec = {
  readonly name: string;
  readonly get: (it: Stage4ItemListItem, dev: ReadonlyMap<string, DeviceInfo>) => string;
};

const s = (v: unknown): string => (v === undefined || v === null ? '' : String(v).trim());

const DISPLAY_SUBFIELDS: Readonly<Record<string, readonly DisplaySpec[]>> = {
  hardware_units: [
    { name: 'unit_id', get: (it) => s(it.unit_id) },
    { name: 'model_verbatim', get: (it) => s(it.model_verbatim) },
    { name: 'tier', get: (it) => s(it.tier) },
    { name: 'role', get: (it) => s(it.role) },
  ],
  runtime_measurements: [
    { name: 'dimension', get: (it) => s(it.dimension) },
    { name: 'metric_type', get: (it) => s(it.metric_type) },
    { name: 'metric_verbatim', get: (it) => s(it.metric_verbatim ?? it.metric) },
    { name: 'measured_on', get: (it) => s(it.measured_on) },
    { name: 'phase', get: (it) => s(it.phase) },
    { name: 'value', get: (it) => s(it.value) },
    { name: 'unit', get: (it) => s(it.unit) },
    { name: 'statistic', get: (it) => s(it.statistic) },
    { name: 'scope', get: (it) => s(it.scope) },
    { name: 'deployed', get: (it) => (it.deployed === undefined ? '' : String(Boolean(it.deployed))) },
    { name: 'device_ref', get: (it) => s(it.device_ref) },
    { name: 'device_tier', get: (it, dev) => resolveDeviceInfo(it, dev).tier },
    { name: 'device_role', get: (it, dev) => resolveDeviceInfo(it, dev).role },
    { name: 'configuration', get: (it) => s(it.configuration) },
    { name: 'location', get: (it) => s(it.location) },
  ],
  resource_budget: [
    { name: 'resource', get: (it) => s(it.resource) },
    { name: 'limit_value', get: (it) => s(it.limit_value ?? it.value) },
    { name: 'unit', get: (it) => s(it.unit) },
  ],
  physical_footprint: [
    { name: 'kind', get: (it) => s(it.kind) },
    { name: 'value', get: (it) => s(it.value) },
    { name: 'unit', get: (it) => s(it.unit) },
  ],
  models: [
    { name: 'name_verbatim', get: (it) => s(it.name_verbatim) },
    { name: 'family', get: (it) => s(it.family) },
    { name: 'function', get: (it) => s(it.function) },
    { name: 'role', get: (it) => s(it.role) },
    { name: 'host', get: (it) => s(it.host) },
    { name: 'asset_nature', get: (it) => s(it.asset_nature ?? it.nature) },
    { name: 'model_update', get: (it) => s(it.model_update) },
    { name: 'accuracy_reporting', get: (it) => s(it.accuracy_reporting) },
    { name: 'accuracy_metric_verbatim', get: (it) => s(it.accuracy_metric_verbatim) },
  ],
  protocols: [
    { name: 'name_verbatim', get: (it) => s(it.name_verbatim) },
    { name: 'layer', get: (it) => s(it.layer) },
  ],
};

const EMPTY_DEV: ReadonlyMap<string, DeviceInfo> = new Map();

export function formatItemSubfields(
  fieldId: string,
  item: Stage4ItemListItem | null,
  deviceLookup: ReadonlyMap<string, DeviceInfo> = EMPTY_DEV
): string {
  if (!item) return '';
  const specs = DISPLAY_SUBFIELDS[fieldId];
  if (!specs) return JSON.stringify(item);
  return specs.map((spec) => `${spec.name}=${spec.get(item, deviceLookup)}`).join(' | ');
}
