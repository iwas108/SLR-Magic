import type { ModelProfile } from '@slr-magic/contracts';
import { validateModelProfileInput } from '@/domain/llm/model-profile-policy';
import type { StageGroup } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
} from '../ports';

export const MODEL_PROFILES_SETTINGS_KEY = 'llm.model_profiles.v2';

export function projectStageProfilesKey(projectId: string): string {
  return `project.${projectId}.stage_model_profiles.v2`;
}

export function runProfileSnapshotKey(runId: string): string {
  return `screening.run_profile.${runId}`;
}

export interface ModelProfilesDeps {
  readonly appSettings: AppSettingsRepositoryPort;
  readonly clock: ClockPort;
  readonly auditEvents?: AuditEventRepositoryPort;
}

export function listModelProfiles(
  deps: { readonly appSettings: AppSettingsRepositoryPort }
): ModelProfile[] {
  const stored = deps.appSettings.get<unknown>(MODEL_PROFILES_SETTINGS_KEY);
  if (!Array.isArray(stored)) return [];
  const valid: ModelProfile[] = [];
  for (const item of stored) {
    const res = validateModelProfileInput(item);
    if (res.ok) {
      valid.push(res.value);
    }
  }
  return valid;
}

export function getModelProfileById(
  deps: { readonly appSettings: AppSettingsRepositoryPort },
  profileId: string
): ModelProfile | null {
  return listModelProfiles(deps).find((p) => p.id === profileId) ?? null;
}

export function upsertModelProfile(
  deps: ModelProfilesDeps,
  rawInput: unknown
): Result<ModelProfile> {
  const fallbackId = generateUlid(
    deps.clock.nowMs(),
    deps.clock.randomBytes(10)
  );
  const validated = validateModelProfileInput(rawInput, fallbackId);
  if (!validated.ok) return validated;

  const existing = listModelProfiles(deps);
  const idx = existing.findIndex((p) => p.id === validated.value.id);
  const nextList =
    idx >= 0
      ? existing.map((p, i) => (i === idx ? validated.value : p))
      : [...existing, validated.value];

  const nowIso = deps.clock.nowIso();
  deps.appSettings.set(MODEL_PROFILES_SETTINGS_KEY, nextList, nowIso);
  deps.auditEvents?.insertGlobal({
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'MODEL_PROFILE_SAVED',
    entityType: 'model_profile',
    entityId: validated.value.id,
    payloadJson: JSON.stringify({
      id: validated.value.id,
      provider: validated.value.provider,
      modelId: validated.value.modelId,
      label: validated.value.label,
    }),
    createdAt: nowIso,
  });

  return ok(validated.value);
}

export function deleteModelProfile(
  deps: ModelProfilesDeps,
  profileId: string
): Result<{ readonly deletedId: string }> {
  const existing = listModelProfiles(deps);
  const target = existing.find((p) => p.id === profileId);
  if (!target) {
    return err('NOT_FOUND', `Model profile not found (id: ${profileId}).`);
  }
  const nextList = existing.filter((p) => p.id !== profileId);
  const nowIso = deps.clock.nowIso();
  deps.appSettings.set(MODEL_PROFILES_SETTINGS_KEY, nextList, nowIso);
  deps.auditEvents?.insertGlobal({
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'MODEL_PROFILE_DELETED',
    entityType: 'model_profile',
    entityId: profileId,
    payloadJson: JSON.stringify({
      id: profileId,
      provider: target.provider,
      modelId: target.modelId,
    }),
    createdAt: nowIso,
  });

  return ok({ deletedId: profileId });
}

export function getProjectStageModelProfileIds(
  deps: { readonly appSettings: AppSettingsRepositoryPort },
  projectId: string
): Partial<Record<StageGroup, string>> {
  const raw = deps.appSettings.get<unknown>(projectStageProfilesKey(projectId));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const rec = raw as Record<string, unknown>;
  const out: Partial<Record<StageGroup, string>> = {};
  for (const grp of ['STAGE_1', 'STAGES_2_4', 'STAGE_4'] as const) {
    if (typeof rec[grp] === 'string' && rec[grp].trim()) {
      out[grp] = rec[grp].trim();
    }
  }
  return out;
}

export function getProjectStageModelProfiles(
  deps: { readonly appSettings: AppSettingsRepositoryPort },
  projectId: string
): Partial<Record<StageGroup, ModelProfile>> {
  const ids = getProjectStageModelProfileIds(deps, projectId);
  const profiles = listModelProfiles(deps);
  const out: Partial<Record<StageGroup, ModelProfile>> = {};
  for (const grp of ['STAGE_1', 'STAGES_2_4', 'STAGE_4'] as const) {
    const id = ids[grp];
    if (!id) continue;
    const found = profiles.find((p) => p.id === id);
    if (found) out[grp] = found;
  }
  return out;
}

export function setProjectStageModelProfileId(
  deps: {
    readonly appSettings: AppSettingsRepositoryPort;
    readonly clock: ClockPort;
  },
  projectId: string,
  stageGroup: StageGroup,
  profileId: string | null
): void {
  const current = getProjectStageModelProfileIds(deps, projectId);
  const next: Partial<Record<StageGroup, string>> = { ...current };
  if (profileId && profileId.trim()) {
    next[stageGroup] = profileId.trim();
  } else {
    delete next[stageGroup];
  }
  deps.appSettings.set(
    projectStageProfilesKey(projectId),
    next,
    deps.clock.nowIso()
  );
}

export function saveRunModelProfileSnapshot(
  deps: {
    readonly appSettings: AppSettingsRepositoryPort;
    readonly clock: ClockPort;
  },
  runId: string,
  profile: ModelProfile
): void {
  deps.appSettings.set(runProfileSnapshotKey(runId), profile, deps.clock.nowIso());
}

export function getRunModelProfileSnapshot(
  deps: { readonly appSettings: AppSettingsRepositoryPort },
  runId: string
): ModelProfile | null {
  const raw = deps.appSettings.get<unknown>(runProfileSnapshotKey(runId));
  if (!raw) return null;
  const res = validateModelProfileInput(raw);
  return res.ok ? res.value : null;
}
