export const BACKUP_TRIGGERS = ['MANUAL', 'PRE_MIGRATION', 'PRE_RUN'] as const;
export type BackupTrigger = (typeof BACKUP_TRIGGERS)[number];

export const AUTOMATIC_BACKUP_POLICIES = [
  'OFF',
  'ONCE_PER_DAY',
  'EVERY_PRODUCTION_RUN',
] as const;
export type AutomaticBackupPolicy = (typeof AUTOMATIC_BACKUP_POLICIES)[number];

export const DEFAULT_AUTOMATIC_BACKUP_POLICY: AutomaticBackupPolicy = 'OFF';
export const BACKUP_RETENTION_KEEP_COUNT = 3;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export interface BackupRecord {
  readonly id: string;
  readonly trigger: BackupTrigger;
  readonly filePath: string;
  readonly fileSha256: string;
  readonly sizeBytes: number;
  readonly includesPdfs: boolean;
  readonly notes: string;
  readonly createdAt: string;
}

export function isBackupTrigger(value: string): value is BackupTrigger {
  return (BACKUP_TRIGGERS as readonly string[]).includes(value);
}

export function isAutomaticBackupPolicy(
  value: unknown
): value is AutomaticBackupPolicy {
  return (
    typeof value === 'string' &&
    (AUTOMATIC_BACKUP_POLICIES as readonly string[]).includes(value)
  );
}

export function resolveAutomaticBackupPolicy(
  value: unknown
): AutomaticBackupPolicy {
  return isAutomaticBackupPolicy(value)
    ? value
    : DEFAULT_AUTOMATIC_BACKUP_POLICY;
}

export function formatBackupFileName(
  trigger: BackupTrigger,
  isoTimestamp: string
): string {
  const sanitizedTime = isoTimestamp
    .trim()
    .replace(/[:.]/g, '-')
    .replace(/[^0-9A-Za-zT-]/g, '');
  if (sanitizedTime.length === 0) {
    throw new Error('Timestamp for backup file name cannot be empty.');
  }
  return `slr-backup-${trigger.toLowerCase()}-${sanitizedTime}.db`;
}

export function shouldRunAutoMigrationBackup(params: {
  readonly databaseExists: boolean;
  readonly databaseSizeBytes: number;
  readonly pendingMigrationsCount: number;
  readonly automaticBackups?: AutomaticBackupPolicy;
}): boolean {
  const policy = params.automaticBackups ?? DEFAULT_AUTOMATIC_BACKUP_POLICY;
  if (policy === 'OFF') {
    return false;
  }
  return (
    params.databaseExists &&
    params.databaseSizeBytes > 0 &&
    params.pendingMigrationsCount > 0
  );
}

export type AutomaticBackupDecisionReason =
  | 'backup skipped by setting'
  | 'backup skipped for non-production run'
  | 'backup skipped by daily limit'
  | 'backup required';

export function evaluateAutomaticBackupPolicy(params: {
  readonly policy: AutomaticBackupPolicy;
  readonly action: 'PRODUCTION_RUN' | 'NON_PRODUCTION_RUN' | 'REMEDIATION_APPLY';
  readonly nowMs: number;
  readonly recentAutoBackupCreatedAt?: string | null;
}): {
  readonly shouldBackup: boolean;
  readonly reason: AutomaticBackupDecisionReason;
} {
  if (params.policy === 'OFF') {
    return { shouldBackup: false, reason: 'backup skipped by setting' };
  }
  if (params.action === 'NON_PRODUCTION_RUN') {
    return {
      shouldBackup: false,
      reason: 'backup skipped for non-production run',
    };
  }
  if (params.policy === 'ONCE_PER_DAY' && params.recentAutoBackupCreatedAt) {
    const lastMs = Date.parse(params.recentAutoBackupCreatedAt);
    if (!Number.isNaN(lastMs) && params.nowMs - lastMs < ONE_DAY_MS) {
      return { shouldBackup: false, reason: 'backup skipped by daily limit' };
    }
  }
  return { shouldBackup: true, reason: 'backup required' };
}

export function selectBackupsToPrune(
  backups: ReadonlyArray<BackupRecord>,
  trigger: BackupTrigger,
  keepCount: number = BACKUP_RETENTION_KEEP_COUNT
): BackupRecord[] {
  const safeKeep = Math.max(0, Math.floor(keepCount));
  const matching = backups
    .filter((b) => b.trigger === trigger)
    .slice()
    .sort((a, b) => {
      const timeCmp = b.createdAt.localeCompare(a.createdAt);
      if (timeCmp !== 0) return timeCmp;
      return b.id.localeCompare(a.id);
    });
  return matching.slice(safeKeep);
}
