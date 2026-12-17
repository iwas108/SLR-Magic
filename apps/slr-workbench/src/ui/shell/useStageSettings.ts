'use client';

import { useCallback, useEffect, useReducer } from 'react';
import type { RunThinkingLevel, ServiceTier } from '@/domain/screening/types';
import { safeStorageGet } from '@/ui/lib/workbench-mode';
import {
  fetchStageSettingsAndProfiles,
  initStageSettingsDefaults,
  saveStageGroupSettings,
  type StageGroupKey,
} from './stageSettingsApi';
import { createInitialStageSettingsState, stageSettingsReducer } from './stageSettingsReducer';

export function formatStageGroupHeading(grp: StageGroupKey): string {
  if (grp === 'STAGE_1') return 'Stage 1 (Title / Abstract)';
  if (grp === 'STAGE_4') return 'Stage 4 (Extraction & Coding)';
  return 'Stages 2–3 (Full Text & Appraisal)';
}

export function useStageSettings(projectId = '') {
  const [state, dispatch] = useReducer(stageSettingsReducer, projectId, createInitialStageSettingsState);

  const getGroupSettings = (g: StageGroupKey) =>
    g === 'STAGE_1' ? state.stage1 : g === 'STAGE_4' ? state.stage4 : state.stages24;

  useEffect(() => {
    const syncProject = () =>
      dispatch({
        type: 'SET_PROJECT_ID',
        projectId: projectId && projectId !== 'default' ? projectId : safeStorageGet('slr.activeProjectId') || '',
      });
    syncProject();
    window.addEventListener('slr:project-changed', syncProject);
    return () => window.removeEventListener('slr:project-changed', syncProject);
  }, [projectId]);

  const loadSettings = useCallback(async (targetId: string): Promise<void> => {
    if (!targetId) {
      dispatch({ type: 'SET_LOADING', loading: false });
      return;
    }
    try {
      const { stageData, profiles } = await fetchStageSettingsAndProfiles(targetId);
      dispatch({ type: 'SET_LOADED', stageData, profiles });
    } finally {
      dispatch({ type: 'SET_LOADING', loading: false });
    }
  }, []);

  useEffect(() => {
    void loadSettings(state.resolvedProjectId);
  }, [state.resolvedProjectId, loadSettings]);

  const handleSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    dispatch({ type: 'SET_SAVING', saving: true });
    dispatch({ type: 'SET_ERROR', error: null });
    dispatch({ type: 'SET_SAVED_NOTICE', notice: null });
    const chosenProfile = state.profiles.find((p) => p.id === state.selectedProfileId) ?? null;
    try {
      await saveStageGroupSettings(state.resolvedProjectId, state.activeGroup, {
        modelId: state.editModelId,
        serviceTier: state.editTier,
        thinkingLevel: state.editThinking,
        maxOutputTokens: Number(state.editTokens),
        stream: state.editStream,
        provider: chosenProfile?.provider,
        modelProfileId: chosenProfile ? chosenProfile.id : null,
        changeReason: state.changeReason.trim() || undefined,
      });
      dispatch({ type: 'SET_FIELD', field: 'changeReason', value: '' });
      dispatch({ type: 'SET_SAVED_NOTICE', notice: `Saved ${formatStageGroupHeading(state.activeGroup)} settings.` });
      await loadSettings(state.resolvedProjectId);
    } catch (err: unknown) {
      dispatch({ type: 'SET_ERROR', error: err instanceof Error ? err.message : String(err) });
    } finally {
      dispatch({ type: 'SET_SAVING', saving: false });
    }
  };

  const handleInitDefaults = async (): Promise<void> => {
    if (!state.resolvedProjectId) {
      dispatch({ type: 'SET_ERROR', error: 'Select or create a project before initializing stage defaults.' });
      return;
    }
    dispatch({ type: 'SET_SAVING', saving: true });
    dispatch({ type: 'SET_ERROR', error: null });
    try {
      await initStageSettingsDefaults(state.resolvedProjectId);
      await loadSettings(state.resolvedProjectId);
    } catch (err: unknown) {
      dispatch({ type: 'SET_ERROR', error: err instanceof Error ? err.message : String(err) });
    } finally {
      dispatch({ type: 'SET_SAVING', saving: false });
    }
  };

  return {
    resolvedProjectId: state.resolvedProjectId,
    projectName: state.projectName,
    savedNotice: state.savedNotice,
    stage1: state.stage1,
    stages24: state.stages24,
    stageProfiles: state.stageProfiles,
    profiles: state.profiles,
    history: state.activeGroup === 'STAGE_1' ? state.history1 : state.activeGroup === 'STAGE_4' ? state.history4 : state.history24,
    loading: state.loading,
    saving: state.saving,
    error: state.error,
    activeGroup: state.activeGroup,
    selectedProfileId: state.selectedProfileId,
    editModelId: state.editModelId,
    setEditModelId: (v: string) => dispatch({ type: 'SET_FIELD', field: 'editModelId', value: v }),
    editTier: state.editTier,
    setEditTier: (v: ServiceTier) => dispatch({ type: 'SET_FIELD', field: 'editTier', value: v }),
    editThinking: state.editThinking,
    setEditThinking: (v: RunThinkingLevel) => dispatch({ type: 'SET_FIELD', field: 'editThinking', value: v }),
    editTokens: state.editTokens,
    setEditTokens: (v: number) => dispatch({ type: 'SET_FIELD', field: 'editTokens', value: v }),
    editStream: state.editStream,
    setEditStream: (v: boolean) => dispatch({ type: 'SET_FIELD', field: 'editStream', value: v }),
    changeReason: state.changeReason,
    setChangeReason: (v: string) => dispatch({ type: 'SET_FIELD', field: 'changeReason', value: v }),
    getGroupSettings,
    handleSelectGroup: (group: StageGroupKey) => dispatch({ type: 'SELECT_GROUP', group }),
    handleSelectProfile: (profileId: string) => dispatch({ type: 'SELECT_PROFILE', profileId }),
    handleSave,
    handleInitDefaults,
  };
}
