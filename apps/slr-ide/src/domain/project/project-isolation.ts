import {
  PDFISH_MAX_FILE_SIZE_MB,
  PDFISH_MAX_TOTAL_MULTIPLIER,
  PdfishConfigSchema,
  type PdfishConfig,
} from '@slr-magic/contracts';

export const PROJECT_DOMAIN_CONTEXTS = [
  'general',
  'computer_science_edge_ai',
  'biomedical_clinical',
  'environmental_agriculture',
  'social_sciences',
] as const;

export type ProjectHostingMode = 'loopback' | 'lan';

export type IsolationValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

const CUSTOM_DOMAIN_CONTEXT_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export const DEFAULT_PDFISH_CONFIG: PdfishConfig = Object.freeze({
  enabled: false,
  maxFileSizeMb: 50,
  maxTotalMultiplier: PDFISH_MAX_TOTAL_MULTIPLIER,
  timeoutMs: 30000,
});

export function validateDomainContext(
  raw?: string
): IsolationValidationResult<string> {
  if (raw === undefined) {
    return { ok: true, value: 'general' };
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized.length === 0) {
    return { ok: true, value: 'general' };
  }
  if (!CUSTOM_DOMAIN_CONTEXT_RE.test(normalized)) {
    return {
      ok: false,
      error:
        'Domain context slug must start with [a-z0-9] and contain only [a-z0-9_-] (max 64 chars).',
    };
  }
  return { ok: true, value: normalized };
}

export function validateHostingMode(
  raw?: string
): IsolationValidationResult<ProjectHostingMode> {
  if (raw === undefined || raw.trim() === '') {
    return { ok: true, value: 'loopback' };
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'loopback' || normalized === 'lan') {
    return { ok: true, value: normalized };
  }
  return {
    ok: false,
    error: 'Hosting mode must be either "loopback" or "lan".',
  };
}

export function parseProjectPdfishConfig(
  rawJson?: string | null
): PdfishConfig {
  if (!rawJson || rawJson.trim().length === 0) {
    return DEFAULT_PDFISH_CONFIG;
  }
  try {
    const parsedJson = JSON.parse(rawJson) as unknown;
    const res = PdfishConfigSchema.safeParse(parsedJson);
    if (!res.success) {
      return DEFAULT_PDFISH_CONFIG;
    }
    return {
      ...res.data,
      maxFileSizeMb: Math.min(res.data.maxFileSizeMb, PDFISH_MAX_FILE_SIZE_MB),
      maxTotalMultiplier: Math.min(
        res.data.maxTotalMultiplier,
        PDFISH_MAX_TOTAL_MULTIPLIER
      ),
    };
  } catch {
    return DEFAULT_PDFISH_CONFIG;
  }
}

export function assertProjectScope(
  expectedProjectId: string,
  actualProjectId: string,
  entityLabel: string
): void {
  if (expectedProjectId !== actualProjectId) {
    throw new Error(
      `Cross-project isolation violation on ${entityLabel}: expected "${expectedProjectId}", got "${actualProjectId}".`
    );
  }
}
