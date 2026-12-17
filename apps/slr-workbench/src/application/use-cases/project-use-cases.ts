import type { PdfishConfig } from '@slr-magic/contracts';
import {
  createProjectEntity,
  renameProjectEntity,
  type Project,
  type ValidationResult,
} from '@/domain/project/project';
import type { ProjectHostingMode } from '@/domain/project/project-isolation';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AuditEventRepositoryPort,
  ClockPort,
  FulltextRepositoryPort,
  ProjectRepositoryPort,
} from '../ports';
import type { ScreeningRepositoryPort } from '../ports/screening-ports';
import { initProjectStageSettings } from './stage-settings-use-cases';

export interface ProjectUseCaseDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
}

export function listProjects(deps: ProjectUseCaseDeps): Project[] {
  return deps.projects.listAll();
}

export function createProject(
  deps: ProjectUseCaseDeps & { readonly screening?: ScreeningRepositoryPort },
  input: {
    readonly name: string;
    readonly description?: string;
    readonly domainContext?: string;
    readonly pdfishConfig?: PdfishConfig;
    readonly hostingMode?: ProjectHostingMode;
    readonly skipStageSettings?: boolean;
  }
): ValidationResult<Project> {
  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  const id = generateUlid(nowMs, deps.clock.randomBytes(10));

  const entityResult = createProjectEntity({
    id,
    name: input.name,
    description: input.description,
    domainContext: input.domainContext,
    pdfishConfig: input.pdfishConfig,
    hostingMode: input.hostingMode,
    nowIso,
  });
  if (!entityResult.ok) {
    return entityResult;
  }

  deps.projects.insert(entityResult.value);
  if (deps.screening && !input.skipStageSettings) {
    initProjectStageSettings({ screening: deps.screening }, entityResult.value.id);
  }
  deps.auditEvents.insertProjectScoped(entityResult.value.id, {
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'PROJECT_CREATED',
    entityType: 'project',
    entityId: entityResult.value.id,
    payloadJson: JSON.stringify({
      name: entityResult.value.name,
      description: entityResult.value.description,
    }),
    createdAt: nowIso,
  });

  return entityResult;
}

export function renameProject(
  deps: ProjectUseCaseDeps,
  input: {
    readonly projectId: string;
    readonly name: string;
    readonly description?: string;
    readonly domainContext?: string;
    readonly pdfishConfig?: PdfishConfig;
    readonly hostingMode?: ProjectHostingMode;
  }
): ValidationResult<Project> {
  const existing = deps.projects.findById(input.projectId);
  if (!existing) {
    return {
      ok: false,
      error: `Project not found (id: ${input.projectId}). Refresh the projects list and try again.`,
    };
  }

  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  const updatedResult = renameProjectEntity(existing, {
    name: input.name,
    description: input.description,
    domainContext: input.domainContext,
    pdfishConfig: input.pdfishConfig,
    hostingMode: input.hostingMode,
    nowIso,
  });
  if (!updatedResult.ok) {
    return updatedResult;
  }

  deps.projects.update(existing.id, updatedResult.value);
  deps.auditEvents.insertProjectScoped(existing.id, {
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'PROJECT_RENAMED',
    entityType: 'project',
    entityId: existing.id,
    payloadJson: JSON.stringify({
      previousName: existing.name,
      newName: updatedResult.value.name,
      description: updatedResult.value.description,
    }),
    createdAt: nowIso,
  });

  return updatedResult;
}

export function deleteProject(
  deps: ProjectUseCaseDeps & {
    readonly fulltexts?: Pick<FulltextRepositoryPort, 'deleteTextsByProject'>;
  },
  input: { readonly projectId: string }
): ValidationResult<{ readonly deletedId: string }> {
  const existing = deps.projects.findById(input.projectId);
  if (!existing) {
    return {
      ok: false,
      error: `Project not found (id: ${input.projectId}). It may have already been deleted.`,
    };
  }

  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  deps.fulltexts?.deleteTextsByProject(existing.id);
  deps.projects.delete(existing.id);

  deps.auditEvents.insertGlobal({
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'PROJECT_DELETED',
    entityType: 'project',
    entityId: existing.id,
    payloadJson: JSON.stringify({ deletedName: existing.name }),
    createdAt: nowIso,
  });

  return { ok: true, value: { deletedId: existing.id } };
}
