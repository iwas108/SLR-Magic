'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { RunCallDetailDto } from '@/domain/screening/run-call-detail';
import type { RunFeedItem } from '@/domain/screening/run-telemetry';
import type { CallDetailTabId } from './RunCallDetailDrawer';

function getUrlCallParam(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('call');
}

function updateUrlCallParam(callId: string | null, mode: 'push' | 'replace'): void {
  if (typeof window === 'undefined') return;
  const sp = new URLSearchParams(window.location.search);
  if (callId) {
    sp.set('view', 'detail');
    sp.set('call', callId);
  } else {
    sp.delete('call');
  }
  const nextUrl = `?${sp.toString()}`;
  if (mode === 'push') {
    window.history.pushState({ call: callId }, '', nextUrl);
  } else {
    window.history.replaceState({ call: callId }, '', nextUrl);
  }
}

export function useRunCallDetailDrawer(params: {
  readonly projectId: string;
  readonly runId: string;
  readonly feedItems: readonly RunFeedItem[];
}) {
  const { projectId, runId, feedItems } = params;
  const [drawerOpen, setDrawerOpen] = useState<boolean>(() => Boolean(getUrlCallParam()));
  const [selectedCallId, setSelectedCallId] = useState<string | null>(() => getUrlCallParam());
  const [activeRecordId, setActiveRecordId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RunCallDetailDto | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<CallDetailTabId>('result');

  const fetchCallById = useCallback(
    async (callId: string) => {
      if (!projectId || !runId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/calls/${encodeURIComponent(callId)}`
        );
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          setDetail(null);
          setError(body.error ?? 'No call recorded.');
          return;
        }
        const data = (await res.json()) as { callDetail: RunCallDetailDto };
        setDetail(data.callDetail);
        setActiveRecordId(data.callDetail.recordId);
      } catch {
        setDetail(null);
        setError('Failed to load call detail.');
      } finally {
        setLoading(false);
      }
    },
    [projectId, runId]
  );

  const openCallById = useCallback(
    (callId: string, historyMode: 'push' | 'replace' | 'none' = 'push') => {
      setDrawerOpen(true);
      setSelectedCallId(callId);
      if (historyMode !== 'none') {
        updateUrlCallParam(callId, historyMode);
      }
      void fetchCallById(callId);
    },
    [fetchCallById]
  );

  const openCallForRecord = useCallback(
    async (callId: string | null, recordId: string, historyMode: 'push' | 'replace' = 'push') => {
      setActiveRecordId(recordId);
      if (callId) {
        openCallById(callId, historyMode);
        return;
      }
      setDrawerOpen(true);
      setSelectedCallId(null);
      setDetail(null);
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/calls?recordId=${encodeURIComponent(recordId)}`
        );
        if (!res.ok) {
          setError('No call recorded for this job.');
          return;
        }
        const data = (await res.json()) as { callDetail: RunCallDetailDto };
        setDetail(data.callDetail);
        setSelectedCallId(data.callDetail.callId);
        updateUrlCallParam(data.callDetail.callId, historyMode);
      } catch {
        setError('No call recorded for this job.');
      } finally {
        setLoading(false);
      }
    },
    [projectId, runId, openCallById]
  );

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    setSelectedCallId(null);
    setActiveRecordId(null);
    setDetail(null);
    setError(null);
    updateUrlCallParam(null, 'push');
  }, []);

  useEffect(() => {
    const initialCall = getUrlCallParam();
    if (initialCall && projectId && runId) {
      setDrawerOpen(true);
      setSelectedCallId(initialCall);
      void fetchCallById(initialCall);
    }
  }, [projectId, runId, fetchCallById]);

  useEffect(() => {
    const handlePopState = () => {
      const urlCall = getUrlCallParam();
      if (!urlCall) {
        setDrawerOpen(false);
        setSelectedCallId(null);
        setDetail(null);
        setError(null);
      } else {
        openCallById(urlCall, 'none');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [openCallById]);

  const currentIndex = useMemo(() => {
    if (feedItems.length === 0) return -1;
    if (selectedCallId) {
      const byCall = feedItems.findIndex((it) => it.llmCallId === selectedCallId);
      if (byCall >= 0) return byCall;
    }
    const targetRec = detail?.recordId ?? activeRecordId;
    if (targetRec) {
      return feedItems.findIndex((it) => it.recordId === targetRec);
    }
    return -1;
  }, [feedItems, selectedCallId, detail?.recordId, activeRecordId]);

  const onPrev = useMemo(() => {
    if (currentIndex <= 0) return null;
    return () => {
      const prev = feedItems[currentIndex - 1];
      if (prev) void openCallForRecord(prev.llmCallId ?? null, prev.recordId, 'replace');
    };
  }, [currentIndex, feedItems, openCallForRecord]);

  const onNext = useMemo(() => {
    if (currentIndex < 0 || currentIndex >= feedItems.length - 1) return null;
    return () => {
      const next = feedItems[currentIndex + 1];
      if (next) void openCallForRecord(next.llmCallId ?? null, next.recordId, 'replace');
    };
  }, [currentIndex, feedItems, openCallForRecord]);

  return {
    drawerOpen,
    selectedCallId,
    detail,
    loading,
    error,
    activeTab,
    setActiveTab,
    openCallForRecord,
    closeDrawer,
    onPrev,
    onNext,
  };
}
