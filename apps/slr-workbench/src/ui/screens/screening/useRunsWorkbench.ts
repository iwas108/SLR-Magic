'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { formatProviderDisplayLabel } from '@/domain/llm/model-profile-policy';
import type { Project } from '@/domain/project/project';
import type { LlmProviderName, RunRecord, RunThinkingLevel, ServiceTier } from '@/domain/screening/types';
import type {
  ProtocolVersionUiDto, RunsOverviewUiDto, RunTargetScopeUi, RunStageUi,
  RetryRunPreviewDto, Stage1RunPreviewUiDto, StartStage1RunUiInput, SystemStatusUiDto,
} from '@/ui/types';
import {
  fetchPreviewRetryUi,
  fetchProjectsUi,
  fetchProtocolsUi,
  fetchRunsOverviewUi,
  fetchSystemStatusUi,
  postRunsActionRequest,
} from './runsWorkbenchApi';

const formatStageLabel = (stage?: RunStageUi | string): string =>
  stage === 'STAGE_2' ? 'Stage 2' : stage === 'STAGE_3' ? 'Stage 3' : stage === 'STAGE_4' ? 'Stage 4' : 'Stage 1';

export function useRunsWorkbench(options?: {
  readonly initialView?: string;
  readonly initialRunId?: string | null;
  readonly initialCallId?: string | null;
}) {
  const [projects, setProjects] = useState<ReadonlyArray<Project>>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [protocols, setProtocols] = useState<ReadonlyArray<ProtocolVersionUiDto>>([]);
  const [overview, setOverview] = useState<RunsOverviewUiDto | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(options?.initialRunId ?? null);
  const [detailViewOpen, setDetailViewOpen] = useState<boolean>(
    options?.initialView === 'detail' || Boolean(options?.initialCallId)
  );
  const [preview, setPreview] = useState<Stage1RunPreviewUiDto | null>(null);
  const [systemStatus, setSystemStatus] = useState<SystemStatusUiDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isPollingRef = useRef(false);
  const activeProjectIdRef = useRef<string | null>(null);
  activeProjectIdRef.current = activeProjectId;
  const selectedRunIdRef = useRef<string | null>(null);
  selectedRunIdRef.current = selectedRunId;

  const loadProtocols = useCallback(async (projectId: string) => {
    const list = await fetchProtocolsUi(projectId);
    if (list) setProtocols(list);
  }, []);

  const loadProjectData = useCallback(async (projectId: string, runId?: string | null) => {
    const rData = await fetchRunsOverviewUi(projectId, runId);
    if (!rData) return;
    setOverview(rData);
    if (rData.runs.length > 0) {
      const urlRun = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('run') : null;
      const matched = urlRun ? rData.runs.find((r) => r.id === urlRun || r.id.endsWith(urlRun)) : null;
      const chosen = matched ?? (runId ? rData.runs.find((r) => r.id === runId) : rData.runs[0]);
      if (chosen && chosen.id !== selectedRunIdRef.current) setSelectedRunId(chosen.id);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setError(null);
    void fetchSystemStatusUi().then((s) => { if (s) setSystemStatus(s); });
    const list = await fetchProjectsUi();
    if (!list) return;
    setProjects(list);
    const savedId = window.localStorage.getItem('slr.activeProjectId');
    const chosen = list.find((p) => p.id === savedId) ?? list[0] ?? null;
    if (chosen) {
      setActiveProjectId(chosen.id);
      window.localStorage.setItem('slr.activeProjectId', chosen.id);
      await Promise.all([loadProtocols(chosen.id), loadProjectData(chosen.id, selectedRunIdRef.current)]);
    } else {
      setActiveProjectId(null);
      setOverview(null);
    }
  }, [loadProjectData, loadProtocols]);

  useEffect(() => {
    void loadAll();
    const interval = setInterval(() => {
      void fetchSystemStatusUi().then((s) => { if (s) setSystemStatus(s); });
    }, 2000);
    return () => clearInterval(interval);
  }, [loadAll]);

  const hasRunning = Boolean(
    overview?.runs.some((r) => r.status === 'RUNNING' || r.status === 'PAUSING') ||
    overview?.activeRunJobs?.some((j) => j.status === 'RUNNING')
  );

  useEffect(() => {
    if (!hasRunning || !activeProjectId) return;
    let cancelled = false;
    let timerId: NodeJS.Timeout | null = null;
    const poll = async () => {
      if (cancelled || isPollingRef.current) return;
      const pid = activeProjectIdRef.current;
      const rid = selectedRunIdRef.current;
      if (!pid) return;
      isPollingRef.current = true;
      try { await loadProjectData(pid, rid); }
      finally {
        isPollingRef.current = false;
        if (!cancelled) timerId = setTimeout(() => void poll(), 2000);
      }
    };
    timerId = setTimeout(() => void poll(), 2000);
    return () => { cancelled = true; if (timerId) clearTimeout(timerId); };
  }, [hasRunning, activeProjectId, loadProjectData]);

  const handleSelectProject = async (projectId: string): Promise<void> => {
    setActiveProjectId(projectId);
    window.localStorage.setItem('slr.activeProjectId', projectId);
    setSelectedRunId(null);
    setPreview(null);
    await Promise.all([loadProtocols(projectId), loadProjectData(projectId, null)]);
  };

  const handleSelectRun = async (runId: string | null): Promise<void> => {
    if (!runId) setDetailViewOpen(false);
    setSelectedRunId(runId);
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (runId) sp.set('run', runId); else { sp.delete('run'); sp.delete('view'); }
      window.history.replaceState(null, '', `?${sp.toString()}`);
    }
    if (activeProjectId && runId) await loadProjectData(activeProjectId, runId);
  };

  const handleOpenBatchMonitor = async (runId: string): Promise<void> => {
    setSelectedRunId(runId);
    setDetailViewOpen(true);
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      sp.set('run', runId);
      sp.set('view', 'detail');
      window.history.replaceState(null, '', `?${sp.toString()}`);
    }
    if (activeProjectId) await loadProjectData(activeProjectId, runId);
  };

  const handleCloseBatchMonitor = (): void => {
    setDetailViewOpen(false);
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      sp.delete('view');
      window.history.replaceState(null, '', `?${sp.toString()}`);
    }
  };

  const postRunsAction = async <T,>(payload: Record<string, unknown>, successMsg?: string, nextRunId?: string | null): Promise<T | null> => {
    if (!activeProjectId) return null;
    setBusy(true); setError(null); setNotice(null);
    try {
      const outcome = await postRunsActionRequest<T>(activeProjectId, payload);
      if (!outcome.ok) { setError(outcome.error); return null; }
      if (successMsg) { setNotice(successMsg); toast.success(successMsg); }
      await loadProjectData(activeProjectId, nextRunId ?? selectedRunId);
      return outcome.data;
    } finally { setBusy(false); }
  };

  const handleReconcileRun = async (runId: string): Promise<void> => {
    await postRunsAction<{ run: RunRecord }>({ action: 'reconcile_run', runId }, 'Run reconciled.', runId);
  };

  const handleRetryFailed = async (
    runId: string,
    concurrency?: number,
    maxOutputTokens?: number
  ): Promise<RunRecord | null> => {
    const res = await postRunsAction<{ run: RunRecord }>(
      { action: 'retry_failed_jobs', runId, concurrency, maxOutputTokens },
      'Failed jobs queued for retry.',
      runId
    );
    return res?.run ?? null;
  };

  const handleRaiseBudgetAndResume = async (
    runId: string,
    newBudgetCapUsd: number
  ): Promise<void> => {
    await postRunsAction<{ run: RunRecord }>(
      { action: 'raise_budget_and_resume', runId, newBudgetCapUsd },
      `Budget cap raised to $${newBudgetCapUsd.toFixed(2)} and run resumed.`,
      runId
    );
  };

  const handlePreviewRetry = async (runId: string): Promise<RetryRunPreviewDto | null> =>
    activeProjectId ? fetchPreviewRetryUi(activeProjectId, runId) : null;

  const handlePreviewRun = async (input: {
    readonly stage?: RunStageUi; readonly protocolVersionId: string;
    readonly provider: LlmProviderName; readonly modelId: string;
    readonly thinkingLevel?: RunThinkingLevel; readonly serviceTier?: ServiceTier;
    readonly temperature?: number; readonly maxOutputTokens?: number; readonly stream?: boolean;
    readonly targetScope: RunTargetScopeUi; readonly maxRecords?: number;
    readonly sampleSeed?: string; readonly primaryRunId?: string;
  }): Promise<Stage1RunPreviewUiDto | null> => {
    const res = await postRunsAction<{ preview: Stage1RunPreviewUiDto }>({ action: 'preview_run', ...input });
    if (res?.preview) { setPreview(res.preview); return res.preview; }
    return null;
  };

  const handleStartRun = async (input: StartStage1RunUiInput): Promise<RunRecord | null> => {
    const label = formatStageLabel(input.stage);
    const providerLabel = formatProviderDisplayLabel(input.provider);
    const res = await postRunsAction<{ run: RunRecord }>({ action: 'start_run', ...input }, `Started ${label} run (${providerLabel} / ${input.modelId}).`);
    if (res?.run) {
      setSelectedRunId(res.run.id);
      if (activeProjectId) await loadProjectData(activeProjectId, res.run.id);
      return res.run;
    }
    return null;
  };

  const handleControlRun = async (runId: string, controlAction: 'PAUSE' | 'RESUME' | 'CANCEL'): Promise<void> => {
    const msg = controlAction === 'CANCEL' ? 'Run cancelled.' : controlAction === 'PAUSE' ? 'Run paused.' : 'Run resumed.';
    await postRunsAction({ action: 'control_run', runId, controlAction }, msg, runId);
  };

  const handleRederiveRun = async (runId: string): Promise<void> => {
    const label = formatStageLabel(overview?.runs.find((r) => r.id === runId)?.stage);
    const res = await postRunsAction<{ summary: { recordsRederived: number; stageResultsCreated: number } }>({ action: 'rederive_run', runId }, undefined, runId);
    if (res?.summary) {
      const msg = `Re-derived ${res.summary.stageResultsCreated} ${label} results offline from ${res.summary.recordsRederived} stored LLM calls.`;
      setNotice(msg); toast.success(msg);
    }
  };

  const handleRecoverNotAssessed = async (runId: string): Promise<void> => {
    const label = formatStageLabel(overview?.runs.find((r) => r.id === runId)?.stage);
    const res = await postRunsAction<{ summary: { checkedCount: number; recoveredCount: number; stillNotAssessedCount: number } }>({ action: 'recover_not_assessed', runId }, undefined, runId);
    if (res?.summary) {
      const s = res.summary;
      const msg = `Recovered ${s.recoveredCount} of ${s.checkedCount} not-assessed ${label} records from stored responses (${s.stillNotAssessedCount} still not assessed).`;
      setNotice(msg); toast.success(msg);
    }
  };

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
  const activeProtocol = protocols[0] ?? null;
  const frozenProtocols = protocols.filter((p) => p.status === 'FROZEN');
  const selectedRun = overview?.runs.find((r) => r.id === selectedRunId) ?? overview?.runs[0] ?? null;

  return {
    projects, activeProject, activeProjectId, protocols, activeProtocol, frozenProtocols,
    overview, selectedRun, selectedRunId, detailViewOpen, preview, systemStatus, busy, error, notice,
    loadAll, handleSelectProject, handleSelectRun, handleOpenBatchMonitor, handleCloseBatchMonitor,
    handlePreviewRun, handleStartRun, handleControlRun, handleRederiveRun, handleRecoverNotAssessed,
    handleReconcileRun, handleRetryFailed, handlePreviewRetry, handleRaiseBudgetAndResume,
  };
}
