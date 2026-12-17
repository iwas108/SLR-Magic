'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CodingWorkbenchItem } from './types';

interface CachedCodingFulltext {
  readonly fullTextSnippet: string;
  readonly pages: ReadonlyArray<{ readonly pageNumber: number; readonly text: string }>;
}

export function useCodingRecordFulltext(params: {
  readonly projectId: string | null;
  readonly item: CodingWorkbenchItem | null;
}): {
  readonly mergedItem: CodingWorkbenchItem | null;
  readonly fullTextLoading: boolean;
} {
  const { projectId, item } = params;
  const [cache, setCache] = useState<Readonly<Record<string, CachedCodingFulltext>>>({});
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const recordId = item?.record.id ?? null;
  const cacheKey = projectId && recordId ? `${projectId}:${recordId}` : null;
  const hasInlineText = Boolean(
    (item?.pages && item.pages.length > 0) || (item?.fullTextSnippet && item.fullTextSnippet.length > 0)
  );
  const needsFetch = Boolean(
    cacheKey &&
      item &&
      (item.hasFullText || item.pdfRemovedAfterScreening) &&
      !hasInlineText &&
      !(cacheKey in cache)
  );

  useEffect(() => {
    if (!needsFetch || !projectId || !recordId || !cacheKey) return;
    const myReqId = ++reqIdRef.current;
    setLoadingKey(cacheKey);
    fetch(
      `/api/projects/${projectId}/coding?recordId=${encodeURIComponent(recordId)}&fulltextOnly=1`
    )
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as Partial<CachedCodingFulltext>;
      })
      .then((data) => {
        if (myReqId !== reqIdRef.current) return;
        const entry: CachedCodingFulltext = {
          pages: Array.isArray(data?.pages) ? data.pages : [],
          fullTextSnippet: typeof data?.fullTextSnippet === 'string' ? data.fullTextSnippet : '',
        };
        setCache((prev) => ({ ...prev, [cacheKey]: entry }));
      })
      .catch(() => {
        if (myReqId !== reqIdRef.current) return;
        setCache((prev) => ({ ...prev, [cacheKey]: { pages: [], fullTextSnippet: '' } }));
      })
      .finally(() => {
        if (myReqId === reqIdRef.current) {
          setLoadingKey(null);
        }
      });
  }, [needsFetch, projectId, recordId, cacheKey]);

  const mergedItem = useMemo<CodingWorkbenchItem | null>(() => {
    if (!item) return null;
    if (hasInlineText || !cacheKey) return item;
    const cached = cache[cacheKey];
    if (!cached) return item;
    return {
      ...item,
      pages: cached.pages,
      fullTextSnippet: cached.fullTextSnippet,
    };
  }, [item, hasInlineText, cacheKey, cache]);

  return {
    mergedItem,
    fullTextLoading: Boolean(cacheKey && loadingKey === cacheKey),
  };
}
