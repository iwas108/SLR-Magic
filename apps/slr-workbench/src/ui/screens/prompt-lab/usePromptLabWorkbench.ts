'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ModelProfile } from '@slr-magic/contracts';
import type { CriticLoopConfig, PromptLabExperiment } from '@/domain/prompt-lab/critic-loop-policy';
import type { GroundTruthBinaryLabel, GroundTruthDataset, GroundTruthStage } from '@/domain/prompt-lab/ground-truth-types';
import type { GroundTruthSplitMode } from '@/domain/prompt-lab/prompt-lab-evaluator';
import { safeStorageGet } from '@/ui/lib/workbench-mode';
import {
  fetchPromptLabProjects,
  fetchPromptLabWorkspace,
  postPromptLabAction,
  postPromptLabGroundTruth,
  type CriticLoopSummary,
  type ProjectListItem,
  type ProtocolSummaryItem,
} from './promptLabApi';

export type { ProjectListItem, ProtocolSummaryItem } from './promptLabApi';

export function usePromptLabWorkbench() {
  const [projects, setProjects] = useState<readonly ProjectListItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [datasets, setDatasets] = useState<readonly GroundTruthDataset[]>([]);
  const [experiments, setExperiments] = useState<readonly PromptLabExperiment[]>([]);
  const [modelProfiles, setModelProfiles] = useState<readonly ModelProfile[]>([]);
  const [protocolVersions, setProtocolVersions] = useState<readonly ProtocolSummaryItem[]>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(null);
  const [selectedExperimentId, setSelectedExperimentId] = useState<string | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [evalBusy, setEvalBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastCriticRun, setLastCriticRun] = useState<CriticLoopSummary | null>(null);

  const loadAll = useCallback(async (projectId: string) => {
    setBusy(true);
    setError(null);
    try {
      const data = await fetchPromptLabWorkspace(projectId);
      setDatasets(data.datasets);
      setExperiments(data.experiments);
      setModelProfiles(data.modelProfiles);
      setProtocolVersions(data.protocolVersions);
      setSelectedDatasetId((prev) =>
        prev && data.datasets.some((d) => d.id === prev) ? prev : (data.datasets[0]?.id ?? null)
      );
      setSelectedExperimentId((prev) => {
        const chosen = prev && data.experiments.some((e) => e.id === prev) ? prev : (data.experiments[0]?.id ?? null);
        const exp = data.experiments.find((e) => e.id === chosen);
        setSelectedCandidateId((prevCand) => {
          if (exp && prevCand && exp.candidates.some((c) => c.versionId === prevCand)) return prevCand;
          return exp?.activeCandidateId ?? exp?.candidates[0]?.versionId ?? null;
        });
        return chosen;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load Prompt Lab workspace.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchPromptLabProjects()
      .then((list) => {
        if (!active) return;
        setProjects(list);
        const saved = safeStorageGet('slr.activeProjectId');
        setActiveProjectId(saved && list.some((p) => p.id === saved) ? saved : (list[0]?.id ?? null));
      })
      .catch(() => {
        if (active) setError('Failed to load projects.');
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (activeProjectId) void loadAll(activeProjectId);
  }, [activeProjectId, loadAll]);

  const postGroundTruth = useCallback(async (payload: Record<string, unknown>, okMsg: string) => {
    if (!activeProjectId) return null;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const json = await postPromptLabGroundTruth(activeProjectId, payload);
      await loadAll(activeProjectId);
      if (json.dataset) setSelectedDatasetId(json.dataset.id);
      setNotice(okMsg);
      return json;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ground-truth operation failed.');
      return null;
    } finally {
      setBusy(false);
    }
  }, [activeProjectId, loadAll]);

  const postPromptLab = useCallback(async (payload: Record<string, unknown>, okMsg: string, isEval = false) => {
    if (!activeProjectId) return null;
    if (isEval) setEvalBusy(true); else setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const json = await postPromptLabAction(activeProjectId, payload);
      await loadAll(activeProjectId);
      if (json.experiment) {
        setSelectedExperimentId(json.experiment.id);
        setSelectedCandidateId(json.bestCandidateId ?? json.experiment.activeCandidateId);
      }
      if (json.stoppedReason !== undefined && json.iterationsRun !== undefined) {
        setLastCriticRun({
          stoppedReason: json.stoppedReason,
          iterationsRun: json.iterationsRun,
          bestCandidateId: json.bestCandidateId,
          iterationLog: json.iterationLog,
        });
      }
      setNotice(okMsg);
      return json;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Prompt Lab operation failed.');
      return null;
    } finally {
      if (isEval) setEvalBusy(false); else setBusy(false);
    }
  }, [activeProjectId, loadAll]);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
  const activeDataset = datasets.find((d) => d.id === selectedDatasetId) ?? null;
  const activeExperiment = experiments.find((e) => e.id === selectedExperimentId) ?? null;
  const activeCandidate = activeExperiment?.candidates.find((c) => c.versionId === selectedCandidateId)
    ?? activeExperiment?.candidates[0] ?? null;

  return {
    projects, activeProject, activeProjectId,
    datasets, activeDataset, selectedDatasetId, setSelectedDatasetId,
    experiments, activeExperiment, selectedExperimentId,
    selectExperiment: (id: string) => {
      setSelectedExperimentId(id);
      const exp = experiments.find((e) => e.id === id);
      setSelectedCandidateId(exp?.activeCandidateId ?? exp?.candidates[0]?.versionId ?? null);
    },
    activeCandidate, selectedCandidateId, setSelectedCandidateId,
    modelProfiles, protocolVersions,
    busy, evalBusy, error, notice, lastCriticRun,
    reload: () => (activeProjectId ? loadAll(activeProjectId) : Promise.resolve()),
    createDataset: (input: { name: string; description?: string; stage: GroundTruthStage; source?: 'MANUAL' | 'CSV_IMPORT' | 'JSON_IMPORT'; items?: readonly unknown[]; csvText?: string }) =>
      postGroundTruth({ action: 'create', ...input }, `Created ground-truth dataset "${input.name}".`),
    syncHumanLabels: (stage: GroundTruthStage, opts?: { name?: string; includeTrackA?: boolean; includeTrackB?: boolean; includeReviewDecisions?: boolean }) =>
      postGroundTruth({ action: 'sync_human', stage, ...(opts ?? {}) }, `Synced verified human decisions for ${stage}.`),
    addItemToDataset: (datasetId: string, item: { id?: string; title: string; abstract: string; expectedDecision: GroundTruthBinaryLabel; expectedExclusionCodes?: readonly string[]; rationale?: string }) =>
      postGroundTruth({ action: 'upsert_item', datasetId, item }, item.id ? 'Updated ground-truth item.' : 'Added item to ground-truth dataset.'),
    removeItemFromDataset: (datasetId: string, itemId: string) =>
      postGroundTruth({ action: 'remove_item', datasetId, itemId }, 'Removed item from ground-truth dataset.'),
    deleteDataset: (datasetId: string) =>
      postGroundTruth({ action: 'delete', datasetId }, 'Deleted ground-truth dataset.'),
    createExperiment: (input: { name: string; stage: GroundTruthStage; groundTruthDatasetId: string; protocolVersionId?: string }) =>
      postPromptLab({ action: 'create_experiment', ...input }, `Created Prompt Lab experiment "${input.name}".`),
    deleteExperiment: (experimentId: string) =>
      postPromptLab({ action: 'delete_experiment', experimentId }, 'Deleted Prompt Lab experiment.'),
    addCandidate: (experimentId: string, input: { label: string; systemPrompt: string; userPrompt: string; parentVersionId?: string | null }) =>
      postPromptLab({ action: 'add_candidate', experimentId, ...input }, `Saved candidate "${input.label}".`),
    evaluateCandidate: (experimentId: string, candidateId: string, modelProfileId: string, maxItems?: number, splitMode?: GroundTruthSplitMode) =>
      postPromptLab({ action: 'evaluate', experimentId, candidateId, modelProfileId, ...(maxItems ? { maxItems } : {}), ...(splitMode ? { splitMode } : {}) }, 'Evaluation completed.', true),
    runCriticLoop: (experimentId: string, input: { baseCandidateId: string; evaluatorProfileId: string; criticProfileId?: string; config: CriticLoopConfig; maxItems?: number; splitMode?: GroundTruthSplitMode }) =>
      postPromptLab({ action: 'critic_loop', experimentId, ...input }, 'Critic auto-loop completed.', true),
    promoteCandidate: (experimentId: string, candidateId: string, changeNote?: string, bumpKind?: 'patch' | 'minor' | 'major') =>
      postPromptLab({ action: 'promote', experimentId, candidateId, changeNote, ...(bumpKind ? { bumpKind } : {}) }, 'Promoted prompt candidate to protocol draft.'),
  };
}
