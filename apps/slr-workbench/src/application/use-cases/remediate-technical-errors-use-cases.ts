import { evaluateAutomaticBackupPolicy } from '@/domain/backup/backup-policy';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import {
  applyBackupRetention,
  findRecentAutoBackupCreatedAt,
  getAutomaticBackupPolicySetting,
  logBackupSkipped,
} from './backup-use-cases';
import {
  buildAppliedItem,
  buildDryRunReport,
  type RemediateTechnicalErrorsDeps,
  type TechnicalRemediationReport,
} from './remediate-technical-errors-helpers';

export type {
  AppliedRemediationInsertItem,
  InvalidCodingRecordRow,
  RemediateTechnicalErrorsDeps,
  RemediationCandidate,
  TechnicalRemediationCandidateRow,
  TechnicalRemediationReport,
  TechnicalRemediationRepositoryPort,
} from './remediate-technical-errors-helpers';

async function createVerifiedRemediationBackup(
  deps: RemediateTechnicalErrorsDeps
): Promise<Result<{ readonly filePath: string; readonly fileSha256: string }>> {
  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  const sanitized = nowIso.trim().replace(/[:.]/g, '-').replace(/[^0-9A-Za-zT-]/g, '');
  const fileName = `slr-magic-pre-m532-remediation-${sanitized}.sqlite`;
  const fileMeta = await deps.backupEngine.createDatabaseBackupFile(fileName);
  const verification = await deps.backupEngine.verifyDatabaseBackupFile(fileMeta.filePath);

  if (!verification.ok || !verification.integrityOk) {
    return err(
      'VALIDATION_ERROR',
      verification.error ?? 'Pre-remediation backup failed SQLite integrity verification; aborting with zero writes.'
    );
  }

  const backupId = generateUlid(nowMs, deps.clock.randomBytes(10));
  deps.backups.insert({
    id: backupId,
    trigger: 'MANUAL',
    filePath: fileMeta.filePath,
    fileSha256: fileMeta.fileSha256,
    sizeBytes: fileMeta.sizeBytes,
    includesPdfs: false,
    notes: 'Pre-M5.32 technical error remediation backup',
    createdAt: nowIso,
  });
  deps.auditEvents.insertGlobal({
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'BACKUP_CREATED',
    entityType: 'backup',
    entityId: backupId,
    payloadJson: JSON.stringify({
      trigger: 'MANUAL',
      filePath: fileMeta.filePath,
      fileSha256: fileMeta.fileSha256,
      sizeBytes: fileMeta.sizeBytes,
    }),
    createdAt: nowIso,
  });
  return ok({ filePath: fileMeta.filePath, fileSha256: fileMeta.fileSha256 });
}

export async function remediateTechnicalErrorOutcomes(
  deps: RemediateTechnicalErrorsDeps,
  projectId: string,
  options: { readonly mode: 'DRY_RUN' | 'APPLY'; readonly expectedDryRunHash?: string }
): Promise<Result<TechnicalRemediationReport>> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const dryRun = buildDryRunReport(deps, projectId);
  if (options.mode === 'DRY_RUN') return ok(dryRun);

  const expectedHash = options.expectedDryRunHash?.trim() ?? '';
  if (!expectedHash) {
    return err('VALIDATION_ERROR', 'expectedDryRunHash is required when mode is APPLY.');
  }

  if (dryRun.candidates.length === 0) {
    const priorForHash = deps.technicalRemediation.countRemediatedEventsByDryRunHash(projectId, expectedHash);
    if (priorForHash > 0 || expectedHash === dryRun.dryRunHash) {
      return ok({
        ...dryRun,
        mode: 'APPLY',
        remediatedCount: 0,
        alreadyRemediatedCount: Math.max(priorForHash, dryRun.alreadyRemediatedCount),
      });
    }
    return err('CONFLICT', 'Dry-run hash mismatch: live database candidates have changed since dry run.');
  }

  if (expectedHash !== dryRun.dryRunHash) {
    return err('CONFLICT', 'Dry-run hash mismatch: expectedDryRunHash does not match current candidates.');
  }

  const policy = getAutomaticBackupPolicySetting(deps.appSettings);
  const decision = evaluateAutomaticBackupPolicy({
    policy,
    action: 'REMEDIATION_APPLY',
    nowMs: deps.clock.nowMs(),
    recentAutoBackupCreatedAt: findRecentAutoBackupCreatedAt(deps.backups),
  });

  let backupPath: string | null = null;
  let backupSha256: string | null = null;
  if (!decision.shouldBackup) {
    logBackupSkipped(deps, {
      projectId,
      trigger: 'MANUAL',
      reason: decision.reason,
      policy,
      action: 'REMEDIATION_APPLY',
    });
  } else {
    const backupRes = await createVerifiedRemediationBackup(deps);
    if (!backupRes.ok) return backupRes;
    backupPath = backupRes.value.filePath;
    backupSha256 = backupRes.value.fileSha256;
    await applyBackupRetention(deps, 'MANUAL');
  }

  const rawRowsById = new Map(
    deps.technicalRemediation.listRemediationCandidates(projectId).map((r) => [r.stageResultId, r])
  );
  const nowMs = deps.clock.nowMs();
  const createdAt = deps.clock.nowIso();
  const items = dryRun.candidates.map((c) =>
    buildAppliedItem({
      deps,
      row: rawRowsById.get(c.currentStageResultId)!,
      candidate: c,
      dryRunHash: dryRun.dryRunHash,
      backupPath,
      backupSha256,
      createdAt,
      nowMs,
    })
  );

  const inserted = deps.technicalRemediation.applyRemediationBatch(projectId, items);
  return ok({
    ...dryRun,
    mode: 'APPLY',
    remediatedCount: inserted,
    backupPath,
    backupSha256,
  });
}
