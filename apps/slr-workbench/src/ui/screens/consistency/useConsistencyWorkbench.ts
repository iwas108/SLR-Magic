'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ModelProfile } from '@slr-magic/contracts';
import type { BenchSourceKind, ConsistencyBenchRun } from '@/domain/consistency/consistency-bench';
import type { EdgeCaseEntry, EdgeCaseSeverity, EdgeCaseSource } from '@/domain/consistency/edge-case-library';
import type { RollingQcBatch, RollingQcConfig, RollingQcTrend } from '@/domain/consistency/rolling-qc-policy';
import type { TrapCandidate, TrapScoringMode } from '@/domain/consistency/trap-finder';
import type { GroundTruthBinaryLabel, GroundTruthDataset, GroundTruthStage } from '@/domain/prompt-lab/ground-truth-types';
import { safeStorageGet } from '@/ui/lib/workbench-mode';
import {
  fetchConsistencyProjects,
  fetchConsistencyWorkspace,
  postConsistencyAction,
  type ConsistencyProjectItem,
} from './consistencyApi';

export type { ConsistencyProjectItem } from './consistencyApi';

export function useConsistencyWorkbench() {
  const [projects, setProjects] = useState<readonly ConsistencyProjectItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [edgeCases, setEdgeCases] = useState<readonly EdgeCaseEntry[]>([]);
  const [runs, setRuns] = useState<readonly ConsistencyBenchRun[]>([]);
  const [modelProfiles, setModelProfiles] = useState<readonly ModelProfile[]>([]);
  const [datasets, setDatasets] = useState<readonly GroundTruthDataset[]>([]);
  const [qcConfig, setQcConfig] = useState<RollingQcConfig | null>(null);
  const [qcBatches, setQcBatches] = useState<readonly RollingQcBatch[]>([]);
  const [qcTrend, setQcTrend] = useState<RollingQcTrend | null>(null);
  const [traps, setTraps] = useState<readonly TrapCandidate[]>([]);
  const [trapMode, setTrapMode] = useState<TrapScoringMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [benchBusy, setBenchBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async (projectId: string) => {
    setBusy(true);
    setError(null);
    try {
      const data = await fetchConsistencyWorkspace(projectId);
      setEdgeCases(data.edgeCases);
      setRuns(data.runs);
      setModelProfiles(data.modelProfiles);
      setDatasets(data.datasets);
      setQcConfig(data.qcConfig);
      setQcBatches(data.qcBatches);
      setQcTrend(data.qcTrend);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load Consistency & QC workspace.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchConsistencyProjects()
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
    setTraps([]);
    setTrapMode(null);
    if (activeProjectId) void loadAll(activeProjectId);
  }, [activeProjectId, loadAll]);

  const postAction = useCallback(
    async <T,>(
      endpoint: 'edge-cases' | 'consistency-bench' | 'rolling-qc',
      payload: Record<string, unknown>,
      okMsg: string,
      isBench = false,
    ): Promise<T | null> => {
      if (!activeProjectId) return null;
      if (isBench) setBenchBusy(true); else setBusy(true);
      setError(null);
      setNotice(null);
      try {
        const json = await postConsistencyAction<T>(activeProjectId, endpoint, payload);
        await loadAll(activeProjectId);
        setNotice(okMsg);
        return json;
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Operation failed.');
        return null;
      } finally {
        if (isBench) setBenchBusy(false); else setBusy(false);
      }
    },
    [activeProjectId, loadAll]
  );

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  return {
    activeProject, activeProjectId,
    edgeCases, runs, modelProfiles, datasets,
    qcConfig, qcBatches, qcTrend,
    traps, trapMode, busy, benchBusy, error, notice,
    reload: () => (activeProjectId ? loadAll(activeProjectId) : Promise.resolve()),
    pinEdgeCase: (item: { title: string; abstract: string; stage: GroundTruthStage; expectedDecision?: GroundTruthBinaryLabel | null; source?: EdgeCaseSource; severity?: EdgeCaseSeverity; reason?: string; recordId?: string | null }) =>
      postAction('edge-cases', { action: 'pin', item }, `Pinned edge case "${item.title}".`),
    removeEdgeCase: (edgeCaseId: string) =>
      postAction('edge-cases', { action: 'remove', edgeCaseId }, 'Removed edge case.'),
    harvestEdgeCases: async (stage: GroundTruthStage) => {
      const res = await postAction<{ addedCount: number }>('edge-cases', { action: 'harvest', stage }, 'Harvested edge cases.');
      if (res) setNotice(`Harvested edge cases for ${stage} (${res.addedCount} new).`);
    },
    exportEdgeCasesToGt: (stage: GroundTruthStage, name?: string) =>
      postAction('edge-cases', { action: 'export_ground_truth', stage, name }, 'Exported labeled edge cases to Ground Truth.'),
    findTraps: async (input: { stage: GroundTruthStage; datasetId?: string; embeddingProfileId?: string }) => {
      const res = await postAction<{ traps: TrapCandidate[]; scoringMode: TrapScoringMode; warning?: string }>(
        'edge-cases',
        { action: 'find_traps', ...input },
        'Boundary trap scan completed.'
      );
      if (res) {
        setTraps(res.traps ?? []);
        setTrapMode(res.scoringMode);
        if (res.warning) setNotice(res.warning);
      }
    },
    runIntraBench: (input: { name: string; stage: GroundTruthStage; sourceKind: BenchSourceKind; datasetId?: string; modelProfileId: string; repeatCount: number; temperatureOverride?: number }) =>
      postAction('consistency-bench', { action: 'run_intra', ...input }, `Completed ${input.repeatCount}-run stability benchmark.`, true),
    runInterBench: (input: { name: string; stage: GroundTruthStage; sourceKind: BenchSourceKind; datasetId?: string; modelProfileIds: readonly string[]; enforceSamePeerClass: boolean }) =>
      postAction('consistency-bench', { action: 'run_inter', ...input }, 'Completed K-model comparison matrix.', true),
    deleteBenchRun: (runId: string) =>
      postAction('consistency-bench', { action: 'delete', runId }, 'Deleted consistency run.'),
    updateQcConfig: (config: RollingQcConfig) =>
      postAction('rolling-qc', { action: 'update_config', config }, 'Updated Rolling QC thresholds.'),
    drawQcBatch: (input: { stage: GroundTruthStage; sampleSize?: number; seed?: string }) =>
      postAction('rolling-qc', { action: 'draw_batch', ...input }, 'Drew seeded Rolling QC batch.'),
    recordQcReview: (batchId: string, recordId: string, humanDecision: GroundTruthBinaryLabel, humanRationale?: string) =>
      postAction('rolling-qc', { action: 'record_review', batchId, recordId, humanDecision, humanRationale }, 'Recorded spot-check review.'),
    promoteQcFn: (batchId: string, recordId: string, rationale?: string) =>
      postAction('rolling-qc', { action: 'promote_fn', batchId, recordId, rationale }, 'Promoted false negative to human include decision.'),
  };
}
