import {
  validateHostingMode,
  type ProjectHostingMode,
} from '../project/project-isolation';

export type RcloneSyncMode = 'COPY_VERBATIM' | 'SYNC_VERBATIM' | 'DRY_RUN';

export interface RcloneSyncConfig {
  enabled: boolean;
  remoteName: string;
  remotePath: string;
  mode: RcloneSyncMode;
  bandwidthLimitKbps?: number;
}

export interface HostingBindingConfig {
  mode: ProjectHostingMode;
  port: number;
  lanWarningAcknowledged: boolean;
}

export interface ResolvedHostingBinding {
  host: '127.0.0.1' | '0.0.0.0';
  port: number;
  mode: ProjectHostingMode;
}

export interface RcloneExecResult {
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  commandArgs: string[];
}

export type RcloneExecFn = (args: string[]) => Promise<RcloneExecResult>;

const UNSAFE_SHELL_CHARS = /[;&|`$()<>\r\n\\'"]/;
const VALID_REMOTE_NAME = /^[a-zA-Z0-9_-]{1,64}$/;

export function validateRcloneRemoteTarget(
  remoteName: string,
  remotePath: string,
): { valid: true } | { valid: false; reason: string } {
  const trimmedName = remoteName.trim();
  const trimmedPath = remotePath.trim();

  if (!VALID_REMOTE_NAME.test(trimmedName)) {
    return {
      valid: false,
      reason: 'Remote name must be 1-64 alphanumeric, underscore, or hyphen characters.',
    };
  }
  if (!trimmedPath) {
    return { valid: false, reason: 'Remote path must not be empty.' };
  }
  if (UNSAFE_SHELL_CHARS.test(trimmedPath) || trimmedPath.includes('..')) {
    return {
      valid: false,
      reason: 'Remote path contains disallowed characters or path traversal.',
    };
  }
  return { valid: true };
}

export function buildRcloneCommandArgs(
  localSourceDir: string,
  config: RcloneSyncConfig,
): string[] {
  if (!config.enabled) {
    throw new Error('Opt-in rclone sync is disabled. Enable rclone sync explicitly first.');
  }
  const cleanLocal = localSourceDir.trim();
  if (!cleanLocal || UNSAFE_SHELL_CHARS.test(cleanLocal)) {
    throw new Error('Invalid local source directory for rclone sync.');
  }

  const check = validateRcloneRemoteTarget(config.remoteName, config.remotePath);
  if (!check.valid) {
    throw new Error(check.reason);
  }

  const verb = config.mode === 'SYNC_VERBATIM' ? 'sync' : 'copy';
  const target = `${config.remoteName.trim()}:${config.remotePath.trim()}`;
  const args = [verb, cleanLocal, target, '--checksum', '--verbose'];

  if (config.mode === 'DRY_RUN') {
    args.push('--dry-run');
  }
  if (
    typeof config.bandwidthLimitKbps === 'number' &&
    Number.isFinite(config.bandwidthLimitKbps) &&
    config.bandwidthLimitKbps > 0
  ) {
    args.push('--bwlimit', `${Math.floor(config.bandwidthLimitKbps)}k`);
  }

  return args;
}

export function resolveHostingBindHost(config: HostingBindingConfig): ResolvedHostingBinding {
  const modeResult = validateHostingMode(config.mode);
  if (!modeResult.ok) {
    throw new Error(modeResult.error);
  }
  const mode = modeResult.value;
  if (!Number.isInteger(config.port) || config.port < 1024 || config.port > 65535) {
    throw new Error(`Hosting port must be an integer between 1024 and 65535 (got ${config.port}).`);
  }

  if (mode === 'lan') {
    if (!config.lanWarningAcknowledged) {
      throw new Error(
        'LAN hosting (0.0.0.0) requires explicit acknowledgment of local network exposure.',
      );
    }
    return { host: '0.0.0.0', port: config.port, mode };
  }

  return { host: '127.0.0.1', port: config.port, mode };
}
