import type { ModelProfile } from '@slr-magic/contracts';
import type { ConsistencyBenchRun } from '@/domain/consistency/consistency-bench';
import type { EdgeCaseEntry } from '@/domain/consistency/edge-case-library';
import type { RollingQcBatch, RollingQcConfig, RollingQcTrend } from '@/domain/consistency/rolling-qc-policy';
import type { GroundTruthDataset } from '@/domain/prompt-lab/ground-truth-types';

export interface ConsistencyProjectItem {
  readonly id: string;
  readonly name: string;
}

export interface ConsistencyWorkspacePayload {
  edgeCases: EdgeCaseEntry[];
  runs: ConsistencyBenchRun[];
  modelProfiles: ModelProfile[];
  datasets: GroundTruthDataset[];
  qcConfig: RollingQcConfig | null;
  qcBatches: RollingQcBatch[];
  qcTrend: RollingQcTrend | null;
}

export async function fetchConsistencyProjects(): Promise<ConsistencyProjectItem[]> {
  const res = await fetch('/api/projects');
  const json = (await res.json()) as { projects?: ConsistencyProjectItem[] };
  return json.projects ?? [];
}

export async function fetchConsistencyWorkspace(projectId: string): Promise<ConsistencyWorkspacePayload> {
  const encoded = encodeURIComponent(projectId);
  const [ecRes, cbRes, qcRes] = await Promise.all([
    fetch(`/api/projects/${encoded}/edge-cases`),
    fetch(`/api/projects/${encoded}/consistency-bench`),
    fetch(`/api/projects/${encoded}/rolling-qc`),
  ]);
  const ecJson = (await ecRes.json()) as { edgeCases?: EdgeCaseEntry[]; error?: string };
  const cbJson = (await cbRes.json()) as {
    runs?: ConsistencyBenchRun[];
    modelProfiles?: ModelProfile[];
    datasets?: GroundTruthDataset[];
    error?: string;
  };
  const qcJson = (await qcRes.json()) as {
    config?: RollingQcConfig;
    batches?: RollingQcBatch[];
    trend?: RollingQcTrend;
    error?: string;
  };
  if (!ecRes.ok) throw new Error(ecJson.error ?? 'Failed to load edge cases.');
  if (!cbRes.ok) throw new Error(cbJson.error ?? 'Failed to load consistency runs.');
  if (!qcRes.ok) throw new Error(qcJson.error ?? 'Failed to load Rolling QC.');
  return {
    edgeCases: ecJson.edgeCases ?? [],
    runs: cbJson.runs ?? [],
    modelProfiles: cbJson.modelProfiles ?? [],
    datasets: cbJson.datasets ?? [],
    qcConfig: qcJson.config ?? null,
    qcBatches: qcJson.batches ?? [],
    qcTrend: qcJson.trend ?? null,
  };
}

export async function postConsistencyAction<T>(
  projectId: string,
  endpoint: 'edge-cases' | 'consistency-bench' | 'rolling-qc',
  payload: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `Request to ${endpoint} failed.`);
  return json;
}
