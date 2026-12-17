import fs from 'node:fs';
import path from 'node:path';
import type { PdfishConfig } from '@slr-magic/contracts';
import {
  createProjectEntity,
  renameProjectEntity,
  type Project,
  type ValidationResult,
} from '@/domain/project/project';
import type { ProjectHostingMode } from '@/domain/project/project-isolation';
import { generateUlid } from '@/domain/shared/ulid';
import { getResolvedPdfRoot } from './pdf-storage-config';
import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  FulltextRepositoryPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
} from '../ports';
import type { ScreeningRepositoryPort } from '../ports/screening-ports';
import { initProjectStageSettings } from './stage-settings-use-cases';

export interface ProjectUseCaseDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
}

export interface ProjectSummaryDto extends Project {
  readonly recordCount?: number;
  readonly activeProtocolSemver?: string | null;
  readonly activeProtocolStatus?: string | null;
  readonly reviewType?: string | null;
}

export function listProjects(deps: ProjectUseCaseDeps): Project[] {
  return deps.projects.listAll();
}

export function listProjectsWithSummary(
  deps: ProjectUseCaseDeps & {
    readonly protocols?: ProtocolRepositoryPort;
    readonly identification?: IdentificationRepositoryPort;
    readonly appSettings?: AppSettingsRepositoryPort;
  }
): ProjectSummaryDto[] {
  return deps.projects.listAll().map((p) => {
    const versions = deps.protocols?.listByProject(p.id) ?? [];
    const active = versions.find((v) => v.status === 'FROZEN') ?? versions[0] ?? null;
    const canonicalCount = deps.identification
      ? deps.identification.listRecords(p.id).filter((r) => r.canonicalIntoId === null).length
      : undefined;
    const wf = deps.appSettings?.get<{ reviewType?: string }>(`project.${p.id}.workflow_config.v2`);
    return {
      ...p,
      ...(canonicalCount !== undefined ? { recordCount: canonicalCount } : {}),
      activeProtocolSemver: active?.semver ?? null,
      activeProtocolStatus: active?.status ?? null,
      reviewType: wf?.reviewType ?? null,
    };
  });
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
    readonly appSettings?: AppSettingsRepositoryPort;
    readonly screening?: Pick<ScreeningRepositoryPort, 'listRuns'>;
  },
  input: { readonly projectId: string; readonly deleteLocalPdfs?: boolean }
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
  const runs = deps.screening?.listRuns(existing.id) ?? [];
  for (const run of runs) {
    deps.appSettings?.deleteKey?.(`screening.run_profile.${run.id}`);
  }
  deps.appSettings?.deleteByPrefix?.(`project.${existing.id}.`);
  deps.appSettings?.deleteKey?.(`snowball.pre_draw_blind_lock.${existing.id}`);
  deps.appSettings?.deleteKey?.(`identification.dedupe_candidates.${existing.id}`);

  deps.fulltexts?.deleteTextsByProject(existing.id);
  deps.projects.delete(existing.id);

  if (input.deleteLocalPdfs) {
    const projectPdfDir = path.resolve(getResolvedPdfRoot(), 'pdfs', existing.id);
    const pdfsBase = path.resolve(getResolvedPdfRoot(), 'pdfs');
    if (projectPdfDir.startsWith(pdfsBase + path.sep) && fs.existsSync(projectPdfDir)) {
      fs.rmSync(projectPdfDir, { recursive: true, force: true });
    }
  }

  deps.auditEvents.insertGlobal({
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'PROJECT_DELETED',
    entityType: 'project',
    entityId: existing.id,
    payloadJson: JSON.stringify({ deletedName: existing.name, deleteLocalPdfs: Boolean(input.deleteLocalPdfs) }),
    createdAt: nowIso,
  });

  return { ok: true, value: { deletedId: existing.id } };
}
