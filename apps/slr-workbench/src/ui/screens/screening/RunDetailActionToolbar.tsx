'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { RunRecord } from '@/domain/screening/types';
import { themeTokens } from '@/ui/theme/tokens';
import type {
  ReverifyQuotesPreviewDto,
  ReverifyQuotesResultDto,
} from './reverify-types';
import { ReverifyQuotesDialog } from './ReverifyQuotesDialog';
import { RetryRunConfirmDialog } from './RetryRunConfirmDialog';
import { runWorkerReverify } from './reverify-worker-client';
import { isCancellableRunStatus, isResumableRunStatus } from './run-status-helpers';
import type { RetryRunPreviewDto } from '@/ui/types';

export interface RunDetailActionToolbarProps {
  readonly projectId: string;
  readonly selectedRun: RunRecord;
  readonly failedJobsCount: number;
  readonly notAssessedCount?: number;
  readonly hasActiveRun?: boolean;
  readonly busy: boolean;
  readonly onRederive: (runId: string) => void;
  readonly onRecoverNotAssessed?: (runId: string) => void;
  readonly onReconcile?: (runId: string) => void;
  readonly onRetryFailed?: (runId: string, concurrency?: number, maxOutputTokens?: number) => Promise<RunRecord | null> | void;
  readonly onPreviewRetry?: (runId: string) => Promise<RetryRunPreviewDto | null>;
  readonly onControl: (runId: string, action: 'PAUSE' | 'CANCEL' | 'RESUME') => void;
  readonly onReverifyComplete?: () => void;
}

export function RunDetailActionToolbar({
  projectId, selectedRun, failedJobsCount, notAssessedCount, hasActiveRun, busy,
  onRederive, onRecoverNotAssessed, onReconcile, onRetryFailed, onPreviewRetry, onControl, onReverifyComplete,
}: RunDetailActionToolbarProps): React.ReactElement {
  const [reverifyDialogOpen, setReverifyDialogOpen] = useState(false);
  const [retryDialogOpen, setRetryDialogOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [reverifying, setReverifying] = useState(false);
  const [reverifyProgress, setReverifyProgress] = useState<{ processed: number; total: number } | null>(null);
  const [previewData, setPreviewData] = useState<ReverifyQuotesPreviewDto | null>(null);
  const [dryRunData, setDryRunData] = useState<ReverifyQuotesResultDto | null>(null);
  const [reverifyResult, setReverifyResult] = useState<ReverifyQuotesResultDto | null>(null);
  const [reverifyError, setReverifyError] = useState<string | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const applyInFlightRef = useRef(false);

  useEffect(() => {
    return () => {
      pollAbortRef.current?.abort();
    };
  }, []);

  const handleCancelReverifyJob = async () => {
    const reqId = activeRequestIdRef.current;
    pollAbortRef.current?.abort();
    activeRequestIdRef.current = null;
    if (reqId) {
      await fetch(`/api/system/requests/${reqId}`, { method: 'DELETE' }).catch(() => undefined);
    }
    setPreviewLoading(false);
    setReverifying(false);
    setReverifyProgress(null);
    setReverifyDialogOpen(false);
  };

  const isReverifiableStage =
    selectedRun.stage === 'STAGE_2' ||
    selectedRun.stage === 'STAGE_3' ||
    selectedRun.stage === 'STAGE_4';
  const isDisabled = busy || reverifying;
  const isTerminalRun =
    selectedRun.status === 'FAILED' ||
    selectedRun.status === 'COMPLETED' ||
    selectedRun.status === 'CANCELLED';
  const hasFailureOrTechnicalErrors =
    failedJobsCount > 0 ||
    selectedRun.failedJobs > 0 ||
    (notAssessedCount !== undefined && notAssessedCount > 0);

  const handleOpenReverifyDialog = async () => {
    pollAbortRef.current?.abort();
    const controller = new AbortController();
    pollAbortRef.current = controller;
    activeRequestIdRef.current = null;

    setPreviewLoading(true);
    setReverifyError(null);
    setDryRunData(null);
    setReverifyResult(null);
    setReverifyProgress(null);
    setReverifyDialogOpen(true);
    try {
      const previewRes = await fetch(`/api/projects/${projectId}/runs/${selectedRun.id}/reverify-quotes`, {
        signal: controller.signal,
      });
      if (previewRes.ok) {
        const data = (await previewRes.json()) as { preview: ReverifyQuotesPreviewDto };
        setPreviewData(data.preview);
        setReverifyProgress({ processed: 0, total: data.preview.totalStageResults });
      }
      const dryRun = await runWorkerReverify({
        projectId,
        runId: selectedRun.id,
        mode: 'DRY_RUN',
        signal: controller.signal,
        onRequestId: (id) => { activeRequestIdRef.current = id; },
        onProgress: (processed, total) => setReverifyProgress({ processed, total }),
      });
      if (dryRun) setDryRunData(dryRun);
    } catch (e) {
      if (!controller.signal.aborted) {
        setReverifyError(e instanceof Error ? e.message : 'Failed to run quote re-verification dry run.');
      }
    } finally {
      activeRequestIdRef.current = null;
      setPreviewLoading(false);
      setReverifyProgress(null);
    }
  };

  const handleExecuteReverify = async () => {
    if (applyInFlightRef.current) return;
    applyInFlightRef.current = true;
    pollAbortRef.current?.abort();
    const controller = new AbortController();
    pollAbortRef.current = controller;
    activeRequestIdRef.current = null;

    setReverifying(true);
    setReverifyError(null);
    const initialTotal = previewData ? previewData.totalStageResults : (dryRunData?.totalStageResults ?? 0);
    setReverifyProgress({ processed: 0, total: initialTotal });
    try {
      const applied = await runWorkerReverify({
        projectId,
        runId: selectedRun.id,
        mode: 'APPLY',
        signal: controller.signal,
        onRequestId: (id) => { activeRequestIdRef.current = id; },
        onProgress: (processed, total) => setReverifyProgress({ processed, total }),
      });
      if (applied) {
        setReverifyResult(applied);
        onReverifyComplete?.();
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        setReverifyError(e instanceof Error ? e.message : 'Failed to apply quote re-verification.');
      }
    } finally {
      applyInFlightRef.current = false;
      activeRequestIdRef.current = null;
      setReverifying(false);
      setReverifyProgress(null);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={isDisabled} onClick={() => onRederive(selectedRun.id)} className={themeTokens.classes.buttonPrimary}>
          Re-derive from stored responses
        </button>

        {isReverifiableStage && (
          <button type="button" id="btn-reverify-quotes" disabled={isDisabled} onClick={() => void handleOpenReverifyDialog()} className={themeTokens.classes.buttonSecondary}>
            {reverifying ? 'Re-verifying quotes…' : 'Re-verify quotes'}
          </button>
        )}

        <button type="button" disabled={isDisabled} onClick={() => onReconcile?.(selectedRun.id)} className={themeTokens.classes.buttonSecondary}>
          Reconcile run
        </button>

        {isTerminalRun && hasFailureOrTechnicalErrors && onRecoverNotAssessed && (
          <button
            type="button"
            id="btn-recover-not-assessed"
            data-testid="btn-recover-not-assessed"
            disabled={isDisabled || hasActiveRun}
            title={hasActiveRun ? 'Disabled while a run is active' : 'Re-validate only not-assessed records from stored LLM responses without API calls'}
            onClick={() => onRecoverNotAssessed(selectedRun.id)}
            className={themeTokens.classes.buttonSecondary}
          >
            Recover not-assessed from stored responses
          </button>
        )}

        {isTerminalRun && hasFailureOrTechnicalErrors && (
          <button
            type="button"
            id="btn-retry-failed-jobs"
            disabled={isDisabled || hasActiveRun}
            title={hasActiveRun ? 'Disabled while a run is active' : undefined}
            onClick={() => setRetryDialogOpen(true)}
            className={themeTokens.classes.buttonSecondary}
          >
            Retry failed / not-assessed jobs
          </button>
        )}

        {isResumableRunStatus(selectedRun.status) && (
          <button type="button" disabled={isDisabled} onClick={() => onControl(selectedRun.id, 'RESUME')} className={themeTokens.classes.buttonSecondary}>
            Resume
          </button>
        )}

        {selectedRun.status === 'RUNNING' && (
          <button type="button" disabled={isDisabled} onClick={() => onControl(selectedRun.id, 'PAUSE')} className={themeTokens.classes.buttonSecondary}>
            Pause
          </button>
        )}

        {isCancellableRunStatus(selectedRun.status) && (
          <button type="button" id="btn-cancel-run" disabled={isDisabled} onClick={() => onControl(selectedRun.id, 'CANCEL')} className={themeTokens.classes.buttonDanger}>
            Cancel run
          </button>
        )}
      </div>

      <ReverifyQuotesDialog
        open={reverifyDialogOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && (previewLoading || reverifying)) {
            void handleCancelReverifyJob();
            return;
          }
          setReverifyDialogOpen(nextOpen);
        }}
        runIdShort={selectedRun.id.slice(-8)}
        previewLoading={previewLoading}
        reverifying={reverifying}
        reverifyProgress={reverifyProgress}
        previewData={previewData}
        dryRunData={dryRunData}
        reverifyResult={reverifyResult}
        error={reverifyError}
        onConfirmApply={() => void handleExecuteReverify()}
        onCancelJob={() => void handleCancelReverifyJob()}
      />

      {onPreviewRetry && onRetryFailed && (
        <RetryRunConfirmDialog
          open={retryDialogOpen}
          onOpenChange={setRetryDialogOpen}
          projectId={projectId}
          selectedRun={selectedRun}
          hasActiveRun={Boolean(hasActiveRun)}
          onPreviewRetry={onPreviewRetry}
          onConfirmRetry={async (runId, concurrency, maxOutputTokens) => {
            return (await onRetryFailed(runId, concurrency, maxOutputTokens)) ?? null;
          }}
        />
      )}
    </>
  );
}
