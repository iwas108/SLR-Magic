'use client';

import { useCallback, useEffect, useState } from 'react';
import { safeStorageGet } from '@/ui/lib/workbench-mode';
import type { Project } from '@/domain/project/project';
import type { ExclusionCode, ScreeningDecision } from '@/domain/screening/types';
import type { DisagreementLabel, SamplePoolScope, SampleType } from '@/domain/validation/types';
import { toast } from '@/ui/components/Sonner';
import type { ProtocolVersionUiDto } from '@/ui/types';
import type { UiValidationWorkbench } from '@/ui/validation-types';
import {
  fetchValidationInitData,
  fetchValidationWorkbenchData,
  postValidationAction,
} from './validationWorkbenchApi';

export type ValidationTabUi =
  | 'SAMPLES'
  | 'AGREEMENT'
  | 'V1_COMPARISON'
  | 'CODING_CHECK'
  | 'MODEL_VS_HUMAN'
  | 'HITL_TRACKS';

export function useValidationWorkbench() {
  const [projects, setProjects] = useState<ReadonlyArray<Project>>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProtocol, setActiveProtocol] = useState<ProtocolVersionUiDto | null>(null);
  const [activeTab, setActiveTab] = useState<ValidationTabUi>('SAMPLES');
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
  const [workbench, setWorkbench] = useState<UiValidationWorkbench | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWorkbench = useCallback(async (projectId: string, sampleId?: string | null) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetchValidationWorkbenchData(projectId, sampleId);
      if (res.error || !res.data) {
        setError(res.error ?? 'Failed to load validation workbench.');
        return;
      }
      setWorkbench(res.data);
      if (res.data.selectedSample) setSelectedSampleId(res.data.selectedSample.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Network error loading workbench.');
    } finally {
      setBusy(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const init = await fetchValidationInitData(safeStorageGet('slr.activeProjectId'));
      if (!init) return;
      setProjects(init.projects);
      setActiveProjectId(init.chosen?.id ?? null);
      if (!init.chosen) return;
      setActiveProtocol(init.frozenProtocol);
      await loadWorkbench(init.chosen.id, null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to initialize validation.');
    }
  }, [loadWorkbench]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSelectSample = (sampleId: string) => {
    setSelectedSampleId(sampleId);
    if (activeProjectId) void loadWorkbench(activeProjectId, sampleId);
  };

  const postAction = async <T,>(body: Record<string, unknown>, fallbackError: string): Promise<T | null> => {
    if (!activeProjectId) return null;
    setBusy(true);
    setError(null);
    try {
      const res = await postValidationAction<T>(activeProjectId, body, fallbackError);
      if (res.error || !res.data) {
        const msg = res.error ?? fallbackError;
        setError(msg);
        toast.error(msg);
        return null;
      }
      return res.data;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : fallbackError;
      setError(msg);
      toast.error(msg);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleDrawSample = async (params: { sampleType: SampleType; targetSize: number; seed: string }) => {
    const data = await postAction<{ sample: { id: string; targetSize: number } }>({ action: 'draw_sample', ...params }, 'Failed to draw sample.');
    if (data && activeProjectId) {
      toast.success(`Sample drawn successfully (n=${data.sample.targetSize}).`);
      await loadWorkbench(activeProjectId, data.sample.id);
    }
  };

  const handleDrawStage2Pilot = async (params: { seed?: string; overrideReason?: string }) => {
    const data = await postAction<{ sample: { id: string; targetSize: number } }>({ action: 'draw_stage2_pilot', ...params }, 'Failed to draw Stage 2 pilot.');
    if (data && activeProjectId) {
      toast.success(`Stage 2 pilot drawn successfully (n=${data.sample.targetSize}).`);
      await loadWorkbench(activeProjectId, data.sample.id);
    }
  };

  const handleDrawIndependentCoreSample = async (params: {
    seed?: string; targetSize?: number; excludedRecordIds?: readonly string[];
    excludedQueries?: readonly string[]; allowRedraw?: boolean; poolScope?: SamplePoolScope; confirmIncompletePool?: boolean;
  }) => {
    const data = await postAction<{ sample: { targetSize: number } }>({ action: 'draw_independent_core_sample', ...params }, 'Failed to draw independent core-field sample.');
    if (data && activeProjectId) {
      toast.success(`Independent core sample drawn (n=${data.sample.targetSize}).`);
      await loadWorkbench(activeProjectId, selectedSampleId);
    }
  };

  const handleReplaceIneligibleIndependentCoreDraws = async () => {
    const data = await postAction<{ withdrawnCount?: number; replacedCount?: number; activeCount?: number }>(
      { action: 'replace_ineligible_independent_core_draws' }, 'Failed to replace ineligible draws.'
    );
    if (data && activeProjectId) {
      const replaced = data.replacedCount ?? 0;
      const withdrawn = data.withdrawnCount ?? 0;
      const active = data.activeCount ?? 0;
      if (withdrawn === 0 && replaced === 0) toast.info('All drawn records remain eligible current Stage 2 includes.');
      else toast.success(`Withdrew ${withdrawn} ineligible draw(s), drew ${replaced} replacement(s) (${active} active).`);
      await loadWorkbench(activeProjectId, selectedSampleId);
    }
  };

  const handleSupersedeIndependentCoreSample = async (params: { decisionId?: string; reason: string; enablePreDrawLock?: boolean }) => {
    const data = await postAction<{ preDrawBlindLockActive?: boolean }>({ action: 'supersede_independent_core_sample', ...params }, 'Failed to supersede independent core-field sample.');
    if (data && activeProjectId) {
      toast.success(`Sample superseded (${params.decisionId ?? 'archived'}). Pre-draw blindness lock ${data.preDrawBlindLockActive ? 'active' : 'off'}.`);
      await loadWorkbench(activeProjectId, selectedSampleId);
    }
  };

  const handleSubmitBlindDecision = async (params: {
    sampleId: string; recordId: string; decision: ScreeningDecision; exclusionCodes: ExclusionCode[]; rationale: string;
  }): Promise<boolean> => {
    const data = await postAction({ action: 'submit_blind_decision', ...params }, 'Failed to save blind decision.');
    if (data && activeProjectId) {
      await loadWorkbench(activeProjectId, params.sampleId);
      return true;
    }
    return false;
  };

  const handleClassifyDisagreement = async (params: {
    recordId: string; stage: 'STAGE_1' | 'STAGE_2'; disagreementLabel?: DisagreementLabel; notes?: string;
  }): Promise<boolean> => {
    const data = await postAction({ action: 'classify_v1_disagreement', ...params }, 'Failed to save disagreement.');
    if (data && activeProjectId) {
      if (params.disagreementLabel) toast.success('Disagreement classified.');
      await loadWorkbench(activeProjectId, selectedSampleId);
      return true;
    }
    return false;
  };

  const handlePromoteFalseNegative = async (recordId: string, rationale?: string) => {
    const stage = workbench?.selectedSample?.stage === 'STAGE_2' ? 'STAGE_2' : 'STAGE_1';
    const sampleId = workbench?.selectedSample?.id ?? selectedSampleId ?? undefined;
    const data = await postAction({ action: 'promote_audit_false_negative', recordId, sampleId, stage, rationale }, 'Failed to promote false negative.');
    if (data && activeProjectId) {
      toast.success(`Promoted to ${stage === 'STAGE_2' ? 'Stage 2' : 'Stage 1'} human include decision.`);
      await loadWorkbench(activeProjectId, selectedSampleId);
    }
  };

  return {
    activeProject: projects.find((p) => p.id === activeProjectId) ?? null,
    activeProtocol, activeTab, setActiveTab, selectedSampleId, workbench, busy, error,
    loadAll, handleSelectSample, handleDrawSample, handleDrawStage2Pilot,
    handleDrawIndependentCoreSample, handleReplaceIneligibleIndependentCoreDraws,
    handleSupersedeIndependentCoreSample, handleSubmitBlindDecision,
    handleClassifyDisagreement, handlePromoteFalseNegative,
  };
}
