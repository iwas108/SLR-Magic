'use client';

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/components/Dialog';
import { Button } from '@/ui/components/Button';
import type { ReverifyQuotesPreviewDto, ReverifyQuotesResultDto } from './reverify-types';

export interface ReverifyQuotesDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly runIdShort: string;
  readonly previewLoading: boolean;
  readonly reverifying: boolean;
  readonly reverifyProgress: { readonly processed: number; readonly total: number } | null;
  readonly previewData: ReverifyQuotesPreviewDto | null;
  readonly dryRunData: ReverifyQuotesResultDto | null;
  readonly reverifyResult: ReverifyQuotesResultDto | null;
  readonly error: string | null;
  readonly onConfirmApply: () => void;
  readonly onCancelJob?: () => void;
}

function ReverifySummaryBlock({
  data,
  testIdPrefix,
}: {
  readonly data: ReverifyQuotesResultDto;
  readonly testIdPrefix: string;
}) {
  return (
    <div className="p-3 rounded bg-subtle border border-default space-y-1.5 font-mono text-xs" data-testid={`${testIdPrefix}-summary`}>
      <div className="text-secondary font-medium" data-testid={`${testIdPrefix}-verifier-version`}>
        {data.mode === 'DRY_RUN' ? 'Dry-run preview' : 'Applied'} with verifier v{data.verifierVersion ?? 4}
      </div>
      <div className="text-primary" data-testid={`${testIdPrefix}-unverified-rows`}>
        UNVERIFIED_QUOTE rows verified under v4: {data.unverifiedQuoteRowsVerifiedUnderV4 ?? 0} / {data.unverifiedQuoteRowsBefore ?? 0}
      </div>
      <div className="text-primary" data-testid={`${testIdPrefix}-needs-human-delta`}>
        needsHuman true → false: {data.needsHumanTrueToFalseCount ?? 0} (sole reason: {data.soleUnverifiedQuoteCount ?? 0}, co-occurring kept in review: {data.coOccurringUnverifiedQuoteCount ?? 0})
      </div>
      <div className="text-status-include-fg font-semibold">
        Unverified → Verified: {data.unverifiedToVerified}
      </div>
      <div className="text-status-exclude-fg font-semibold">
        Verified → Unverified (Downgrades): {data.verifiedToUnverified}
      </div>
      <div className="text-muted">Unchanged: {data.unchanged}</div>
      {data.matchBreakdown && (
        <div className="text-[11px] text-secondary">
          Exact: {data.matchBreakdown.exact} · Normalised: {data.matchBreakdown.normalised} · Fuzzy: {data.matchBreakdown.fuzzy} · Unverified: {data.matchBreakdown.unverified}
        </div>
      )}
      <div className="pt-1 border-t border-default text-primary">
        Records needing review: {data.recordsNeedingReviewBefore} → {data.recordsNeedingReviewAfter}
      </div>
      {Boolean(data.fallbackCount && data.fallbackCount > 0) && (
        <div className="pt-1 border-t border-default text-status-review-fg" data-testid="reverify-quotes-fallbacks">
          {data.fallbackCount} record{data.fallbackCount === 1 ? '' : 's'} checked against v1 text because re-extraction failed
        </div>
      )}
      {data.failures && data.failures.length > 0 && (
        <div className="pt-1 border-t border-default text-status-exclude-fg" data-testid="reverify-quotes-failures">
          Failed files ({data.failures.length}): {data.failures.map((f) => `${f.filename} (${f.reason})`).join(', ')}
        </div>
      )}
    </div>
  );
}

export function ReverifyQuotesDialog({
  open,
  onOpenChange,
  runIdShort,
  previewLoading,
  reverifying,
  reverifyProgress,
  previewData,
  dryRunData,
  reverifyResult,
  error,
  onConfirmApply,
  onCancelJob,
}: ReverifyQuotesDialogProps): React.ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Re-verify Quotes</DialogTitle>
          <DialogDescription>
            Dry-run quote verification against extracted full text (v4), then append updated Stage 2 results on confirmation.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div role="alert" className="p-2.5 rounded border border-[var(--status-exclude-fg)] bg-[var(--status-exclude-bg)] text-[var(--status-exclude-fg)] text-xs">
            {error}
          </div>
        )}

        {(previewLoading || reverifying) && reverifyProgress ? (
          <div className="py-3 space-y-2 text-xs" data-testid="reverify-quotes-progress">
            <div className="text-secondary font-medium">
              {previewLoading
                ? `Running dry-run quote check: ${reverifyProgress.processed} / ${reverifyProgress.total}…`
                : `Applying quote re-verification: ${reverifyProgress.processed} / ${reverifyProgress.total}…`}
            </div>
            <div className="w-full h-1.5 rounded bg-subtle overflow-hidden">
              <div
                className="h-full bg-accent transition-all"
                style={{
                  width: `${reverifyProgress.total > 0 ? Math.round((reverifyProgress.processed / reverifyProgress.total) * 100) : 0}%`,
                }}
              />
            </div>
          </div>
        ) : previewLoading ? (
          <div className="py-4 text-xs text-muted text-center" data-testid="reverify-dryrun-loading">
            Running dry-run quote check (no changes written)…
          </div>
        ) : reverifyResult ? (
          <div className="py-2 space-y-3">
            <ReverifySummaryBlock data={reverifyResult} testIdPrefix="reverify" />
          </div>
        ) : (
          <div className="py-2 space-y-3 text-xs text-secondary leading-relaxed">
            <p>
              Run <strong className="font-mono">{runIdShort}</strong> contains{' '}
              <strong>{previewData?.totalStageResults ?? dryRunData?.totalStageResults ?? 0} results</strong> across{' '}
              <strong>{previewData?.totalPdfs ?? dryRunData?.totalPdfs ?? 0} PDFs</strong>.
            </p>
            {dryRunData && <ReverifySummaryBlock data={dryRunData} testIdPrefix="reverify-dryrun" />}
            <p className="text-muted">
              Confirming appends new Stage 2 result rows and logs a quote re-verification audit event (existing rows and human decisions stay intact).
            </p>
          </div>
        )}

        <DialogFooter>
          {reverifyResult ? (
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if ((previewLoading || reverifying) && onCancelJob) {
                    onCancelJob();
                  } else {
                    onOpenChange(false);
                  }
                }}
              >
                Cancel
              </Button>
              <Button
                variant="default"
                size="sm"
                id="btn-confirm-reverify"
                disabled={reverifying || previewLoading || !dryRunData}
                onClick={onConfirmApply}
              >
                {reverifying ? 'Re-verifying…' : 'Confirm & Re-verify'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
