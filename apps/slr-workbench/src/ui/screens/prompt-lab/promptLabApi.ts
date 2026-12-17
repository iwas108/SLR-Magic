import type { ModelProfile } from '@slr-magic/contracts';
import type { PromptLabCandidateVersion, PromptLabExperiment } from '@/domain/prompt-lab/critic-loop-policy';
import type { GroundTruthDataset } from '@/domain/prompt-lab/ground-truth-types';

export interface ProjectListItem {
  readonly id: string;
  readonly name: string;
  readonly domainContext: string;
}

export interface ProtocolSummaryItem {
  readonly id: string;
  readonly semver: string;
  readonly status: string;
}

export async function fetchPromptLabProjects(): Promise<ProjectListItem[]> {
  const res = await fetch('/api/projects');
  const json = (await res.json()) as { projects?: ProjectListItem[] };
  return json.projects ?? [];
}

export async function fetchPromptLabWorkspace(projectId: string): Promise<{
  datasets: GroundTruthDataset[];
  experiments: PromptLabExperiment[];
  modelProfiles: ModelProfile[];
  protocolVersions: ProtocolSummaryItem[];
}> {
  const encoded = encodeURIComponent(projectId);
  const [gtRes, plRes] = await Promise.all([
    fetch(`/api/projects/${encoded}/ground-truth`),
    fetch(`/api/projects/${encoded}/prompt-lab`),
  ]);
  const gtJson = (await gtRes.json()) as { datasets?: GroundTruthDataset[]; error?: string };
  const plJson = (await plRes.json()) as {
    experiments?: PromptLabExperiment[];
    modelProfiles?: ModelProfile[];
    protocolVersions?: ProtocolSummaryItem[];
    error?: string;
  };
  if (!gtRes.ok) throw new Error(gtJson.error ?? 'Failed to load ground-truth datasets.');
  if (!plRes.ok) throw new Error(plJson.error ?? 'Failed to load Prompt Lab experiments.');
  return {
    datasets: gtJson.datasets ?? [],
    experiments: plJson.experiments ?? [],
    modelProfiles: plJson.modelProfiles ?? [],
    protocolVersions: plJson.protocolVersions ?? [],
  };
}

export async function postPromptLabGroundTruth(
  projectId: string,
  payload: Record<string, unknown>,
): Promise<{ dataset?: GroundTruthDataset; syncedCount?: number }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/ground-truth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = (await res.json()) as { dataset?: GroundTruthDataset; syncedCount?: number; error?: string };
  if (!res.ok) throw new Error(json.error ?? 'Ground-truth request failed.');
  return json;
}

export interface CriticLoopSummary {
  readonly stoppedReason: string;
  readonly iterationsRun: number;
  readonly bestCandidateId?: string;
  readonly iterationLog?: ReadonlyArray<{
    readonly iteration: number;
    readonly candidateId: string;
    readonly summary: string;
    readonly improved: boolean;
    readonly reason: string;
  }>;
}

export async function postPromptLabAction(
  projectId: string,
  payload: Record<string, unknown>,
): Promise<{
  experiment?: PromptLabExperiment;
  candidate?: PromptLabCandidateVersion;
  stoppedReason?: string;
  iterationsRun?: number;
  bestCandidateId?: string;
  iterationLog?: CriticLoopSummary['iterationLog'];
  deletedId?: string;
}> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/prompt-lab`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = (await res.json()) as {
    experiment?: PromptLabExperiment;
    candidate?: PromptLabCandidateVersion;
    stoppedReason?: string;
    iterationsRun?: number;
    bestCandidateId?: string;
    iterationLog?: CriticLoopSummary['iterationLog'];
    deletedId?: string;
    error?: string;
  };
  if (!res.ok) throw new Error(json.error ?? 'Prompt Lab request failed.');
  return json;
}
