'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { Project } from '@/domain/project/project';
import type {
  CreateSearchInputUiDto,
  IdentificationOverviewUiDto,
  ImportBatchInputUiDto,
  ImportFilePreviewUiDto,
  ManualRecordInputUiDto,
  ProtocolVersionUiDto,
} from '@/ui/types';
import {
  fetchIdentificationProjectData,
  fetchIdentificationProjects,
  postIdentificationAction,
} from './identificationApi';

export function useIdentificationWorkbench() {
  const [projects, setProjects] = useState<ReadonlyArray<Project>>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProtocol, setActiveProtocol] = useState<ProtocolVersionUiDto | null>(null);
  const [overview, setOverview] = useState<IdentificationOverviewUiDto | null>(null);
  const [preview, setPreview] = useState<ImportFilePreviewUiDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadProjectData = useCallback(async (projectId: string) => {
    const data = await fetchIdentificationProjectData(projectId);
    if (data.protocol !== undefined) setActiveProtocol(data.protocol);
    if (data.overview) setOverview(data.overview);
  }, []);

  const loadAll = useCallback(async () => {
    setError(null);
    const list = await fetchIdentificationProjects();
    if (!list) return;
    setProjects(list);
    const savedId = window.localStorage.getItem('slr.activeProjectId');
    const chosen = list.find((p) => p.id === savedId) ?? list[0] ?? null;
    if (chosen) {
      setActiveProjectId(chosen.id);
      window.localStorage.setItem('slr.activeProjectId', chosen.id);
      await loadProjectData(chosen.id);
    } else {
      setActiveProjectId(null);
      setOverview(null);
    }
  }, [loadProjectData]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSelectProject = async (projectId: string): Promise<void> => {
    setActiveProjectId(projectId);
    window.localStorage.setItem('slr.activeProjectId', projectId);
    setPreview(null);
    await loadProjectData(projectId);
  };

  const postAction = async <T,>(payload: Record<string, unknown>, successMsg?: string): Promise<T | null> => {
    if (!activeProjectId) return null;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await postIdentificationAction<T>(activeProjectId, payload);
      if (!res.ok || !res.body) {
        const errMsg = res.error ?? 'Operation failed.';
        setError(errMsg);
        toast.error(errMsg);
        return null;
      }
      if (successMsg) {
        setNotice(successMsg);
        toast.success(successMsg);
      }
      await loadProjectData(activeProjectId);
      return res.body;
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSearch = async (input: CreateSearchInputUiDto): Promise<boolean> =>
    (await postAction({ action: 'create_search', ...input }, `Created search log entry for ${input.sourceDb} (${input.searchArm}).`)) !== null;

  const handlePreviewFile = async (fileName: string, fileContent: string): Promise<ImportFilePreviewUiDto | null> => {
    const out = await postAction<{ preview: ImportFilePreviewUiDto }>({ action: 'preview_file', fileName, fileContent });
    if (out?.preview) {
      setPreview(out.preview);
      return out.preview;
    }
    return null;
  };

  const handleImportBatch = async (input: ImportBatchInputUiDto): Promise<boolean> => {
    const out = await postAction<{
      batch: { rowsInFile: number; rowsInserted: number; rowsDupWithinFile?: number; rowsDupExisting?: number };
      duplicateSha256Warning: boolean;
    }>({ action: 'import_batch', ...input });
    if (!out) return false;
    const warn = out.duplicateSha256Warning ? ' Warning: file SHA-256 matches an existing batch in this project.' : '';
    const dupCount = (out.batch.rowsDupExisting ?? 0) + (out.batch.rowsDupWithinFile ?? 0);
    const msg = `Imported ${out.batch.rowsInFile} row(s) (${out.batch.rowsInserted} new canonical record(s)). PRISMA Identification: +${out.batch.rowsInFile} identified, +${out.batch.rowsInserted} canonical records added, ${dupCount} duplicates removed.${warn}`;
    setNotice(msg);
    toast.success(msg);
    setPreview(null);
    return true;
  };

  const handleCreateManualRecord = async (input: ManualRecordInputUiDto): Promise<boolean> =>
    (await postAction({ action: 'create_manual_record', ...input }, `Created manual record "${input.title}".`)) !== null;

  const handleResolveDuplicate = async (input: {
    recordAId: string;
    recordBId: string;
    decisionAction: 'MERGE_B_INTO_A' | 'MERGE_A_INTO_B' | 'KEEP_SEPARATE' | 'SPLIT';
    reason: string;
  }): Promise<boolean> =>
    (await postAction({ action: 'resolve_duplicate', ...input }, `Recorded deduplication decision: ${formatEnumLabel(input.decisionAction)}.`)) !== null;

  return {
    projects,
    activeProject: projects.find((p) => p.id === activeProjectId) ?? null,
    activeProjectId, activeProtocol, overview, preview, busy, error, notice,
    setPreview, loadAll, handleSelectProject, handleCreateSearch, handlePreviewFile,
    handleImportBatch, handleCreateManualRecord, handleResolveDuplicate, loadProjectData,
  };
}
