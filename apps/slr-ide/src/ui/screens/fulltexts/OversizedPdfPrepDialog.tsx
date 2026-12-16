'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { DerivativeValidationResult, FileDerivativeRecord } from '@/domain/fulltext/pdf-optimization';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { toast } from '@/ui/components/Sonner';
import { DerivativeReviewDialog } from './DerivativeReviewDialog';

export interface OversizedWrongFileFlagUi {
  readonly flagged: boolean;
  readonly hardBlocked: boolean;
  readonly reasons: readonly string[];
}

export interface OversizedItemUi {
  readonly fileId: string;
  readonly recordId: string;
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly pageCount: number;
  readonly wrongFileFlag: OversizedWrongFileFlagUi;
  readonly latestDerivative: FileDerivativeRecord | null;
}

function getFailureReason(d: FileDerivativeRecord | null): string | null {
  if (!d) return null;
  if (d.rejectionReason) return d.rejectionReason;
  try {
    const parsed = JSON.parse(d.validationJson) as DerivativeValidationResult;
    return parsed.failureReason ?? null;
  } catch {
    return null;
  }
}

export function OversizedPdfPrepDialog(props: {
  readonly open: boolean;
  readonly projectId: string | null;
  readonly onClose: () => void;
  readonly onChanged?: () => void;
}): React.JSX.Element | null {
  const [items, setItems] = useState<readonly OversizedItemUi[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyFileId, setBusyFileId] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);
  const [reviewItem, setReviewItem] = useState<OversizedItemUi | null>(null);

  const fetchItems = useCallback(async () => {
    if (!props.projectId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(props.projectId)}/fulltexts/prepare-oversized`);
      const data = (await res.json()) as { items?: OversizedItemUi[]; error?: string };
      if (res.ok && data.items) {
        setItems(data.items);
      } else {
        toast.error(data.error ?? 'Failed to load oversized PDFs.');
      }
    } catch {
      toast.error('Network error while loading oversized PDFs.');
    } finally {
      setLoading(false);
    }
  }, [props.projectId]);

  useEffect(() => {
    if (props.open) void fetchItems();
  }, [props.open, fetchItems]);

  if (!props.open || !props.projectId) return null;

  const anyPreparing = busyFileId !== null || batchProgress !== null;
  const eligibleBatch = items.filter((i) => !i.wrongFileFlag.flagged && i.latestDerivative?.status !== 'CONFIRMED');

  const handlePrepare = async (item: OversizedItemUi, allowWrongFileOverride: boolean, openReviewAfter = true) => {
    if (!props.projectId) return;
    setBusyFileId(item.fileId);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(props.projectId)}/fulltexts/prepare-oversized`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileId: item.fileId, allowWrongFileOverride }),
      });
      const data = (await res.json()) as { derivative?: FileDerivativeRecord; error?: string };
      if (!res.ok || !data.derivative) {
        toast.error(data.error ?? 'Failed to prepare oversized PDF.');
        return;
      }
      toast.success(`Prepared ${item.fileName} (${data.derivative.status}).`);
      await fetchItems();
      props.onChanged?.();
      if (openReviewAfter && data.derivative.status === 'PENDING_CONFIRMATION') {
        setReviewItem({ ...item, latestDerivative: data.derivative });
      }
    } catch {
      toast.error('Network error while preparing oversized PDF.');
    } finally {
      setBusyFileId(null);
    }
  };

  const handlePrepareAll = async () => {
    if (!props.projectId || anyPreparing || eligibleBatch.length === 0) return;
    const queue = [...eligibleBatch];
    for (let idx = 0; idx < queue.length; idx += 1) {
      setBatchProgress({ current: idx + 1, total: queue.length });
      await handlePrepare(queue[idx]!, false, false);
    }
    setBatchProgress(null);
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4"
        data-testid="oversized-pdf-prep-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Prepare oversized PDFs"
      >
        <div className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-lg border border-default bg-surface shadow-xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-default bg-elevated px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-primary">Prepare oversized PDFs (&gt; 50 MiB)</h2>
              <p className="text-xs text-secondary">
                Lossless stream recompression followed by image-only downsampling (content streams and fonts stay byte-identical).
              </p>
            </div>
            <div className="flex items-center gap-2">
              {eligibleBatch.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={anyPreparing}
                  data-testid="prepare-all-oversized-btn"
                  onClick={() => void handlePrepareAll()}
                >
                  {batchProgress ? `Preparing ${batchProgress.current} of ${batchProgress.total}...` : `Prepare all (${eligibleBatch.length})`}
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={anyPreparing} onClick={props.onClose}>Close</Button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-2">
            {loading && <p className="text-xs text-secondary">Loading oversized PDFs...</p>}
            {!loading && items.length === 0 && (
              <p className="text-xs text-secondary">No eligible attached PDFs exceed 50 MiB.</p>
            )}
            {items.map((item) => {
              const d = item.latestDerivative;
              const isBusy = busyFileId === item.fileId;
              const flagged = item.wrongFileFlag.flagged;
              const hardBlocked = item.wrongFileFlag.hardBlocked;
              const failureReason = getFailureReason(d);
              return (
                <div
                  key={item.fileId}
                  data-testid={`oversized-item-${item.recordId}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded border border-default bg-elevated p-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-secondary">{item.recordId.slice(-8)}</span>
                      <span className="font-medium text-primary truncate">{item.fileName}</span>
                      {d && (
                        <Badge variant={d.status === 'CONFIRMED' ? 'include' : d.status === 'REJECTED' || d.status === 'FAILED_VALIDATION' ? 'exclude' : 'review'}>
                          {d.status}
                        </Badge>
                      )}
                    </div>
                    <div className="text-secondary">
                      Size: {(item.sizeBytes / (1024 * 1024)).toFixed(2)} MB · Pages: {item.pageCount}
                      {d?.derivedSizeBytes ? ` → ${(d.derivedSizeBytes / (1024 * 1024)).toFixed(2)} MB (${d.ladderRung ?? d.method})` : ''}
                    </div>
                    {flagged && (
                      <div className="text-amber-700 dark:text-amber-400">
                        Wrong-file check: {item.wrongFileFlag.reasons.join(', ')}
                      </div>
                    )}
                    {failureReason && (
                      <div className="text-red-600 dark:text-red-400">{failureReason}</div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {d && d.derivedRelPath && d.status !== 'FAILED_VALIDATION' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        data-testid={`review-derivative-${item.recordId}`}
                        onClick={() => setReviewItem(item)}
                      >
                        Review side-by-side
                      </Button>
                    )}
                    {!flagged && (
                      <Button
                        size="sm"
                        variant="default"
                        disabled={anyPreparing}
                        data-testid={`prepare-oversized-${item.recordId}`}
                        onClick={() => void handlePrepare(item, false)}
                      >
                        {isBusy ? 'Preparing...' : 'Prepare'}
                      </Button>
                    )}
                    {flagged && !hardBlocked && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={anyPreparing}
                        data-testid={`override-prepare-${item.recordId}`}
                        onClick={() => void handlePrepare(item, true)}
                      >
                        {isBusy ? 'Preparing...' : 'Proceed anyway'}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <DerivativeReviewDialog
        open={Boolean(reviewItem)}
        projectId={props.projectId}
        fileId={reviewItem?.fileId ?? ''}
        fileName={reviewItem?.fileName ?? ''}
        derivative={reviewItem?.latestDerivative ?? null}
        onClose={() => setReviewItem(null)}
        onDecided={() => {
          setReviewItem(null);
          void fetchItems();
          props.onChanged?.();
        }}
      />
    </>
  );
}
