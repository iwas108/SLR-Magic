'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { Project } from '@/domain/project/project';
import type { SecondSourceFetchPreviewDto } from '@/domain/snowballing/second-source-types';
import type { SnowballDirection } from '@/domain/snowballing/types';
import {
  fetchSnowballProjects,
  fetchSnowballWorkbench,
  postSnowballAction,
  type SnowballImportPayload,
} from './snowballWorkbenchApi';
import { useSecondSourceActions } from './useSecondSourceActions';
import type { SnowballWorkbenchData } from './types';

export function useSnowballWorkbench() {
  const [projects, setProjects] = useState<ReadonlyArray<Project>>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [workbench, setWorkbench] = useState<SnowballWorkbenchData | null>(null);
  const [selectedSeedId, setSelectedSeedId] = useState<string | null>(null);
  const [direction, setDirection] = useState<SnowballDirection>('BACKWARD');
  const [chasedFilter, setChasedFilter] = useState<'ALL' | 'NOT_CHASED' | 'CHASED'>('ALL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [secondSourcePreview, setSecondSourcePreview] =
    useState<SecondSourceFetchPreviewDto | null>(null);

  const loadWorkbench = useCallback(async (projectId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetchSnowballWorkbench(projectId);
      if (!res.ok || !res.data) {
        setError(res.error ?? 'Failed to load snowball workbench.');
        return;
      }
      setWorkbench(res.data);
      setSecondSourcePreview(res.data.latestSecondSourcePreview ?? null);
      if (res.data.seeds.length > 0) {
        setSelectedSeedId((prev) =>
          prev && res.data!.seeds.some((s) => s.recordId === prev)
            ? prev
            : (res.data!.seeds[0]?.recordId ?? null)
        );
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Network error loading snowballing data.');
    } finally {
      setBusy(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const list = await fetchSnowballProjects();
      setProjects(list);
      const savedId = typeof window !== 'undefined' ? window.localStorage.getItem('slr.activeProjectId') : null;
      const chosen = savedId && list.some((p) => p.id === savedId) ? savedId : (list[0]?.id ?? null);
      setActiveProjectId(chosen);
      if (chosen) await loadWorkbench(chosen);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to initialize project list.');
    }
  }, [loadWorkbench]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSelectProject = async (projectId: string) => {
    setActiveProjectId(projectId);
    setSelectedSeedId(null);
    setNotice(null);
    await loadWorkbench(projectId);
  };

  const runAction = async <T,>(
    payload: Record<string, unknown>,
    fallbackError: string,
    onSuccess: (data: T) => void,
    clearNotice = false,
  ): Promise<boolean> => {
    if (!activeProjectId) return false;
    setBusy(true);
    setError(null);
    if (clearNotice) setNotice(null);
    try {
      const res = await postSnowballAction<T>(activeProjectId, payload, fallbackError);
      if (!res.ok || !res.data) {
        setError(res.error ?? fallbackError);
        return false;
      }
      onSuccess(res.data);
      await loadWorkbench(activeProjectId);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : fallbackError);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteImport = (input: SnowballImportPayload): Promise<boolean> =>
    runAction<{ totalCitations?: number; newRecordsCount?: number; duplicateRecordsCount?: number }>(
      { action: 'IMPORT', ...input },
      'Snowball citation import failed.',
      (data) =>
        toast.success(
          `Import completed: ${data.totalCitations ?? 0} citations processed (${data.newRecordsCount ?? 0} new records queued, ${data.duplicateRecordsCount ?? 0} duplicates matched).`,
        ),
      true,
    );

  const handleCloseIteration = (): Promise<boolean> =>
    runAction(
      { action: 'CLOSE_ITERATION' },
      'Failed to close iteration.',
      () => toast.success('Snowballing iteration closed.'),
    );

  const handleOpenNextIteration = (): Promise<boolean> =>
    runAction(
      { action: 'OPEN_NEXT_ITERATION' },
      'Failed to open next iteration.',
      () => toast.success('Next snowballing iteration opened.'),
    );

  const handleLinkBulkImports = (input: {
    assignments: ReadonlyArray<{ batchId: string; direction: SnowballDirection }>;
    seedSelectionMode: 'ALL_WITH_DOI' | 'EXPLICIT_IDS';
    seedRecordIds?: ReadonlyArray<string>;
    notes?: string;
  }): Promise<boolean> =>
    runAction<{
      linkedSeedsCount?: number;
      excludedNoDoiSeedIds?: ReadonlyArray<string>;
      insertedCount?: number;
    }>(
      { action: 'LINK_BULK_IMPORTS', ...input },
      'Failed to link bulk citation imports.',
      (data) => {
        const noDoiCount = data.excludedNoDoiSeedIds?.length ?? 0;
        toast.success(
          `Linked bulk import(s) to ${data.linkedSeedsCount ?? 0} seed(s) (${data.insertedCount ?? 0} link records added${noDoiCount > 0 ? `; ${noDoiCount} without DOI remain not chased` : ''}).`,
        );
      },
      true,
    );

  const handleSaveSeedNote = (seedRecordId: string, note: string): Promise<boolean> =>
    runAction(
      { action: 'ADD_SEED_NOTE', seedRecordId, note },
      'Failed to save seed note.',
      () => toast.success('Seed note saved.'),
    );

  const { handleFetchSecondSource, handleImportSecondSource } = useSecondSourceActions({
    activeProjectId,
    setBusy,
    setError,
    setNotice,
    setSecondSourcePreview,
    loadWorkbench,
  });

  return {
    projects,
    activeProjectId,
    workbench,
    selectedSeedId,
    direction,
    chasedFilter,
    busy,
    error,
    notice,
    secondSourcePreview,
    setSelectedSeedId,
    setDirection,
    setChasedFilter,
    setError,
    setNotice,
    handleSelectProject,
    handleExecuteImport,
    handleCloseIteration,
    handleOpenNextIteration,
    handleLinkBulkImports,
    handleSaveSeedNote,
    handleFetchSecondSource,
    handleImportSecondSource,
    reload: () => (activeProjectId ? loadWorkbench(activeProjectId) : Promise.resolve()),
  };
}
