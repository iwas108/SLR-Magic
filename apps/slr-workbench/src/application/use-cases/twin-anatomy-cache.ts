import { getPerfCacheRegistry, type TemplateEvalCacheEntry } from './perf-cache-registry';
import type { TwinAnatomyResponseDto } from './twin-anatomy-use-case';

const ANATOMY_CACHE_LIMIT = 8;
const TEMPLATE_EVAL_CACHE_LIMIT = 8;
const { anatomyCache, templateEvalCache } = getPerfCacheRegistry();

export function buildTwinAnatomyCacheKey(
  projectId: string,
  protocolVersionId: string | null | undefined,
  templateFile: string,
  marker: string | null | undefined,
  templateSha256?: string
): string | null {
  if (!marker) return null;
  return `${projectId}::${protocolVersionId ?? 'default'}::${templateFile}::${templateSha256 ?? ''}::${marker}`;
}

export function getCachedTwinAnatomy(key: string | null): TwinAnatomyResponseDto | undefined {
  if (!key) return undefined;
  const hit = anatomyCache.get(key);
  if (!hit) return undefined;
  anatomyCache.delete(key);
  anatomyCache.set(key, hit);
  return hit;
}

export function setCachedTwinAnatomy(key: string | null, dto: TwinAnatomyResponseDto): void {
  if (!key) return;
  if (anatomyCache.has(key)) anatomyCache.delete(key);
  else if (anatomyCache.size >= ANATOMY_CACHE_LIMIT) {
    const oldest = anatomyCache.keys().next().value;
    if (oldest) anatomyCache.delete(oldest);
  }
  anatomyCache.set(key, dto);
}

export function getCachedTemplateEval(key: string): TemplateEvalCacheEntry | undefined {
  const hit = templateEvalCache.get(key);
  if (!hit) return undefined;
  templateEvalCache.delete(key);
  templateEvalCache.set(key, hit);
  return hit;
}

export function setCachedTemplateEval(key: string, entry: TemplateEvalCacheEntry): void {
  if (templateEvalCache.has(key)) templateEvalCache.delete(key);
  else if (templateEvalCache.size >= TEMPLATE_EVAL_CACHE_LIMIT) {
    const oldest = templateEvalCache.keys().next().value;
    if (oldest) templateEvalCache.delete(oldest);
  }
  templateEvalCache.set(key, entry);
}

export function clearTwinAnatomyCache(): void {
  anatomyCache.clear();
  templateEvalCache.clear();
}
