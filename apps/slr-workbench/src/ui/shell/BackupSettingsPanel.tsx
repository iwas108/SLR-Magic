'use client';

import React, { useEffect, useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import type { BackupDto } from '@/ui/types';
import {
  AutomaticBackupPolicyCard,
  type AutomaticBackupPolicyOption,
} from './AutomaticBackupPolicyCard';
import { BackupListSection } from './BackupListSection';
import { BackupRestoreDialog } from './BackupRestoreDialog';
import {
  deleteBackupById,
  fetchBackupsWithProgress,
  restoreBackupById,
  saveAutomaticBackupPolicy,
  startManualBackup,
  verifyBackupById,
  type BackupProgressDto,
} from './backup-panel-api';
import {
  BackupVerificationReportPanel,
  type BackupVerificationResultDto,
} from './BackupVerificationReportPanel';

export interface BackupSettingsPanelProps {
  readonly activeProjectName?: string | null;
  readonly automaticBackups?: AutomaticBackupPolicyOption;
  readonly onSystemUpdated?: () => void;
  readonly onBackupChanged: () => void;
}

const ACTIVE_PHASES = new Set(['SNAPSHOTTING', 'VERIFYING', 'RETENTION']);

export function BackupSettingsPanel({
  activeProjectName,
  automaticBackups = 'OFF',
  onSystemUpdated,
  onBackupChanged,
}: BackupSettingsPanelProps): React.ReactElement {
  const [backups, setBackups] = useState<ReadonlyArray<BackupDto>>([]);
  const [notes, setNotes] = useState('');
  const [policy, setPolicy] = useState<'OFF' | 'ONCE_PER_DAY' | 'EVERY_PRODUCTION_RUN'>(
    automaticBackups
  );
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<BackupProgressDto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState<BackupVerificationResultDto | null>(null);
  const [pendingRestore, setPendingRestore] = useState<BackupDto | null>(null);
  const [confirmProjectName, setConfirmProjectName] = useState('');

  useEffect(() => {
    setPolicy(automaticBackups);
  }, [automaticBackups]);

  const loadBackups = async (): Promise<BackupProgressDto | null> => {
    const data = await fetchBackupsWithProgress();
    if (!data) return null;
    setBackups(data.backups);
    if (data.progress) {
      setProgress(data.progress);
      return data.progress;
    }
    return null;
  };

  useEffect(() => {
    void loadBackups();
  }, []);

  useEffect(() => {
    if (!progress || !ACTIVE_PHASES.has(progress.phase)) {
      return;
    }
    const timer = window.setInterval(() => {
      void loadBackups().then((next) => {
        if (!next) return;
        if (next.phase === 'DONE') {
          setBusy(false);
          if (next.verification) setVerification(next.verification);
          setMessage('Database backup created and verified.');
          onBackupChanged();
        } else if (next.phase === 'ERROR') {
          setBusy(false);
          setError(next.error ?? 'Failed to create backup.');
        }
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [progress?.phase, onBackupChanged]);

  const handlePolicyChange = async (
    nextPolicy: AutomaticBackupPolicyOption
  ): Promise<void> => {
    setPolicy(nextPolicy);
    setSavingPolicy(true);
    setError(null);
    try {
      const ok = await saveAutomaticBackupPolicy(nextPolicy);
      if (!ok) {
        setError('Failed to save automatic backup setting.');
        return;
      }
      setMessage('Automatic backup setting updated.');
      onSystemUpdated?.();
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleCreateBackup = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    setVerification(null);
    try {
      const data = await startManualBackup(notes);
      if (!data.ok) {
        setError(data.error ?? 'Failed to create backup.');
        setBusy(false);
        return;
      }
      if (data.progress) setProgress(data.progress);
      setNotes('');
      if (data.status !== 202 && data.backups) {
        setBackups(data.backups);
        if (data.verification) setVerification(data.verification);
        setMessage('Database backup created and verified.');
        onBackupChanged();
        setBusy(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create backup.');
      setBusy(false);
    }
  };

  const handleVerify = async (backupId?: string): Promise<void> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    setVerification(null);
    try {
      const data = await verifyBackupById(backupId);
      if (!data.ok || !data.verification) {
        setError(data.error ?? 'Backup verification failed.');
        return;
      }
      setVerification(data.verification);
      setMessage(
        data.verification.integrityOk && data.verification.immutableTablesMatch
          ? 'Backup verification succeeded: integrity OK, tables readable.'
          : 'Backup verification detected discrepancies (see details below).'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRestore = async (): Promise<void> => {
    if (!pendingRestore) return;
    const target = pendingRestore;
    setPendingRestore(null);
    setConfirmProjectName('');
    setBusy(true);
    setError(null);
    setMessage(null);
    setVerification(null);
    try {
      const data = await restoreBackupById(target.id);
      if (!data.ok || !data.backups) {
        setError(data.error ?? `Failed to restore backup (id: ${target.id}).`);
        return;
      }
      setBackups(data.backups);
      setMessage(`Restored database from backup ${target.id}.`);
      onBackupChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBackup = async (backupId: string): Promise<void> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const data = await deleteBackupById(backupId);
      if (!data.ok || !data.backups) {
        setError(data.error ?? `Failed to delete backup (id: ${backupId}).`);
        return;
      }
      setBackups(data.backups);
      setMessage(`Deleted backup ${backupId}.`);
      onBackupChanged();
    } finally {
      setBusy(false);
    }
  };

  const isSnapshotRunning = Boolean(progress && ACTIVE_PHASES.has(progress.phase));

  return (
    <div className="flex flex-col gap-6">
      <AutomaticBackupPolicyCard
        policy={policy as AutomaticBackupPolicyOption}
        saving={savingPolicy}
        onChange={(next) => void handlePolicyChange(next)}
      />

      <form onSubmit={handleCreateBackup} className="flex flex-col gap-3">
        <div>
          <label htmlFor="backup-notes-input" className={themeTokens.classes.label}>
            Backup note (optional)
          </label>
          <input
            id="backup-notes-input"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={themeTokens.classes.input}
            placeholder="e.g. Prior to Stage 1 screening run"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={busy || isSnapshotRunning}
            data-testid="backup-now-btn"
            className={themeTokens.classes.buttonPrimary}
          >
            Backup now
          </button>
          <button
            type="button"
            disabled={busy || isSnapshotRunning || backups.length === 0}
            onClick={() => void handleVerify()}
            className={themeTokens.classes.buttonSecondary}
          >
            Verify latest backup
          </button>
        </div>
      </form>

      {isSnapshotRunning && progress && (
        <div role="status" className="flex flex-col gap-1.5 p-3 border border-[var(--border-default)] rounded bg-[var(--bg-subtle)]">
          <div className="flex items-center justify-between text-xs">
            <span>{progress.message}</span>
            <span className="font-mono">{progress.percent}%</span>
          </div>
          <div role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full rounded bg-[var(--border-default)] overflow-hidden">
            <div className="h-full bg-[var(--accent-primary)] transition-all" style={{ width: `${progress.percent}%` }} />
          </div>
        </div>
      )}

      {message && (
        <div role="status" className="p-3 rounded border border-[var(--status-include-fg)] bg-[var(--status-include-bg)] text-[var(--status-include-fg)] text-xs">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="p-3 rounded border border-[var(--status-exclude-fg)] bg-[var(--status-exclude-bg)] text-[var(--status-exclude-fg)] text-xs">
          {error}
        </div>
      )}

      {verification && <BackupVerificationReportPanel verification={verification} />}

      <BackupListSection
        backups={backups}
        busy={busy}
        onVerify={(id) => void handleVerify(id)}
        onRequestRestore={(b) => { setPendingRestore(b); setConfirmProjectName(''); }}
        onDelete={(id) => void handleDeleteBackup(id)}
      />

      {pendingRestore && (
        <BackupRestoreDialog
          pendingRestore={pendingRestore}
          activeProjectName={activeProjectName}
          confirmProjectName={confirmProjectName}
          busy={busy}
          onChangeConfirmProjectName={setConfirmProjectName}
          onCancel={() => { setPendingRestore(null); setConfirmProjectName(''); }}
          onConfirm={() => void handleConfirmRestore()}
        />
      )}
    </div>
  );
}
