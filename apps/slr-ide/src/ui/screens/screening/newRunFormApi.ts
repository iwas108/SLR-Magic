import type { ModelProfile } from '@slr-magic/contracts';
import type { EnabledStagesConfig } from '@/domain/project/workflow-config';
import type { StageSettingsMapUi } from './newRunFormHelpers';

export interface NewRunBootstrapData {
  readonly stageSettings: StageSettingsMapUi | null;
  readonly modelProfiles: ModelProfile[];
  readonly enabledStages: EnabledStagesConfig | null;
}

export async function fetchNewRunBootstrapData(projectId: string): Promise<NewRunBootstrapData> {
  const [stageSettings, profilesData, cfgData] = await Promise.all([
    fetch(`/api/projects/${projectId}/stage-settings`).then((r) => (r.ok ? (r.json() as Promise<StageSettingsMapUi>) : null)),
    fetch('/api/system/model-profiles').then((r) => (r.ok ? (r.json() as Promise<{ profiles?: ModelProfile[] }>) : null)),
    fetch(`/api/projects/${projectId}/config`).then((r) => (r.ok ? (r.json() as Promise<{ config?: { enabledStages?: EnabledStagesConfig } }>) : null)),
  ]);

  return {
    stageSettings,
    modelProfiles: profilesData?.profiles ?? [],
    enabledStages: cfgData?.config?.enabledStages ?? null,
  };
}
