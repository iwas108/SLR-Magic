import type { BackupDto } from '@/ui/types';
import type { AutomaticBackupPolicyOption } from './AutomaticBackupPolicyCard';
import type { BackupVerificationResultDto } from './BackupVerificationReportPanel';

export interface BackupProgressDto {
  readonly phase: 'IDLE' | 'SNAPSHOTTING' | 'VERIFYING' | 'RETENTION' | 'DONE' | 'ERROR';
  readonly percent: number;
  readonly totalPages: number;
  readonly remainingPages: number;
  readonly message: string;
  readonly error: string | null;
  readonly backupId: string | null;
  readonly verification: BackupVerificationResultDto | null;
}

export async function fetchBackupsWithProgress(): Promise<{
  readonly backups: BackupDto[];
  readonly progress?: BackupProgressDto;
} | null> {
  const res = await fetch('/api/backups');
  if (!res.ok) return null;
  return (await res.json()) as {
    backups: BackupDto[];
    progress?: BackupProgressDto;
  };
}

export async function saveAutomaticBackupPolicy(
  automaticBackups: AutomaticBackupPolicyOption
): Promise<boolean> {
  const res = await fetch('/api/system/status', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ automaticBackups }),
  });
  return res.ok;
}

export async function startManualBackup(notes: string): Promise<{
  readonly ok: boolean;
  readonly status: number;
  readonly backups?: BackupDto[];
  readonly progress?: BackupProgressDto;
  readonly verification?: BackupVerificationResultDto;
  readonly error?: string;
}> {
  const res = await fetch('/api/backups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'CREATE', notes, async: true }),
  });
  const data = (await res.json()) as {
    backups?: BackupDto[];
    progress?: BackupProgressDto;
    verification?: BackupVerificationResultDto;
    error?: string;
  };
  return { ok: res.ok, status: res.status, ...data };
}

export async function verifyBackupById(backupId?: string): Promise<{
  readonly ok: boolean;
  readonly verification?: BackupVerificationResultDto;
  readonly error?: string;
}> {
  const payload = backupId
    ? { action: 'VERIFY', backupId }
    : { action: 'VERIFY_LATEST' };
  const res = await fetch('/api/backups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    verification?: BackupVerificationResultDto;
    error?: string;
  };
  return { ok: res.ok, ...data };
}

export async function restoreBackupById(backupId: string): Promise<{
  readonly ok: boolean;
  readonly backups?: BackupDto[];
  readonly error?: string;
}> {
  const res = await fetch('/api/backups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'RESTORE', backupId }),
  });
  const data = (await res.json()) as { backups?: BackupDto[]; error?: string };
  return { ok: res.ok, ...data };
}

export async function deleteBackupById(backupId: string): Promise<{
  readonly ok: boolean;
  readonly backups?: BackupDto[];
  readonly error?: string;
}> {
  const res = await fetch('/api/backups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'DELETE', backupId }),
  });
  const data = (await res.json()) as { backups?: BackupDto[]; error?: string };
  return { ok: res.ok, ...data };
}
