import { describe, expect, it } from 'vitest';
import type { RunRecord } from '@/domain/screening/types';
import {
  formatJobStatus,
  formatProviderLabel,
  formatRunKindLabel,
  formatRunStatusLabel,
  formatStageLabel,
  getCancelRunDialogCopy,
  getRunStatusBadgeKind,
  isCancellableRunStatus,
  isResumableRunStatus,
} from '../run-status-helpers';

function makeRun(status: RunRecord['status']): RunRecord {
  return {
    id: '01J000000000000000YYJE05JD',
    projectId: 'proj-1',
    protocolVersionId: 'pv-1',
    stage: 'STAGE_1',
    runKind: 'PRODUCTION',
    provider: 'GEMINI',
    modelId: 'gemini-test-flash',
    thinkingLevel: 'LOW',
    temperature: 1,
    serviceTier: 'standard',
    maxOutputTokens: 4096,
    concurrency: 1,
    minDelayMs: 0,
    budgetCapUsd: 20,
    spentUsd: 0,
    status,
    totalJobs: 10,
    completedJobs: 0,
    failedJobs: 0,
    promptSha256: 'p',
    schemaSha256: 's',
    modelDataSha256: null,
    pdfTokensPerPage: null,
    createdAt: '2026-11-27T12:00:00Z',
    startedAt: '2026-11-27T12:00:00Z',
    finishedAt: null,
  };
}

describe('run-status-helpers', () => {
  it('identifies cancellable and resumable run statuses', () => {
    for (const s of ['QUEUED', 'RUNNING', 'PAUSING', 'PAUSED', 'PAUSED_CALIBRATION', 'STOPPED_BUDGET']) {
      expect(isCancellableRunStatus(s)).toBe(true);
    }
    for (const s of ['COMPLETED', 'FAILED', 'CANCELLED']) {
      expect(isCancellableRunStatus(s)).toBe(false);
    }

    for (const s of ['PAUSED', 'PAUSING', 'PAUSED_CALIBRATION']) {
      expect(isResumableRunStatus(s)).toBe(true);
    }
    for (const s of ['QUEUED', 'RUNNING', 'STOPPED_BUDGET', 'COMPLETED', 'FAILED', 'CANCELLED']) {
      expect(isResumableRunStatus(s)).toBe(false);
    }
  });

  it('formats run statuses, job statuses, stages, kinds, providers, and badge kinds', () => {
    expect(formatRunStatusLabel('COMPLETED')).toBe('Completed');
    expect(formatRunStatusLabel('SUCCEEDED')).toBe('Completed');
    expect(formatRunStatusLabel('FAILED')).toBe('Failed');
    expect(formatRunStatusLabel('CANCELLED')).toBe('Cancelled');
    expect(formatRunStatusLabel('RUNNING')).toBe('Running');
    expect(formatRunStatusLabel('PAUSING')).toBe('Pausing…');
    expect(formatRunStatusLabel('PAUSED')).toBe('Paused');
    expect(formatRunStatusLabel('PAUSED_CALIBRATION')).toBe('Paused (Calibration)');
    expect(formatRunStatusLabel('STOPPED_BUDGET')).toBe('Stopped (Budget)');
    expect(formatRunStatusLabel('QUEUED')).toBe('Queued');

    expect(getRunStatusBadgeKind('COMPLETED')).toBe('include');
    expect(getRunStatusBadgeKind('FAILED')).toBe('exclude');
    expect(getRunStatusBadgeKind('CANCELLED')).toBe('exclude');
    expect(getRunStatusBadgeKind('RUNNING')).toBe('frozen');
    expect(getRunStatusBadgeKind('STOPPED_BUDGET')).toBe('needs_review');

    expect(formatJobStatus('QUEUED')).toBe('Queued');
    expect(formatJobStatus('RUNNING')).toBe('Running');
    expect(formatJobStatus('SUCCEEDED')).toBe('Succeeded');
    expect(formatJobStatus('COMPLETED')).toBe('Succeeded');
    expect(formatJobStatus('FAILED')).toBe('Failed');
    expect(formatJobStatus('CANCELLED')).toBe('Cancelled');

    expect(formatStageLabel('STAGE_1')).toBe('Stage 1');
    expect(formatStageLabel('STAGE_4')).toBe('Stage 4');
    expect(formatRunKindLabel('PRODUCTION')).toBe('Production');
    expect(formatRunKindLabel('REPEAT_SAMPLE')).toBe('Repeat sample');
    expect(formatProviderLabel('GEMINI')).toBe('Gemini');
  });

  it('returns clear cancel confirmation copy without raw uppercase codes', () => {
    const budgetCopy = getCancelRunDialogCopy(makeRun('STOPPED_BUDGET'));
    expect(budgetCopy.title).toBe('Cancel screening run?');
    expect(budgetCopy.description).toContain('already halted by its budget cap');
    expect(budgetCopy.description).not.toContain('STOPPED_BUDGET');
    expect(budgetCopy.description).not.toContain('YYJE05JD');
    expect(budgetCopy.confirmLabel).toBe('Cancel run');
    expect(budgetCopy.cancelLabel).toBe('Keep as is');

    const runningCopy = getCancelRunDialogCopy(makeRun('RUNNING'));
    expect(runningCopy.description).toContain('Calls already in flight will finish saving');

    const pausedCopy = getCancelRunDialogCopy(makeRun('PAUSED'));
    expect(pausedCopy.description).toContain('mark all remaining queued jobs as Cancelled');
  });
});
