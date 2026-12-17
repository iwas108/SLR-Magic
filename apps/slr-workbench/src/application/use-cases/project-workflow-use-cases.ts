import {
  DEFAULT_WORKFLOW_CONFIG,
  isStageEnabledInConfig,
  type ProjectWorkflowConfig,
  validateProjectWorkflowConfig,
} from '@/domain/project/workflow-config';
import type { ScreeningStage } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  ProjectRepositoryPort,
} from '../ports';

export function projectWorkflowConfigKey(projectId: string): string {
  return `project.${projectId}.workflow_config.v2`;
}

export interface ProjectWorkflowDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly appSettings: AppSettingsRepositoryPort;
  readonly auditEvents?: AuditEventRepositoryPort;
}

export function getProjectWorkflowConfig(
  deps: Pick<ProjectWorkflowDeps, 'projects' | 'appSettings'>,
  projectId: string
): Result<ProjectWorkflowConfig> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }
  const baseFallback: ProjectWorkflowConfig = {
    ...DEFAULT_WORKFLOW_CONFIG,
    domainContext: project.domainContext ?? DEFAULT_WORKFLOW_CONFIG.domainContext,
  };
  const stored = deps.appSettings.get<unknown>(projectWorkflowConfigKey(projectId));
  if (!stored) {
    return ok(baseFallback);
  }
  const validated = validateProjectWorkflowConfig(stored, baseFallback);
  return validated.ok ? validated : ok(baseFallback);
}

export function updateProjectWorkflowConfig(
  deps: ProjectWorkflowDeps,
  projectId: string,
  patch: unknown
): Result<ProjectWorkflowConfig> {
  const currentRes = getProjectWorkflowConfig(deps, projectId);
  if (!currentRes.ok) return currentRes;

  const validated = validateProjectWorkflowConfig(patch, currentRes.value);
  if (!validated.ok) return validated;

  const nowIso = deps.clock.nowIso();
  const nextConfig: ProjectWorkflowConfig = {
    ...validated.value,
    updatedAt: nowIso,
  };
  deps.appSettings.set(projectWorkflowConfigKey(projectId), nextConfig, nowIso);
  const proj = deps.projects.findById(projectId);
  if (proj && proj.domainContext !== nextConfig.domainContext) {
    deps.projects.update(projectId, {
      ...proj,
      domainContext: nextConfig.domainContext,
      updatedAt: nowIso,
    });
  }
  deps.auditEvents?.insertProjectScoped(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'PROJECT_WORKFLOW_CONFIG_UPDATED',
    entityType: 'project',
    entityId: projectId,
    payloadJson: JSON.stringify({
      reviewType: nextConfig.reviewType,
      domainContext: nextConfig.domainContext,
      enabledStages: nextConfig.enabledStages,
      researchQuestionsCount: nextConfig.researchQuestions.length,
    }),
    createdAt: nowIso,
  });

  return ok(nextConfig);
}

export function isProjectStageEnabled(
  deps: Pick<ProjectWorkflowDeps, 'projects' | 'appSettings'>,
  projectId: string,
  stage: ScreeningStage
): boolean {
  const res = getProjectWorkflowConfig(deps, projectId);
  if (!res.ok) return true;
  return isStageEnabledInConfig(res.value, stage);
}
