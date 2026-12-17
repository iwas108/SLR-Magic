import { getPerfCacheRegistry } from './perf-cache-registry';
import type { ReviewExplorerExportResult } from './review-explorer-use-case';

const REVIEW_EXPLORER_CACHE_LIMIT = 8;
const { reviewExplorerCache } = getPerfCacheRegistry();

export function getCachedReviewExplorerExport(
  cacheKey: string
): ReviewExplorerExportResult | undefined {
  const hit = reviewExplorerCache.get(cacheKey);
  if (!hit) return undefined;
  reviewExplorerCache.delete(cacheKey);
  reviewExplorerCache.set(cacheKey, hit);
  return hit;
}

export function setCachedReviewExplorerExport(
  cacheKey: string,
  value: ReviewExplorerExportResult
): void {
  if (reviewExplorerCache.has(cacheKey)) {
    reviewExplorerCache.delete(cacheKey);
  } else if (reviewExplorerCache.size >= REVIEW_EXPLORER_CACHE_LIMIT) {
    const oldest = reviewExplorerCache.keys().next().value;
    if (oldest) reviewExplorerCache.delete(oldest);
  }
  reviewExplorerCache.set(cacheKey, value);
}

export function clearReviewExplorerCache(): void {
  reviewExplorerCache.clear();
}
