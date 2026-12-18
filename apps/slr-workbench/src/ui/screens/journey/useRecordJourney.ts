'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { safeStorageGet, syncWorkbenchSearchParams } from '@/ui/lib/workbench-mode';
import { buildJourneyUrlParams, readInitialJourneyFromUrl } from './journey-fetch-helpers';
import {
  areJourneyUrlFiltersEqual,
  buildInitialJourneyState,
  DEFAULT_JOURNEY_FILTERS,
  pickPreferredProtocolOption,
  type JourneyBucketId,
  type JourneyFlowGraph,
  type JourneyProjectSummary,
  type JourneyProtocolOption,
  type JourneyRecordRowDto,
  type JourneyScope,
  type JourneySourceRowDto,
  type JourneyUiFilters,
  type RecordJourneyDetailDto,
  type RecordJourneyInitialParams,
} from './journey-types';
import {
  fetchJourneyDetail,
  fetchJourneyFlow,
  fetchJourneyList,
  fetchJourneyProjects,
  fetchJourneyProtocols,
} from './recordJourneyApi';

export function useRecordJourney(initial?: RecordJourneyInitialParams) {
  const ssrInit = buildInitialJourneyState({
    bucket: initial?.initialBucket,
    scope: initial?.initialScope,
    arm: initial?.initialArm,
    recordId: initial?.initialRecordId,
    qaBand: initial?.initialQaBand,
    codingStatus: initial?.initialCodingStatus,
    exclusionCode: initial?.initialExclusionCode,
    actor: initial?.initialActor,
  });
  const [projects, setProjects] = useState<readonly JourneyProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [protocols, setProtocols] = useState<readonly JourneyProtocolOption[]>([]);
  const [protocolsReady, setProtocolsReady] = useState(false);
  const [activeProtocolId, setActiveProtocolId] = useState<string>('');
  const [filters, setFilters] = useState<JourneyUiFilters>(() => ssrInit.filters);
  const [debouncedQ, setDebouncedQ] = useState<string>(() => ssrInit.filters.q);
  const listAbortRef = useRef<AbortController | null>(null);
  const listSeqRef = useRef(0);
  const flowAbortRef = useRef<AbortController | null>(null);
  const flowSeqRef = useRef(0);
  const [flow, setFlow] = useState<JourneyFlowGraph | null>(null);
  const [records, setRecords] = useState<readonly JourneyRecordRowDto[]>([]);
  const [sourceRows, setSourceRows] = useState<readonly JourneySourceRowDto[]>([]);
  const [sourceDbs, setSourceDbs] = useState<readonly string[]>([]);
  const [exclusionCodes, setExclusionCodes] = useState<readonly string[]>([]);
  const [total, setTotal] = useState(0);
  const urlReadyRef = useRef(false);
  const lastSyncedQsRef = useRef<string>('');
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(() => ssrInit.recordId);
  const [focusStage, setFocusStage] = useState<'stage3' | 'stage4' | null>(() =>
    initial?.initialFocus === 'stage3' || initial?.initialFocus === 'stage4'
      ? initial.initialFocus
      : typeof window !== 'undefined'
        ? readInitialJourneyFromUrl().focusStage
        : null
  );
  const [detail, setDetail] = useState<RecordJourneyDetailDto | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromUrl = () => {
      const next = readInitialJourneyFromUrl();
      setFilters((prev) => (areJourneyUrlFiltersEqual(prev, next.filters) ? prev : next.filters));
      if (next.recordId) setSelectedRecordId(next.recordId);
      setFocusStage(next.focusStage);
    };
    syncFromUrl();
    urlReadyRef.current = true;
    window.addEventListener('hashchange', syncFromUrl);
    window.addEventListener('slr:workbench-navigate', syncFromUrl);
    return () => {
      window.removeEventListener('hashchange', syncFromUrl);
      window.removeEventListener('slr:workbench-navigate', syncFromUrl);
    };
  }, []);

  useEffect(() => {
    if (!urlReadyRef.current || typeof window === 'undefined') return;
    const qs = buildJourneyUrlParams(filters, selectedRecordId);
    const str = qs.toString();
    if (str === lastSyncedQsRef.current) return;
    lastSyncedQsRef.current = str;
    syncWorkbenchSearchParams(qs);
  }, [filters, selectedRecordId]);

  const loadProjects = useCallback(async () => {
    try {
      const list = await fetchJourneyProjects();
      setProjects(list);
      const preferred = safeStorageGet('slr.activeProjectId');
      setActiveProjectId(list.find((p) => p.id === preferred)?.id ?? list[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects');
    }
  }, []);

  useEffect(() => { void loadProjects(); }, [loadProjects]);

  useEffect(() => {
    if (!activeProjectId) return;
    let cancelled = false;
    setProtocolsReady(false);
    void fetchJourneyProtocols(activeProjectId)
      .then((vers) => {
        if (cancelled) return;
        setProtocols(vers);
        const preferred = pickPreferredProtocolOption(vers);
        if (preferred) setActiveProtocolId(preferred.id);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setProtocolsReady(true); });
    return () => { cancelled = true; };
  }, [activeProjectId]);

  useEffect(() => {
    const trimmed = filters.q.trim();
    if (!trimmed) { setDebouncedQ(''); return; }
    const timer = setTimeout(() => setDebouncedQ(trimmed), 220);
    return () => clearTimeout(timer);
  }, [filters.q]);

  const loadFlow = useCallback(async () => {
    if (!activeProjectId || !protocolsReady) return;
    flowAbortRef.current?.abort();
    const ctrl = new AbortController();
    flowAbortRef.current = ctrl;
    const seq = ++flowSeqRef.current;
    try {
      const nextFlow = await fetchJourneyFlow(activeProjectId, filters.arm, activeProtocolId, ctrl.signal);
      if (seq === flowSeqRef.current && nextFlow) setFlow(nextFlow);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
    }
  }, [activeProjectId, activeProtocolId, filters.arm, protocolsReady]);

  const loadList = useCallback(async () => {
    if (!activeProjectId || !protocolsReady) return;
    listAbortRef.current?.abort();
    const ctrl = new AbortController();
    listAbortRef.current = ctrl;
    const seq = ++listSeqRef.current;
    setLoadingList(true);
    setError(null);
    try {
      const result = await fetchJourneyList(activeProjectId, filters, activeProtocolId, debouncedQ, ctrl.signal);
      if (seq !== listSeqRef.current) return;
      if (result.scope === 'sources') {
        setSourceRows(result.items);
        setTotal(result.total);
      } else {
        setRecords(result.items);
        setTotal(result.total);
        setSourceDbs(result.sourceDbs);
        if (result.exclusionCodes) setExclusionCodes(result.exclusionCodes);
        if (result.items.length > 0) setSelectedRecordId((prev) => prev ?? result.items[0]!.recordId);
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      if (seq === listSeqRef.current) setError(err instanceof Error ? err.message : 'Failed to load journey data');
    } finally {
      if (seq === listSeqRef.current) setLoadingList(false);
    }
  }, [
    activeProjectId, activeProtocolId, debouncedQ, filters.actor, filters.arm,
    filters.bucket, filters.codingStatus, filters.exclusionCode, filters.page,
    filters.qaBand, filters.scope, filters.sourceDb, filters.sourceStatus, protocolsReady,
  ]);

  useEffect(() => { void loadFlow(); }, [loadFlow]);
  useEffect(() => { void loadList(); }, [loadList]);

  useEffect(() => {
    if (!activeProjectId || !selectedRecordId || !protocolsReady) {
      if (!selectedRecordId) { setDetail(null); setDetailError(null); }
      return;
    }
    let cancelled = false;
    const ctrl = new AbortController();
    setLoadingDetail(true);
    setDetailError(null);
    void fetchJourneyDetail(activeProjectId, selectedRecordId, activeProtocolId, ctrl.signal)
      .then((res) => {
        if (cancelled) return;
        if (res.ok) setDetail(res.dto);
        else { setDetail(null); setDetailError(res.error); }
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (!cancelled) {
          setDetail(null);
          setDetailError(err instanceof Error ? err.message : 'Failed to load record journey detail.');
        }
      })
      .finally(() => { if (!cancelled) setLoadingDetail(false); });
    return () => { cancelled = true; ctrl.abort(); };
  }, [activeProjectId, activeProtocolId, selectedRecordId, protocolsReady]);

  const updateFilters = useCallback((patch: Partial<JourneyUiFilters>) => {
    setFilters((prev) => {
      const next: JourneyUiFilters = { ...prev, ...patch, page: patch.page ?? 1 };
      if (
        prev.bucket === 'db_removed_pre' &&
        ((patch.scope && patch.scope !== 'sources') || (patch.sourceStatus !== undefined && patch.sourceStatus !== 'REMOVED_PRE'))
      ) {
        return { ...next, bucket: 'ALL', sourceStatus: patch.scope && patch.scope !== 'sources' ? 'ALL' : next.sourceStatus };
      }
      return next;
    });
  }, []);

  const resetFilters = useCallback(() => { setFilters(DEFAULT_JOURNEY_FILTERS); }, []);

  const selectBucket = useCallback((bucket: JourneyBucketId) => {
    setFilters((prev) => {
      const nextBucket: JourneyBucketId = prev.bucket === bucket ? 'ALL' : bucket;
      if (nextBucket === 'db_removed_pre') return { ...prev, bucket: nextBucket, scope: 'sources', sourceStatus: 'REMOVED_PRE', page: 1 };
      const nextScope: JourneyScope =
        nextBucket === 'post_import_merged' ? 'all_with_dupes' : prev.scope === 'sources' ? 'canonical' : prev.scope;
      return { ...prev, bucket: nextBucket, scope: nextScope, sourceStatus: nextBucket === 'ALL' ? 'ALL' : prev.sourceStatus, page: 1 };
    });
  }, []);

  return {
    projects, activeProjectId, protocols, activeProtocolId, setActiveProtocolId,
    filters, updateFilters, resetFilters, selectBucket, flow, records, sourceRows,
    sourceDbs, exclusionCodes, total, selectedRecordId, setSelectedRecordId, detail, detailError,
    loadingList, loadingDetail, error, focusStage,
    reload: () => { void loadFlow(); void loadList(); },
  };
}
