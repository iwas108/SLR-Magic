import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  ProjectRepositoryPort,
} from '@/application/ports';
import type { ProjectHostingMode } from '@/domain/project/project-isolation';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import {
  buildRcloneCommandArgs,
  resolveHostingBindHost,
  type RcloneExecFn,
  type RcloneExecResult,
  type RcloneSyncConfig,
  type ResolvedHostingBinding,
} from '@/domain/sync/rclone-and-hosting';

export interface HostingAndSyncDeps {
  readonly projects: ProjectRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly clock: ClockPort;
  readonly appSettings?: AppSettingsRepositoryPort;
  readonly rcloneExec?: RcloneExecFn;
}

const HOSTING_PORT_PREFIX = 'project.';
const HOSTING_PORT_SUFFIX = '.hosting_port';

export function buildHostingLaunchCommand(binding: ResolvedHostingBinding): string {
  return `npm --workspace=@slr-magic/workbench run start -- --hostname ${binding.host} --port ${binding.port}`;
}

export function getProjectHosting(
  deps: Pick<HostingAndSyncDeps, 'projects' | 'appSettings'>,
  projectId: string
): Result<{ readonly binding: ResolvedHostingBinding; readonly launchCommand: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (${projectId}).`);
  }
  const savedPort = deps.appSettings?.get<number>(
    `${HOSTING_PORT_PREFIX}${projectId}${HOSTING_PORT_SUFFIX}`
  );
  const mode: ProjectHostingMode = project.hostingMode === 'lan' ? 'lan' : 'loopback';
  const port = typeof savedPort === 'number' && Number.isInteger(savedPort) ? savedPort : 3000;
  const binding: ResolvedHostingBinding = {
    mode,
    host: mode === 'lan' ? '0.0.0.0' : '127.0.0.1',
    port,
  };
  return ok({ binding, launchCommand: buildHostingLaunchCommand(binding) });
}

export function configureProjectHosting(
  deps: Pick<HostingAndSyncDeps, 'projects' | 'auditEvents' | 'clock' | 'appSettings'>,
  input: {
    readonly projectId: string;
    readonly mode: ProjectHostingMode;
    readonly port: number;
    readonly lanWarningAcknowledged: boolean;
  },
): Result<ResolvedHostingBinding> {
  const project = deps.projects.findById(input.projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (${input.projectId}).`);
  }

  let binding: ResolvedHostingBinding;
  try {
    binding = resolveHostingBindHost({
      mode: input.mode,
      port: input.port,
      lanWarningAcknowledged: input.lanWarningAcknowledged,
    });
  } catch (error) {
    return err('VALIDATION_ERROR', (error as Error).message);
  }

  const now = deps.clock.nowIso();
  deps.projects.update(project.id, {
    ...project,
    hostingMode: binding.mode,
    updatedAt: now,
  });
  deps.appSettings?.set(
    `${HOSTING_PORT_PREFIX}${project.id}${HOSTING_PORT_SUFFIX}`,
    binding.port,
    now
  );

  deps.auditEvents.insertProjectScoped(project.id, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'PROJECT_HOSTING_UPDATED',
    entityType: 'project',
    entityId: project.id,
    payloadJson: JSON.stringify(binding),
    createdAt: now,
  });

  return ok(binding);
}

export async function runProjectRcloneSync(
  deps: HostingAndSyncDeps,
  input: {
    readonly projectId: string;
    readonly localSourceDir: string;
    readonly config: RcloneSyncConfig;
  },
): Promise<Result<RcloneExecResult>> {
  const project = deps.projects.findById(input.projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (${input.projectId}).`);
  }

  let args: string[];
  try {
    args = buildRcloneCommandArgs(input.localSourceDir, input.config);
  } catch (error) {
    return err('VALIDATION_ERROR', (error as Error).message);
  }

  if (!deps.rcloneExec) {
    return err('CONFLICT', 'rclone executor is not configured.');
  }
  const result = await deps.rcloneExec(args);
  const now = deps.clock.nowIso();

  deps.auditEvents.insertProjectScoped(project.id, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: result.ok ? 'RCLONE_SYNC_COMPLETED' : 'RCLONE_SYNC_FAILED',
    entityType: 'project',
    entityId: project.id,
    payloadJson: JSON.stringify({
      mode: input.config.mode,
      remoteName: input.config.remoteName,
      remotePath: input.config.remotePath,
      exitCode: result.exitCode,
      ok: result.ok,
    }),
    createdAt: now,
  });

  if (!result.ok) {
    return err('CONFLICT', `rclone sync failed (exit ${result.exitCode}): ${result.stderr}`);
  }
  return ok(result);
}
