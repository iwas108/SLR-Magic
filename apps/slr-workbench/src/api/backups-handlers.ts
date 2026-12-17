import { z } from 'zod';
import { getDefaultContainer } from '@/infra/container';
import {
  createAndVerifyBackup,
  deleteBackup,
  listBackups,
  restoreBackup,
  verifyBackup,
  verifyLatestBackup,
  type BackupVerificationReport,
} from '@/application/use-cases/backup-use-cases';

export type ManualBackupPhase =
  | 'IDLE'
  | 'SNAPSHOTTING'
  | 'VERIFYING'
  | 'RETENTION'
  | 'DONE'
  | 'ERROR';

export interface ManualBackupProgressState {
  readonly phase: ManualBackupPhase;
  readonly percent: number;
  readonly totalPages: number;
  readonly remainingPages: number;
  readonly message: string;
  readonly error: string | null;
  readonly backupId: string | null;
  readonly verification: BackupVerificationReport | null;
}

const INITIAL_PROGRESS: ManualBackupProgressState = {
  phase: 'IDLE',
  percent: 0,
  totalPages: 0,
  remainingPages: 0,
  message: '',
  error: null,
  backupId: null,
  verification: null,
};

const globalProgress = globalThis as unknown as {
  __slrManualBackupProgress?: ManualBackupProgressState;
  __slrManualBackupRunning?: boolean;
};

function getProgress(): ManualBackupProgressState {
  return globalProgress.__slrManualBackupProgress ?? INITIAL_PROGRESS;
}

function setProgress(next: ManualBackupProgressState): void {
  globalProgress.__slrManualBackupProgress = next;
}

const BackupActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('CREATE'),
    notes: z.string().optional(),
    async: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('RESTORE'),
    backupId: z.string().min(1),
  }),
  z.object({
    action: z.literal('VERIFY_LATEST'),
  }),
  z.object({
    action: z.literal('VERIFY'),
    backupId: z.string().min(1),
  }),
  z.object({
    action: z.literal('DELETE'),
    backupId: z.string().min(1),
  }),
]);

async function executeManualBackup(
  notes: string | undefined
): Promise<
  | {
      readonly ok: true;
      readonly backup: ReturnType<typeof listBackups>[number];
      readonly verification: BackupVerificationReport;
    }
  | { readonly ok: false; readonly error: string }
> {
  globalProgress.__slrManualBackupRunning = true;
  setProgress({
    phase: 'SNAPSHOTTING',
    percent: 0,
    totalPages: 0,
    remainingPages: 0,
    message: 'Starting SQLite online backup to temp file...',
    error: null,
    backupId: null,
    verification: null,
  });

  try {
    const container = await getDefaultContainer();
    const res = await createAndVerifyBackup(container, {
      trigger: 'MANUAL',
      notes,
      onPhase: (phase) => {
        const cur = getProgress();
        if (phase === 'VERIFYING') {
          setProgress({
            ...cur,
            phase: 'VERIFYING',
            percent: 90,
            message: 'Verifying backup integrity...',
          });
        } else if (phase === 'RETENTION') {
          setProgress({
            ...cur,
            phase: 'RETENTION',
            percent: 96,
            message: 'Applying retention policy...',
          });
        }
      },
      onProgress: ({ totalPages, remainingPages }) => {
        const completed = Math.max(0, totalPages - remainingPages);
        const pct =
          totalPages > 0
            ? Math.min(88, Math.round((completed / totalPages) * 88))
            : 0;
        setProgress({
          ...getProgress(),
          phase: 'SNAPSHOTTING',
          percent: pct,
          totalPages,
          remainingPages,
          message:
            totalPages > 0
              ? `Snapshotting database (${completed}/${totalPages} pages)...`
              : 'Snapshotting database...',
        });
      },
    });

    if (!res.ok) {
      setProgress({
        ...getProgress(),
        phase: 'ERROR',
        error: res.error,
        message: res.error,
      });
      return { ok: false, error: res.error };
    }

    setProgress({
      phase: 'DONE',
      percent: 100,
      totalPages: getProgress().totalPages,
      remainingPages: 0,
      message: 'Backup created and verified.',
      error: null,
      backupId: res.value.backup.id,
      verification: res.value.verification,
    });
    return {
      ok: true,
      backup: res.value.backup,
      verification: res.value.verification,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setProgress({
      ...getProgress(),
      phase: 'ERROR',
      error: msg,
      message: msg,
    });
    return { ok: false, error: msg };
  } finally {
    globalProgress.__slrManualBackupRunning = false;
  }
}

export async function handleListBackups(): Promise<Response> {
  const container = await getDefaultContainer();
  return Response.json({
    backups: listBackups(container),
    progress: getProgress(),
  });
}

export async function handleBackupAction(request: Request): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = BackupActionSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid backup request payload.' },
      { status: 400 }
    );
  }

  const container = await getDefaultContainer();
  const payload = parsed.data;

  if (payload.action === 'CREATE') {
    if (globalProgress.__slrManualBackupRunning) {
      return Response.json(
        { error: 'A manual backup is already in progress.', progress: getProgress() },
        { status: 409 }
      );
    }
    if (payload.async) {
      void executeManualBackup(payload.notes);
      return Response.json(
        { started: true, progress: getProgress() },
        { status: 202 }
      );
    }
    const res = await executeManualBackup(payload.notes);
    if (!res.ok) {
      return Response.json({ error: res.error, progress: getProgress() }, { status: 400 });
    }
    return Response.json(
      {
        backup: res.backup,
        verification: res.verification,
        backups: listBackups(container),
        progress: getProgress(),
      },
      { status: 201 }
    );
  }

  if (payload.action === 'VERIFY_LATEST' || payload.action === 'VERIFY') {
    const res =
      payload.action === 'VERIFY_LATEST'
        ? await verifyLatestBackup(container)
        : await verifyBackup(container, payload.backupId);
    if (!res.ok) {
      return Response.json({ error: res.error }, { status: 400 });
    }
    return Response.json({
      verification: res.value,
      backups: listBackups(container),
    });
  }

  if (payload.action === 'DELETE') {
    const res = await deleteBackup(container, payload.backupId);
    if (!res.ok) {
      return Response.json({ error: res.error }, { status: 404 });
    }
    return Response.json({
      deleted: res.value,
      backups: listBackups(container),
    });
  }

  const res = await restoreBackup(container, { backupId: payload.backupId });
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: 404 });
  }
  return Response.json({
    restored: res.value,
    backups: listBackups(container),
  });
}
