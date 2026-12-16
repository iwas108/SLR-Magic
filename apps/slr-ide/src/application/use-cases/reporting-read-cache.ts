import type { ReportingExportSnapshot } from '@/application/ports/reporting-ports';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { getPerfCacheRegistry } from './perf-cache-registry';
import type { ReportsSummaryDto } from './reporting-summary-use-case';
import type { ReportingUseCaseDeps } from './reporting-use-cases';
import type { ValidationUseCaseDeps, ValidationWorkbenchDto } from './validation-dto';
import { getValidationWorkbench } from './validation-use-cases';

export interface PrismaDiagramResult {
  readonly metrics: Prisma2020FlowMetrics;
  readonly svg: string;
  readonly activeProtocolVersionId?: string;
  readonly activeProtocolSemver?: string;
  readonly availableProtocols?: ReadonlyArray<{
    readonly id: string;
    readonly semver: string;
    readonly versionNumber: number;
    readonly status: string;
    readonly createdAt: string;
    readonly frozenAt: string | null;
  }>;
}

const READ_CACHE_LIMIT = 6;
const {
  snapshotCache,
  lightSnapshotCache,
  prismaDiagramCache,
  validationCache,
  summaryCache,
} = getPerfCacheRegistry();

function lruGet<T>(map: Map<string, T>, key: string | null): T | undefined {
  if (!key) return undefined;
  const hit = map.get(key);
  if (!hit) return undefined;
  map.delete(key);
  map.set(key, hit);
  return hit;
}

function lruSet<T>(map: Map<string, T>, key: string | null, val: T): void {
  if (!key) return;
  if (map.has(key)) map.delete(key);
  else if (map.size >= READ_CACHE_LIMIT) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(key, val);
}

export function buildReportingCacheKey(
  deps: Pick<ReportingUseCaseDeps, 'reporting'>,
  projectId: string,
  protocolVersionId?: string
): string | null {
  const marker = deps.reporting.getExportCountsCacheMarker?.(projectId) ?? null;
  if (!marker) return null;
  return `${projectId}::${protocolVersionId ?? 'default'}::${marker}`;
}

export function getOrCreateSharedSnapshot(
  deps: Pick<ReportingUseCaseDeps, 'reporting'>,
  projectId: string,
  protocolVersionId?: string,
  options?: { readonly skipQuoteChecks?: boolean }
): ReportingExportSnapshot | undefined {
  if (!deps.reporting.createExportSnapshot) return undefined;
  const key = buildReportingCacheKey(deps, projectId, protocolVersionId);
  const fullHit = lruGet(snapshotCache, key);
  if (fullHit) return fullHit;
  if (options?.skipQuoteChecks) {
    const lightHit = lruGet(lightSnapshotCache, key);
    if (lightHit) return lightHit;
    const snap = deps.reporting.createExportSnapshot(projectId, protocolVersionId, { skipQuoteChecks: true });
    lruSet(lightSnapshotCache, key, snap);
    return snap;
  }
  const snap = deps.reporting.createExportSnapshot(projectId, protocolVersionId);
  lruSet(snapshotCache, key, snap);
  return snap;
}

export function getCachedPrismaDiagram(key: string | null): PrismaDiagramResult | undefined {
  return lruGet(prismaDiagramCache, key);
}
export function setCachedPrismaDiagram(key: string | null, val: PrismaDiagramResult): void {
  lruSet(prismaDiagramCache, key, val);
}

export function getCachedReportsSummary(key: string | null): ReportsSummaryDto | undefined {
  return lruGet(summaryCache, key);
}
export function setCachedReportsSummary(key: string | null, val: ReportsSummaryDto): void {
  lruSet(summaryCache, key, val);
}

export function getOrComputeValidationWorkbench(
  deps: ValidationUseCaseDeps & Pick<ReportingUseCaseDeps, 'reporting'>,
  projectId: string
): Result<ValidationWorkbenchDto> {
  const marker = deps.reporting.getExportCountsCacheMarker?.(projectId) ?? null;
  const key = marker ? `${projectId}::${marker}` : null;
  const hit = lruGet(validationCache, key);
  if (hit) return ok(hit);
  const res = getValidationWorkbench(deps, projectId);
  if (res.ok) lruSet(validationCache, key, res.value);
  return res;
}

export function clearReportingReadCache(): void {
  snapshotCache.clear();
  lightSnapshotCache.clear();
  prismaDiagramCache.clear();
  validationCache.clear();
  summaryCache.clear();
}

export { err };
