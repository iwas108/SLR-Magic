import {
  BACKUP_RETENTION_KEEP_COUNT,
  evaluateAutomaticBackupPolicy,
  resolveAutomaticBackupPolicy,
  selectBackupsToPrune,
  type AutomaticBackupPolicy,
  type BackupRecord,
  type BackupTrigger,
} from '@/domain/backup/backup-policy';
import type { ValidationResult } from '@/domain/project/project';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AppSettingsRepositoryPort,
  BackupProgressInfo,
  BackupRepositoryPort,
} from '../ports';
import {
  createBackup,
  verifyBackup,
  type BackupUseCaseDeps,
  type BackupVerificationReport,
} from './backup-use-cases';

export async function applyBackupRetention(
  deps: BackupUseCaseDeps,
  trigger: BackupTrigger,
  keepCount: number = BACKUP_RETENTION_KEEP_COUNT
): Promise<readonly string[]> {
  const toPrune = selectBackupsToPrune(
    deps.backups.listAll(),
    trigger,
    keepCount
  );
  const deletedIds: string[] = [];
  for (const old of toPrune) {
    await deps.backupEngine.deleteBackupFile(old.filePath);
    deps.backups.deleteById(old.id);
    const nowMs = deps.clock.nowMs();
    const nowIso = deps.clock.nowIso();
    deps.auditEvents.insertGlobal({
      id: generateUlid(nowMs, deps.clock.randomBytes(10)),
      eventType: 'BACKUP_DELETED',
      entityType: 'backup',
      entityId: old.id,
      payloadJson: JSON.stringify({
        trigger: old.trigger,
        filePath: old.filePath,
        reason: 'RETENTION_POLICY',
        keepCount,
      }),
      createdAt: nowIso,
    });
    deletedIds.push(old.id);
  }
  return deletedIds;
}

export async function createAndVerifyBackup(
  deps: BackupUseCaseDeps,
  input: {
    readonly trigger: BackupTrigger;
    readonly notes?: string;
    readonly onProgress?: (progress: BackupProgressInfo) => void;
    readonly onPhase?: (phase: 'SNAPSHOTTING' | 'VERIFYING' | 'RETENTION') => void;
  }
): Promise<
  ValidationResult<{
    readonly backup: BackupRecord;
    readonly verification: BackupVerificationReport;
    readonly deletedBackupIds: readonly string[];
  }>
> {
  input.onPhase?.('SNAPSHOTTING');
  const createRes = await createBackup(deps, {
    trigger: input.trigger,
    notes: input.notes,
    onProgress: input.onProgress,
  });
  if (!createRes.ok) {
    return createRes;
  }

  input.onPhase?.('VERIFYING');
  const verifyRes = await verifyBackup(deps, createRes.value.id);
  if (!verifyRes.ok) {
    return verifyRes;
  }

  input.onPhase?.('RETENTION');
  const deletedBackupIds = await applyBackupRetention(deps, input.trigger);

  return {
    ok: true,
    value: {
      backup: createRes.value,
      verification: verifyRes.value,
      deletedBackupIds,
    },
  };
}

export function getAutomaticBackupPolicySetting(
  appSettings?: AppSettingsRepositoryPort
): AutomaticBackupPolicy {
  const saved = appSettings?.get<{ automaticBackups?: unknown }>('ui.settings');
  return resolveAutomaticBackupPolicy(saved?.automaticBackups);
}

export function findRecentAutoBackupCreatedAt(
  backups: BackupRepositoryPort
): string | null {
  const all = backups.listAll();
  const auto = all.find(
    (b) => b.trigger === 'PRE_RUN' || b.trigger === 'PRE_MIGRATION'
  );
  return auto?.createdAt ?? null;
}

export function logBackupSkipped(
  deps: Pick<BackupUseCaseDeps, 'auditEvents' | 'clock'>,
  params: {
    readonly projectId?: string | null;
    readonly trigger: BackupTrigger;
    readonly reason: string;
    readonly policy: AutomaticBackupPolicy;
    readonly action: string;
  }
): void {
  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  const event = {
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'BACKUP_SKIPPED',
    entityType: 'backup',
    entityId: params.trigger,
    payloadJson: JSON.stringify({
      trigger: params.trigger,
      reason: params.reason,
      message: params.reason,
      policy: params.policy,
      action: params.action,
    }),
    createdAt: nowIso,
  };
  if (params.projectId) {
    deps.auditEvents.insertProjectScoped(params.projectId, event);
  } else {
    deps.auditEvents.insertGlobal(event);
  }
}

export async function maybeCreatePreRunBackup(
  deps: BackupUseCaseDeps & { readonly appSettings: AppSettingsRepositoryPort },
  params: {
    readonly projectId: string;
    readonly runKind: string;
    readonly stageLabel: string;
    readonly providerLabel: string;
    readonly modelId: string;
  }
): Promise<Result<void>> {
  const policy = getAutomaticBackupPolicySetting(deps.appSettings);
  const action =
    params.runKind === 'PRODUCTION' ? 'PRODUCTION_RUN' : 'NON_PRODUCTION_RUN';
  const decision = evaluateAutomaticBackupPolicy({
    policy,
    action,
    nowMs: deps.clock.nowMs(),
    recentAutoBackupCreatedAt: findRecentAutoBackupCreatedAt(deps.backups),
  });

  if (!decision.shouldBackup) {
    logBackupSkipped(deps, {
      projectId: params.projectId,
      trigger: 'PRE_RUN',
      reason: decision.reason,
      policy,
      action: `${params.stageLabel} ${params.runKind} run`,
    });
    return ok(undefined);
  }

  const backupRes = await createBackup(deps, {
    trigger: 'PRE_RUN',
    notes: `Automatic backup before ${params.stageLabel} run (${params.providerLabel} / ${params.modelId})`,
  });
  if (!backupRes.ok) {
    return err('CONFLICT', `Pre-run backup creation failed: ${backupRes.error}`);
  }
  const verifyRes = await verifyBackup(deps, backupRes.value.id);
  if (!verifyRes.ok) {
    return err('CONFLICT', `Pre-run backup verification failed: ${verifyRes.error}`);
  }
  if (!verifyRes.value.immutableTablesMatch) {
    return err(
      'CONFLICT',
      'Pre-run backup verification failed: immutable tables (canonical_records, protocol_versions, human_decisions) do not match live database.'
    );
  }
  await applyBackupRetention(deps, 'PRE_RUN');
  return ok(undefined);
}
