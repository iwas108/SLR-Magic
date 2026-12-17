import type { ModelProfile } from '@slr-magic/contracts';
import type { ProjectStageSettings, RunThinkingLevel, ServiceTier } from '@/domain/screening/types';

export type StageGroupKey = 'STAGE_1' | 'STAGES_2_4' | 'STAGE_4';

export interface StageSettingsApiResponse {
  projectName?: string | null;
  stage1: ProjectStageSettings | null;
  stages24: ProjectStageSettings | null;
  stage4: ProjectStageSettings | null;
  stageProfiles?: Record<string, ModelProfile | undefined>;
  history1?: ProjectStageSettings[];
  history24?: ProjectStageSettings[];
  history4?: ProjectStageSettings[];
}

export async function fetchStageSettingsAndProfiles(projectId: string): Promise<{
  stageData: StageSettingsApiResponse | null;
  profiles: ModelProfile[];
}> {
  const [stageRes, profilesRes] = await Promise.all([
    fetch(`/api/projects/${encodeURIComponent(projectId)}/stage-settings`),
    fetch('/api/system/model-profiles'),
  ]);
  const stageData = stageRes.ok ? ((await stageRes.json()) as StageSettingsApiResponse) : null;
  const profilesData = profilesRes.ok ? ((await profilesRes.json()) as { profiles?: ModelProfile[] }) : null;
  return { stageData, profiles: profilesData?.profiles ?? [] };
}

export async function saveStageGroupSettings(
  projectId: string,
  stageGroup: StageGroupKey,
  settings: {
    modelId: string;
    serviceTier: ServiceTier;
    thinkingLevel: RunThinkingLevel;
    maxOutputTokens: number;
    stream: boolean;
    provider?: ModelProfile['provider'];
    modelProfileId: string | null;
    changeReason?: string;
  }
): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/stage-settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stageGroup, settings }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Failed to update stage settings');
  }
}

export async function initStageSettingsDefaults(projectId: string): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/stage-settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'init' }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Failed to initialize stage settings (${res.status})`);
  }
}
