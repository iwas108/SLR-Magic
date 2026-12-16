import { describe, expect, it } from 'vitest';
import type { ProjectHostingMode } from '../project/project-isolation';
import {
  buildRcloneCommandArgs,
  resolveHostingBindHost,
  validateRcloneRemoteTarget,
} from '../sync/rclone-and-hosting';

describe('WP-021: rclone-and-hosting domain rules', () => {
  it('validates remote targets and blocks shell metacharacters or traversal', () => {
    expect(validateRcloneRemoteTarget('gdrive_slr', 'backups/project-1')).toEqual({
      valid: true,
    });
    expect(validateRcloneRemoteTarget('bad remote!', 'path').valid).toBe(false);
    expect(validateRcloneRemoteTarget('gdrive', '').valid).toBe(false);
    expect(validateRcloneRemoteTarget('gdrive', 'a;rm -rf /').valid).toBe(false);
    expect(validateRcloneRemoteTarget('gdrive', '../secrets').valid).toBe(false);
  });

  it('builds verbatim rclone args only when explicitly enabled', () => {
    expect(() =>
      buildRcloneCommandArgs('/data/exports', {
        enabled: false,
        remoteName: 'gdrive',
        remotePath: 'slr',
        mode: 'COPY_VERBATIM',
      }),
    ).toThrow(/disabled/);

    expect(() =>
      buildRcloneCommandArgs('/data/exports;whoami', {
        enabled: true,
        remoteName: 'gdrive',
        remotePath: 'slr',
        mode: 'COPY_VERBATIM',
      }),
    ).toThrow(/Invalid local source/);

    expect(
      buildRcloneCommandArgs('/data/exports', {
        enabled: true,
        remoteName: 'gdrive',
        remotePath: 'slr/v2',
        mode: 'SYNC_VERBATIM',
        bandwidthLimitKbps: 2048,
      }),
    ).toEqual(['sync', '/data/exports', 'gdrive:slr/v2', '--checksum', '--verbose', '--bwlimit', '2048k']);

    expect(
      buildRcloneCommandArgs('/data/exports', {
        enabled: true,
        remoteName: 'gdrive',
        remotePath: 'slr/v2',
        mode: 'DRY_RUN',
      }),
    ).toEqual(['copy', '/data/exports', 'gdrive:slr/v2', '--checksum', '--verbose', '--dry-run']);

    expect(
      buildRcloneCommandArgs('/data/exports', {
        enabled: true,
        remoteName: 'gdrive',
        remotePath: 'slr/v2',
        mode: 'COPY_VERBATIM',
      }),
    ).toEqual(['copy', '/data/exports', 'gdrive:slr/v2', '--checksum', '--verbose']);

    expect(() =>
      buildRcloneCommandArgs('/data/exports', {
        enabled: true,
        remoteName: 'bad remote!',
        remotePath: 'slr/v2',
        mode: 'COPY_VERBATIM',
      }),
    ).toThrow(/alphanumeric/);
  });

  it('resolves loopback by default and requires explicit acknowledgment for LAN', () => {
    expect(
      resolveHostingBindHost({
        mode: 'loopback',
        port: 3001,
        lanWarningAcknowledged: false,
      }),
    ).toEqual({ host: '127.0.0.1', port: 3001, mode: 'loopback' });

    expect(() =>
      resolveHostingBindHost({
        mode: 'lan',
        port: 3001,
        lanWarningAcknowledged: false,
      }),
    ).toThrow(/explicit acknowledgment/);

    expect(
      resolveHostingBindHost({
        mode: 'lan',
        port: 3001,
        lanWarningAcknowledged: true,
      }),
    ).toEqual({ host: '0.0.0.0', port: 3001, mode: 'lan' });

    expect(() =>
      resolveHostingBindHost({
        mode: 'loopback',
        port: 80,
        lanWarningAcknowledged: false,
      }),
    ).toThrow(/1024 and 65535/);

    expect(() =>
      resolveHostingBindHost({
        mode: 'loopback',
        port: 3001.5,
        lanWarningAcknowledged: false,
      }),
    ).toThrow(/1024 and 65535/);

    expect(() =>
      resolveHostingBindHost({
        mode: 'invalid' as ProjectHostingMode,
        port: 3001,
        lanWarningAcknowledged: false,
      }),
    ).toThrow(/loopback|lan/i);
  });
});
