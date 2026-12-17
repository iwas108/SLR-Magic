import type { RunRecord } from '@/domain/screening/types';
import type { StatusKind } from '@/ui/primitives/StatusBadge';

export function isCancellableRunStatus(status: string): boolean {
  return (
    status === 'QUEUED' ||
    status === 'RUNNING' ||
    status === 'PAUSING' ||
    status === 'PAUSED' ||
    status === 'PAUSED_CALIBRATION' ||
    status === 'STOPPED_BUDGET'
  );
}

export function isResumableRunStatus(status: string): boolean {
  return status === 'PAUSED' || status === 'PAUSING' || status === 'PAUSED_CALIBRATION';
}

export function formatStageLabel(stage: string): string {
  if (stage === 'STAGE_1') return 'Stage 1';
  if (stage === 'STAGE_2') return 'Stage 2';
  if (stage === 'STAGE_3') return 'Stage 3';
  if (stage === 'STAGE_4') return 'Stage 4';
  return stage;
}

export function formatRunKindLabel(kind: string): string {
  if (kind === 'PILOT') return 'Pilot';
  if (kind === 'PRODUCTION') return 'Production';
  if (kind === 'REPEAT_SAMPLE') return 'Repeat sample';
  if (kind === 'REPEATABILITY') return 'Repeatability';
  if (kind === 'CONNECTION_TEST') return 'Connection test';
  return kind;
}

export function formatProviderLabel(provider: string, providerLabel?: string): string {
  return providerLabel ?? (provider === 'GEMINI' ? 'Gemini' : provider);
}

export function formatRunStatusLabel(status: string): string {
  if (status === 'COMPLETED' || status === 'SUCCEEDED') return 'Completed';
  if (status === 'FAILED') return 'Failed';
  if (status === 'CANCELLED') return 'Cancelled';
  if (status === 'RUNNING') return 'Running';
  if (status === 'PAUSING') return 'Pausing…';
  if (status === 'PAUSED') return 'Paused';
  if (status === 'PAUSED_CALIBRATION') return 'Paused (Calibration)';
  if (status === 'STOPPED_BUDGET') return 'Stopped (Budget)';
  if (status === 'QUEUED') return 'Queued';
  return status;
}

export function getRunStatusBadgeKind(status: string): StatusKind {
  if (status === 'COMPLETED') return 'include';
  if (status === 'FAILED' || status === 'CANCELLED') return 'exclude';
  if (status === 'RUNNING') return 'frozen';
  return 'needs_review';
}

export function formatJobStatus(status: string): string {
  if (status === 'QUEUED') return 'Queued';
  if (status === 'RUNNING') return 'Running';
  if (status === 'COMPLETED' || status === 'SUCCEEDED') return 'Succeeded';
  if (status === 'FAILED') return 'Failed';
  if (status === 'CANCELLED') return 'Cancelled';
  return status;
}

export function getCancelRunDialogCopy(run: RunRecord): {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
} {
  let description: string;
  if (run.status === 'STOPPED_BUDGET') {
    description =
      'This run is already halted by its budget cap and is not running, but its remaining jobs are still queued.\n\nCancelling will mark all remaining queued jobs as Cancelled, clean up any remote Gemini batch job if present, and close this run permanently. Any completed results are kept.';
  } else if (run.status === 'RUNNING' || run.status === 'PAUSING') {
    description =
      'This will stop the worker from starting any more queued jobs, mark remaining queued jobs as Cancelled, and cancel any remote Gemini batch job.\n\nCalls already in flight will finish saving. Any completed results are kept.';
  } else {
    description =
      'This will mark all remaining queued jobs as Cancelled, clean up any remote Gemini batch job if present, and close this run permanently. Any completed results are kept.';
  }

  return {
    title: 'Cancel screening run?',
    description,
    confirmLabel: 'Cancel run',
    cancelLabel: 'Keep as is',
  };
}
