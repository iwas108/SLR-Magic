'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import {
  getWorkbenchSearchParams,
  isReadOnlyEnvironment,
  syncWorkbenchSearchParams,
} from '@/ui/lib/workbench-mode';
import type { ReviewQueueFilterUi, ReviewQueueItemUiDto, ScreeningStageUi } from '@/ui/types';

export type ReviewViewMode = 'abstract' | 'fulltext' | 'pdf';

export interface UseReviewUrlSyncProps {
  readonly stage: ScreeningStageUi;
  readonly filter: ReviewQueueFilterUi;
  readonly subFilter?: string | null;
  readonly query: string;
  readonly items: ReadonlyArray<ReviewQueueItemUiDto>;
  readonly currentItem: ReviewQueueItemUiDto | null;
  readonly isLoaded?: boolean;
  readonly setStage: (stage: ScreeningStageUi) => void;
  readonly setFilter: (filter: ReviewQueueFilterUi) => void;
  readonly setSubFilter?: (subFilter: string | null) => void;
  readonly setQuery: (q: string) => void;
  readonly setSelectedIndex: (idx: number) => void;
}

export function useReviewUrlSync({
  stage,
  filter,
  subFilter,
  query,
  items,
  currentItem,
  isLoaded = true,
  setStage,
  setFilter,
  setSubFilter,
  setQuery,
  setSelectedIndex,
}: UseReviewUrlSyncProps) {
  const [viewMode, setViewMode] = useState<ReviewViewMode>('abstract');
  const [missingRecordNotice, setMissingRecordNotice] = useState<string | null>(null);
  const initialUrlParsed = useRef(false);
  const targetRecordRef = useRef<string | null>(null);

  // Parse initial query params once
  useEffect(() => {
    if (typeof window === 'undefined' || initialUrlParsed.current) return;
    initialUrlParsed.current = true;
    const sp = getWorkbenchSearchParams();
    const viewParam = sp.get('view');
    if (viewParam === 'fulltext' || viewParam === 'pdf' || viewParam === 'abstract') {
      setViewMode(viewParam);
    } else if (stage !== 'STAGE_1') {
      setViewMode('fulltext');
    }
    const qParam = sp.get('q');
    if (qParam) setQuery(qParam);
    const recParam = sp.get('record');
    if (recParam) targetRecordRef.current = recParam;
  }, [setQuery, stage]);

  // When items load, check if the record in URL is present
  useEffect(() => {
    if (typeof window === 'undefined' || !isLoaded) return;
    const targetRecordId = targetRecordRef.current ?? missingRecordNotice;
    if (!targetRecordId) {
      return;
    }

    const foundIdx = items.findIndex((it) => it.record.id === targetRecordId);
    if (foundIdx >= 0) {
      setMissingRecordNotice(null);
      targetRecordRef.current = null;
      setSelectedIndex(foundIdx);
    } else {
      setMissingRecordNotice(targetRecordId);
      targetRecordRef.current = null;
    }
  }, [items, isLoaded, missingRecordNotice, setSelectedIndex]);

  // Sync state to URL with replaceState
  const updateUrl = useCallback((replace = true) => {
    if (typeof window === 'undefined' || !isLoaded) return;
    const sp = getWorkbenchSearchParams();
    sp.set('screen', 'review');
    sp.set('stage', stage);
    sp.set('filter', filter);
    if (subFilter) sp.set('subFilter', subFilter);
    else sp.delete('subFilter');
    if (query.trim()) sp.set('q', query.trim());
    else sp.delete('q');
    if (missingRecordNotice) sp.set('record', missingRecordNotice);
    else if (targetRecordRef.current) sp.set('record', targetRecordRef.current);
    else if (currentItem?.record.id) sp.set('record', currentItem.record.id);
    else sp.delete('record');
    sp.set('view', viewMode);

    const newQuery = `?${sp.toString()}`;
    if (isReadOnlyEnvironment()) {
      syncWorkbenchSearchParams(sp);
    } else if (window.location.search !== newQuery) {
      if (replace) {
        window.history.replaceState(null, '', newQuery);
      } else {
        window.history.pushState(null, '', newQuery);
      }
    }
  }, [isLoaded, stage, filter, subFilter, query, missingRecordNotice, currentItem?.record.id, viewMode]);

  useEffect(() => {
    updateUrl(true);
  }, [updateUrl]);

  // Listen to popstate (back/forward)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const sp = getWorkbenchSearchParams();
      const s = sp.get('stage');
      if (s === 'STAGE_1' || s === 'STAGE_2' || s === 'STAGE_3') setStage(s);
      const f = sp.get('filter');
      if (f) setFilter(f as ReviewQueueFilterUi);
      setSubFilter?.(sp.get('subFilter'));
      const q = sp.get('q') ?? '';
      setQuery(q);
      const v = sp.get('view');
      if (v === 'abstract' || v === 'fulltext' || v === 'pdf') setViewMode(v);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setStage, setFilter, setSubFilter, setQuery]);

  return {
    viewMode,
    setViewMode,
    missingRecordNotice,
    clearMissingNotice: () => {
      setMissingRecordNotice(null);
      targetRecordRef.current = null;
    },
  };
}
