'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/ui/components/Sonner';
import {
  getWorkbenchSearchParams,
  safeStorageGet,
  safeStorageSet,
  syncWorkbenchSearchParams,
} from '@/ui/lib/workbench-mode';
import type { SearchArm, SourceDatabase } from '@/domain/identification/types';
import type { Project } from '@/domain/project/project';
import type { ProtocolVersionUiDto, RecordDetailUiDto, RecordListItemUiDto } from '@/ui/types';
import {
  fetchProjectRecords,
  fetchProjectsAndInitialProtocol,
  fetchRecordDetail,
  toggleRecordTag,
} from './recordsExplorerApi';

export function useRecordsExplorer() {
  const [projects, setProjects] = useState<ReadonlyArray<Project>>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProtocol, setActiveProtocol] = useState<ProtocolVersionUiDto | null>(null);
  const [records, setRecords] = useState<ReadonlyArray<RecordListItemUiDto>>([]);
  const [counts, setCounts] = useState({ totalCanonical: 0, totalMerged: 0, benchmarkCount: 0 });
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RecordDetailUiDto | null>(null);

  const [query, setQuery] = useState('');
  const [sourceDb, setSourceDb] = useState<SourceDatabase | 'ALL'>('ALL');
  const [searchArm, setSearchArm] = useState<SearchArm | 'ALL'>('ALL');
  const [status, setStatus] = useState<'CANONICAL' | 'MERGED' | 'EMPTY_DOI' | 'ALL'>('CANONICAL');
  const [tagFilter, setTagFilter] = useState<string>('ALL');
  const [busy, setBusy] = useState(false);
  const selectedRecordIdRef = useRef<string | null>(null);
  selectedRecordIdRef.current = selectedRecordId;

  const loadRecordDetail = useCallback(async (projectId: string, recordId: string) => {
    setDetail((prev) => (prev?.record.id === recordId ? prev : null));
    setBusy(true);
    try {
      const next = await fetchRecordDetail(projectId, recordId);
      if (next) setDetail(next);
    } finally {
      setBusy(false);
    }
  }, []);

  const loadRecords = useCallback(
    async (projectId: string) => {
      const data = await fetchProjectRecords(projectId, { query, sourceDb, searchArm, status, tagFilter });
      if (!data) return;
      setRecords(data.records);
      setCounts({
        totalCanonical: data.totalCanonical,
        totalMerged: data.totalMerged,
        benchmarkCount: data.benchmarkCount,
      });
      const urlRecord = typeof window !== 'undefined' ? getWorkbenchSearchParams().get('record') : null;
      const curSelected = selectedRecordIdRef.current;
      const targetId =
        (urlRecord ? data.records.find((r) => r.id === urlRecord || r.id.endsWith(urlRecord))?.id : null) ??
        (curSelected ? data.records.find((r) => r.id === curSelected)?.id : null) ??
        null;
      setSelectedRecordId(targetId);
      if (typeof window !== 'undefined') {
        const sp = getWorkbenchSearchParams();
        if (targetId) sp.set('record', targetId); else sp.delete('record');
        syncWorkbenchSearchParams(sp);
      }
      if (targetId) await loadRecordDetail(projectId, targetId);
      else setDetail(null);
    },
    [query, sourceDb, searchArm, status, tagFilter, loadRecordDetail]
  );

  const loadProjects = useCallback(async () => {
    const res = await fetchProjectsAndInitialProtocol(safeStorageGet('slr.activeProjectId'));
    if (!res) return;
    setProjects(res.projects);
    if (res.chosen) {
      setActiveProjectId(res.chosen.id);
      safeStorageSet('slr.activeProjectId', res.chosen.id);
      setActiveProtocol(res.protocol);
    }
  }, []);

  useEffect(() => { void loadProjects(); }, [loadProjects]);
  useEffect(() => { if (activeProjectId) void loadRecords(activeProjectId); }, [activeProjectId, loadRecords]);

  const handleToggleBenchmarkTag = async (recordId: string): Promise<void> => {
    if (!activeProjectId) return;
    setBusy(true);
    try {
      await toggleRecordTag(activeProjectId, recordId, 'benchmark');
      await loadRecords(activeProjectId);
      await loadRecordDetail(activeProjectId, recordId);
    } finally {
      setBusy(false);
    }
  };

  const handleDoiUpdated = useCallback(
    async (_newDoi: string | null): Promise<void> => {
      if (activeProjectId) {
        await loadRecords(activeProjectId);
        if (selectedRecordId) await loadRecordDetail(activeProjectId, selectedRecordId);
      }
    },
    [activeProjectId, selectedRecordId, loadRecords, loadRecordDetail]
  );

  const handleClearSelection = useCallback(() => {
    setSelectedRecordId(null);
    setDetail(null);
    if (typeof window !== 'undefined') {
      const sp = getWorkbenchSearchParams();
      sp.delete('record');
      syncWorkbenchSearchParams(sp);
    }
  }, []);

  const handleResolveMissingDois = useCallback(async (): Promise<void> => {
    if (!activeProjectId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(activeProjectId)}/records`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resolve_missing_dois', limit: 20 }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        scanned?: number;
        resolved?: number;
        skippedConflict?: number;
        error?: string;
      };
      if (!res.ok) {
        toast.error(json.error ?? 'Failed to resolve missing DOIs.');
        return;
      }
      toast.success(`DOI lookup scanned ${json.scanned ?? 0} record(s): ${json.resolved ?? 0} resolved, ${json.skippedConflict ?? 0} conflict(s).`);
      await loadRecords(activeProjectId);
    } finally {
      setBusy(false);
    }
  }, [activeProjectId, loadRecords]);

  return {
    projects,
    activeProject: projects.find((p) => p.id === activeProjectId) ?? null,
    activeProjectId, activeProtocol, records, counts, selectedRecordId, detail,
    query, sourceDb, searchArm, status, tagFilter, busy,
    setActiveProjectId, setSelectedRecordId, setQuery, setSourceDb, setSearchArm, setStatus, setTagFilter,
    loadProjects, loadRecordDetail, handleToggleBenchmarkTag, handleDoiUpdated,
    handleClearSelection, handleResolveMissingDois,
  };
}
