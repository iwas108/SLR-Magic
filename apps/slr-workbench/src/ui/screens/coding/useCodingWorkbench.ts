'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Project } from '@/domain/project/project';
import type { CodingRole, Stage4Payload } from '@/domain/coding/types';
import { countCodingQueueFilters, filterCodingQueueItems } from '@/domain/coding/queue-filters';
import type { HumanMigrationPreviewResult } from '@/domain/coding/human-coding-migration';
import { setBlindCoreRecordDirty } from '@/ui/lib/blind-core-draft-state';
import {
  getWorkbenchSearchParams,
  safeStorageGet,
  syncWorkbenchSearchParams,
} from '@/ui/lib/workbench-mode';
import { toast } from '@/ui/components/Sonner';
import { buildSavedWorkbenchUpdate, notifySaveResult } from './coding-workbench-update';
import {
  applyHumanCodingMigration,
  fetchCodingProjects,
  fetchCodingWorkbenchAndMigration,
  saveCodingHumanReview,
  submitCodebookAmendment,
} from './codingWorkbenchApi';
import type { CodingQueueFilter, CodingWorkbenchData, CodingWorkbenchItem } from './types';
import { useCodingRecordFulltext } from './useCodingRecordFulltext';

export function useCodingWorkbench() {
  const [projects, setProjects] = useState<ReadonlyArray<Project>>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [workbench, setWorkbench] = useState<CodingWorkbenchData | null>(null);
  const [selectedRecordId, setSelectedRecordIdState] = useState<string | null>(null);
  const selectedRecordIdRef = useRef(selectedRecordId);
  selectedRecordIdRef.current = selectedRecordId;

  const [filter, setFilterState] = useState<CodingQueueFilter>(() => {
    if (typeof window !== 'undefined') {
      const f = getWorkbenchSearchParams().get('filter')?.toUpperCase();
      if (f === 'PILOT_SAMPLE' || f === 'PILOT' || f === 'BLIND_SAMPLE') return 'PILOT_SAMPLE';
      if (f === 'INDEPENDENT_CORE') return 'INDEPENDENT_CORE';
    }
    return 'ALL';
  });

  const setFilter = useCallback((next: CodingQueueFilter) => {
    setFilterState(next);
    if (typeof window !== 'undefined') {
      const sp = getWorkbenchSearchParams();
      sp.set('filter', next);
      syncWorkbenchSearchParams(sp);
    }
  }, []);

  const [amendmentOpen, setAmendmentOpen] = useState(false);
  const [migrationOpen, setMigrationOpen] = useState(false);
  const [migrationPreview, setMigrationPreview] = useState<HumanMigrationPreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice] = useState<string | null>(null);

  const setSelectedRecordId = useCallback((recordId: string | null) => {
    setSelectedRecordIdState(recordId);
    setError(null);
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const loadWorkbench = useCallback(async (projectId: string, preferredRecordId?: string | null) => {
    setBusy(true);
    setError(null);
    try {
      const urlSp = typeof window !== 'undefined' ? getWorkbenchSearchParams() : null;
      const urlRecId = urlSp ? (urlSp.get('record') || urlSp.get('id')) : null;
      const queryRecordId = preferredRecordId ?? selectedRecordIdRef.current ?? urlRecId;
      const { workbench: data, migrationPreview: mig, error: loadErr } =
        await fetchCodingWorkbenchAndMigration(projectId, queryRecordId);
      if (loadErr || !data) {
        setError(loadErr ?? 'Failed to load coding workbench.');
        return;
      }
      setWorkbench(data);
      if (mig) setMigrationPreview(mig);
      if (urlRecId && !selectedRecordIdRef.current && data.items.some((i) => i.record.id === urlRecId)) {
        setSelectedRecordIdState(urlRecId);
      } else if (data.items.length > 0 && !selectedRecordIdRef.current) {
        setSelectedRecordIdState(data.items[0]?.record.id ?? null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Network error loading coding workbench.');
    } finally {
      setBusy(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const list = await fetchCodingProjects();
      setProjects(list);
      const savedId = safeStorageGet('slr.activeProjectId');
      const chosen = savedId && list.some((p) => p.id === savedId) ? savedId : (list[0]?.id ?? null);
      setActiveProjectId(chosen);
      if (chosen) await loadWorkbench(chosen);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to initialize coding screen.');
    }
  }, [loadWorkbench]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveReview = async (
    recordId: string,
    payload: Stage4Payload,
    importedFromJson?: { readonly sha256: string },
    options?: { readonly rejectIncomplete?: boolean; readonly codingRole?: CodingRole }
  ) => {
    if (!activeProjectId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await saveCodingHumanReview({
        projectId: activeProjectId,
        recordId,
        payload,
        protocolVersionId: workbench?.activeProtocol?.id,
        importedFromJson,
        rejectIncomplete: options?.rejectIncomplete,
        codingRole: options?.codingRole,
      });
      if (!res.ok || !res.data) {
        const errMsg = res.error ?? 'Failed to save human review.';
        setError(errMsg);
        toast.error(errMsg);
        return;
      }
      setBlindCoreRecordDirty(activeProjectId, recordId, false);
      setWorkbench((prev) => buildSavedWorkbenchUpdate(prev, recordId, res.data!));
      await loadWorkbench(activeProjectId, recordId);
      notifySaveResult({ saved: res.data, filter, setError });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Error saving review.';
      setError(errMsg);
      toast.error(errMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleAmendCodebook = async (params: {
    fromProtocolVersion: string;
    toProtocolVersion: string;
    fieldId: string;
    fromCode: string;
    newCode: string;
    newLabel: string;
    rationale: string;
    matchOtherTexts?: readonly string[];
  }) => {
    if (!activeProjectId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await submitCodebookAmendment(activeProjectId, params);
      if (!res.ok) {
        const errMsg = res.error ?? 'Failed to propose amendment.';
        setError(errMsg);
        toast.error(errMsg);
        return;
      }
      toast.success(`Amendment proposed successfully: ${params.newLabel} remapped ${res.affectedRecordsCount ?? 0} records.`);
      setAmendmentOpen(false);
      await loadWorkbench(activeProjectId);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Error proposing codebook amendment.';
      setError(errMsg);
      toast.error(errMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyHumanMigration = async (recordIds?: readonly string[]) => {
    if (!activeProjectId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await applyHumanCodingMigration(activeProjectId, recordIds);
      if (!res.ok) {
        const errMsg = res.error ?? 'Failed to apply human coding mappings.';
        setError(errMsg);
        toast.error(errMsg);
        return;
      }
      toast.success(`Applied exact mappings to ${res.updatedCount ?? 0} human coding record(s).`);
      await loadWorkbench(activeProjectId);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Error applying migration.';
      setError(errMsg);
      toast.error(errMsg);
    } finally {
      setBusy(false);
    }
  };

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
  const rawCurrentItem: CodingWorkbenchItem | null =
    workbench?.items.find((i) => i.record.id === selectedRecordId) ?? workbench?.items[0] ?? null;
  const { mergedItem: currentItem, fullTextLoading } = useCodingRecordFulltext({
    projectId: activeProjectId,
    item: rawCurrentItem,
  });

  const allItems = workbench?.items ?? [];
  const pilotRecordIds = workbench?.pilotRecordIds ?? [];
  const independentCoreRecordIds = workbench?.independentCoreRecordIds ?? [];
  const filteredItems = filterCodingQueueItems(allItems, filter, pilotRecordIds, independentCoreRecordIds);
  const filterCounts = countCodingQueueFilters(allItems, pilotRecordIds, independentCoreRecordIds);

  return {
    projects, activeProjectId, activeProject, workbench, currentItem, fullTextLoading,
    selectedRecordId, filter, setFilter, pilotCount: filterCounts.PILOT_SAMPLE,
    filterCounts, filteredItems, amendmentOpen, setAmendmentOpen, migrationOpen, setMigrationOpen,
    migrationPreview, busy, error, clearError, notice, setSelectedRecordId, loadAll,
    handleSaveReview, handleAmendCodebook, handleApplyHumanMigration,
  };
}
