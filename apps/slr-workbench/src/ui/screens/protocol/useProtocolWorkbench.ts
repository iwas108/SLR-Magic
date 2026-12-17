'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  getWorkbenchSearchParams,
  safeStorageGet,
  syncWorkbenchSearchParams,
} from '@/ui/lib/workbench-mode';
import { toast } from '@/ui/components/Sonner';
import type { ProjectDto, ProtocolVersionUiDto } from '@/ui/types';
import type { ProjectWorkflowConfig } from '@/domain/project/workflow-config';
import type { StarterTemplateId } from '@/domain/protocol/protocol-starter-templates';
import {
  discardProtocolDraftRequest,
  fetchDocsDiffRequest,
  fetchProtocolProjectsRequest,
  fetchProtocolsListRequest,
  fetchWorkflowConfigRequest,
  patchProtocolVersionRequest,
  postProtocolActionRequest,
} from './protocolWorkbenchApi';
import { useProtocolDraftForm } from './useProtocolDraftForm';

export function useProtocolWorkbench() {
  const [projects, setProjects] = useState<ReadonlyArray<ProjectDto>>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [versions, setVersions] = useState<ReadonlyArray<ProtocolVersionUiDto>>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [workflowConfig, setWorkflowConfig] = useState<ProjectWorkflowConfig | null>(null);

  const form = useProtocolDraftForm();
  const { syncFormState } = form;

  const loadProtocols = useCallback(
    async (projId: string, preferredVersionId?: string): Promise<void> => {
      const list = await fetchProtocolsListRequest(projId);
      if (!list) return;
      setVersions(list);
      const target =
        preferredVersionId === 'LATEST_FROZEN'
          ? (list.find((v) => v.status === 'FROZEN') ?? list[0] ?? null)
          : (list.find((v) => v.id === preferredVersionId) ?? list[0] ?? null);
      setSelectedVersionId(target?.id ?? null);
      syncFormState(target);
      if (preferredVersionId === 'LATEST_FROZEN' && typeof window !== 'undefined') {
        const sp = getWorkbenchSearchParams();
        if (target?.id) sp.set('version', target.id);
        else sp.delete('version');
        syncWorkbenchSearchParams(sp);
      }
    },
    [syncFormState]
  );

  const loadWorkflowConfig = useCallback(async (projId: string): Promise<void> => {
    const cfg = await fetchWorkflowConfigRequest(projId);
    if (cfg) setWorkflowConfig(cfg);
  }, []);

  const loadProjectsAndProtocols = useCallback(async (): Promise<void> => {
    setBusy(true);
    try {
      const list = await fetchProtocolProjectsRequest();
      if (!list) return;
      setProjects(list);
      const savedId = safeStorageGet('slr.activeProjectId');
      const chosen = list.find((p) => p.id === savedId) ?? list[0] ?? null;
      setActiveProjectId(chosen?.id ?? null);
      if (chosen) {
        await Promise.all([loadProtocols(chosen.id), loadWorkflowConfig(chosen.id)]);
      }
    } finally {
      setBusy(false);
    }
  }, [loadProtocols, loadWorkflowConfig]);

  useEffect(() => {
    void loadProjectsAndProtocols();
  }, [loadProjectsAndProtocols]);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
  const activeVersion = versions.find((v) => v.id === selectedVersionId) ?? versions[0] ?? null;

  const handleCreateFromTemplate = async (templateId: StarterTemplateId): Promise<void> => {
    if (!activeProjectId) return;
    setBusy(true); setError(null);
    try {
      const res = await postProtocolActionRequest(
        activeProjectId,
        { action: 'create_from_template', templateId },
        'Failed to initialize protocol from starter template.'
      );
      if (!res.ok) { setError(res.error); return; }
      toast.success('Initialized protocol v1.0.0 (Draft) from starter template.');
      await loadProtocols(activeProjectId, res.version.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize protocol from starter template.');
    } finally { setBusy(false); }
  };

  const handleSeedFromDocs = async (): Promise<void> => handleCreateFromTemplate('legacy_docs_seed');

  const handleSaveDraft = async (): Promise<boolean> => {
    if (!activeProjectId || !activeVersion || !form.draftPrompts || !form.draftQaThresholds || !form.draftCodebook) {
      return false;
    }
    setBusy(true); setError(null);
    try {
      const res = await patchProtocolVersionRequest(
        activeProjectId,
        activeVersion.id,
        {
          action: 'update_draft',
          criteria: form.draftCriteria,
          prompts: form.draftPrompts,
          qaThresholds: form.draftQaThresholds,
          codebook: form.draftCodebook,
          consistencyRules: form.draftConsistencyRules,
          changeNote: form.draftChangeNote,
        },
        'Failed to save protocol draft.'
      );
      if (!res.ok) { setError(res.error); return false; }
      toast.success(`Saved draft changes for protocol v${res.version.semver}.`);
      await loadProtocols(activeProjectId, res.version.id);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save protocol draft.');
      return false;
    } finally { setBusy(false); }
  };

  const handleFreezeConfirm = async (): Promise<void> => {
    if (!activeProjectId || !activeVersion) return;
    if (form.dirty && !(await handleSaveDraft())) return;
    setBusy(true); setError(null);
    try {
      const res = await patchProtocolVersionRequest(
        activeProjectId,
        activeVersion.id,
        { action: 'freeze' },
        'Failed to freeze protocol version.'
      );
      if (!res.ok) { setError(res.error); return; }
      toast.success(`Protocol v${res.version.semver} is now Frozen (SHA-256: ${res.version.contentSha256}).`);
      await loadProtocols(activeProjectId, res.version.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to freeze protocol version.');
    } finally { setBusy(false); }
  };

  const handleCreateAmendment = async (input: {
    readonly bumpKind: 'minor' | 'patch' | 'major';
    readonly changeNote: string;
    readonly source?: 'parent' | 'docs';
  }): Promise<boolean> => {
    if (!activeProjectId || !activeVersion) return false;
    setBusy(true); setError(null);
    try {
      const res = await postProtocolActionRequest(
        activeProjectId,
        {
          action: 'amend_draft',
          parentVersionId: activeVersion.id,
          bumpKind: input.bumpKind,
          changeNote: input.changeNote,
          source: input.source ?? 'docs',
        },
        'Failed to create amended draft.'
      );
      if (!res.ok) { setError(res.error); return false; }
      toast.success(`Created amended draft v${res.version.semver}.`);
      await loadProtocols(activeProjectId, res.version.id);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create amended draft.');
      return false;
    } finally { setBusy(false); }
  };

  const handleFetchDocsDiff = async (): Promise<ReadonlyArray<{
    section: string; target: string; changeType: string; summary: string;
  }> | null> => (activeProjectId && activeVersion ? fetchDocsDiffRequest(activeProjectId, activeVersion.id) : null);

  const handleDiscardDraft = async (confirmSemver: string, reason?: string): Promise<boolean> => {
    if (!activeProjectId || !activeVersion) return false;
    setBusy(true); setError(null);
    try {
      const res = await discardProtocolDraftRequest(activeProjectId, activeVersion.id, confirmSemver, reason);
      if (!res.ok) { setError(res.error); return false; }
      toast.success(`Discarded draft v${res.semver}.`);
      await loadProtocols(activeProjectId, 'LATEST_FROZEN');
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to discard protocol draft.');
      return false;
    } finally { setBusy(false); }
  };

  return {
    projects, activeProject, activeProjectId, setActiveProjectId,
    versions, activeVersion, setSelectedVersionId,
    loadProtocols, loadProjectsAndProtocols,
    busy, error, workflowConfig, setWorkflowConfig,
    ...form,
    handleCreateFromTemplate, handleSeedFromDocs, handleSaveDraft, handleFreezeConfirm,
    handleDiscardDraft, handleCreateAmendment, handleFetchDocsDiff,
  };
}
