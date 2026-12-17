import path from 'node:path';
import { z } from 'zod';
import {
  buildHostingLaunchCommand,
  configureProjectHosting,
  getProjectHosting,
  runProjectRcloneSync,
} from '@/application/use-cases/hosting-and-sync-use-cases';
import { getDefaultContainer } from '@/infra/container';
import { getBackupRoot, getDataRoot } from '@/infra/paths/workspace-paths';
import { defaultRcloneExec } from '@/infra/sync/rclone-runner';
import { badRequest, failureResponse, parseBody } from './v2-route-helpers';

const HostingBodySchema = z.object({
  mode: z.enum(['loopback', 'lan', '0.0.0.0']),
  port: z.number().int().default(3000),
  lanWarningAcknowledged: z.boolean().default(false),
});

/** GET: returns saved per-project hosting mode, port, and startup launch command. */
export async function handleGetHosting(projectId: string): Promise<Response> {
  const container = await getDefaultContainer();
  const result = getProjectHosting(container, projectId);
  if (!result.ok) return failureResponse(result);
  return Response.json(result.value);
}

/** POST: persists per-project hosting mode. LAN (`0.0.0.0`) requires explicit acknowledgment. */
export async function handleConfigureHosting(
  request: Request,
  projectId: string
): Promise<Response> {
  const body = await parseBody(request, HostingBodySchema);
  if (!body.ok) return body.response;

  const container = await getDefaultContainer();
  const result = configureProjectHosting(container, {
    projectId,
    mode: body.data.mode === 'loopback' ? 'loopback' : 'lan',
    port: body.data.port ?? 3000,
    lanWarningAcknowledged: body.data.lanWarningAcknowledged ?? false,
  });
  if (!result.ok) return failureResponse(result);
  return Response.json({
    binding: result.value,
    launchCommand: buildHostingLaunchCommand(result.value),
    note: 'Hosting mode is persisted per project and applies when launching Workbench with the CLI command below.',
  });
}

const RcloneBodySchema = z.object({
  localSourceDir: z.string().optional(),
  config: z.object({
    enabled: z.boolean().default(false),
    remoteName: z.string(),
    remotePath: z.string(),
    mode: z.enum(['COPY_VERBATIM', 'SYNC_VERBATIM', 'DRY_RUN']).default('DRY_RUN'),
    bandwidthLimitKbps: z.number().positive().optional(),
  }),
});

function isWithin(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Resolves the rclone source directory. It must stay inside the IDE backup or data
 * roots so a (possibly LAN-exposed) client can never sync arbitrary host paths.
 * Forward slashes are used because the domain arg-builder rejects backslashes.
 */
export function resolveRcloneSourceDir(requested: string | undefined): string | null {
  const backupRoot = getBackupRoot();
  const resolved = path.resolve(backupRoot, requested?.trim() ?? '');
  const allowed = isWithin(backupRoot, resolved) || isWithin(getDataRoot(), resolved);
  return allowed ? resolved.replace(/\\/g, '/') : null;
}

/** POST: opt-in verbatim rclone copy/sync (`shell: false`); disabled unless `config.enabled`. */
export async function handleRcloneSync(
  request: Request,
  projectId: string
): Promise<Response> {
  const body = await parseBody(request, RcloneBodySchema);
  if (!body.ok) return body.response;

  const localSourceDir = resolveRcloneSourceDir(body.data.localSourceDir);
  if (!localSourceDir) {
    return badRequest('localSourceDir must be inside the IDE backup or data directory.');
  }

  const container = await getDefaultContainer();
  const result = await runProjectRcloneSync(
    { ...container, rcloneExec: defaultRcloneExec },
    {
      projectId,
      localSourceDir,
      config: {
        enabled: body.data.config.enabled ?? false,
        remoteName: body.data.config.remoteName,
        remotePath: body.data.config.remotePath,
        mode: body.data.config.mode ?? 'DRY_RUN',
        bandwidthLimitKbps: body.data.config.bandwidthLimitKbps,
      },
    }
  );
  if (!result.ok) return failureResponse(result);
  return Response.json({
    ok: true,
    exitCode: result.value.exitCode,
    stdout: result.value.stdout,
    stderr: result.value.stderr,
    commandArgs: result.value.commandArgs,
  });
}
