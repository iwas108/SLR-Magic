'use client';

import React, { useEffect, useMemo, useState } from 'react';
import type {
  DerivativeValidationResult,
  FileDerivativeRecord,
  ReplacedImageTelemetry,
} from '@/domain/fulltext/pdf-optimization';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { PdfCanvasViewer } from '@/ui/components/PdfCanvasViewer';
import { toast } from '@/ui/components/Sonner';

function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes === undefined) return '—';
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB (${bytes.toLocaleString('en-US')} B)`;
}

function parseValidation(json: string): DerivativeValidationResult | null {
  try { return JSON.parse(json) as DerivativeValidationResult; } catch { return null; }
}

function parseReplacedImages(json: string): readonly ReplacedImageTelemetry[] {
  try {
    const parsed = JSON.parse(json) as { replacedImages?: ReplacedImageTelemetry[] };
    return Array.isArray(parsed.replacedImages) ? parsed.replacedImages : [];
  } catch {
    return [];
  }
}

export interface DerivativeReviewDialogProps {
  readonly open: boolean;
  readonly projectId: string;
  readonly fileId: string;
  readonly fileName: string;
  readonly derivative: FileDerivativeRecord | null;
  readonly onClose: () => void;
  readonly onDecided: (updated: FileDerivativeRecord) => void;
}

export function DerivativeReviewDialog(props: DerivativeReviewDialogProps): React.JSX.Element | null {
  const [syncPage, setSyncPage] = useState<number>(1);
  const [syncScrollRatio, setSyncScrollRatio] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [rejectReason, setRejectReason] = useState<string>('');

  useEffect(() => {
    setSyncPage(1);
    setSyncScrollRatio(null);
    setRejectReason('');
  }, [props.derivative?.id]);

  const validation = useMemo(
    () => (props.derivative ? parseValidation(props.derivative.validationJson) : null),
    [props.derivative]
  );
  const images = useMemo(
    () => (props.derivative ? parseReplacedImages(props.derivative.paramsJson) : []),
    [props.derivative]
  );

  if (!props.open || !props.derivative) return null;
  const d = props.derivative;
  const origUrl = `/api/projects/${encodeURIComponent(props.projectId)}/fulltexts/files/${encodeURIComponent(props.fileId)}`;
  const derivUrl = `/api/projects/${encodeURIComponent(props.projectId)}/fulltexts/derivatives/${encodeURIComponent(d.id)}/file`;

  const handleDecision = async (action: 'CONFIRM' | 'REJECT') => {
    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(props.projectId)}/fulltexts/derivatives/${encodeURIComponent(d.id)}/decision`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action,
            ...(action === 'REJECT' && rejectReason.trim() ? { reason: rejectReason.trim() } : {}),
          }),
        }
      );
      const data = (await res.json()) as { derivative?: FileDerivativeRecord; error?: string };
      if (!res.ok || !data.derivative) {
        toast.error(data.error ?? `Failed to ${action.toLowerCase()} derivative.`);
        return;
      }
      toast.success(action === 'CONFIRM' ? 'Derived PDF confirmed for runs.' : 'Derived PDF rejected.');
      props.onDecided(data.derivative);
    } catch {
      toast.error('Network error while saving derivative decision.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      data-testid="derivative-review-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="Side-by-side derivative review"
    >
      <div className="flex h-[92vh] w-[95vw] max-w-[1440px] flex-col rounded-lg border border-default bg-surface shadow-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-default bg-elevated px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-primary truncate">Side-by-side PDF Review: {props.fileName}</h2>
              <Badge variant={d.status === 'CONFIRMED' ? 'include' : d.status === 'REJECTED' ? 'exclude' : 'review'}>
                {d.status}
              </Badge>
              <Badge variant="outline">Rung: {d.ladderRung ?? d.method}</Badge>
            </div>
            <p className="mt-0.5 text-xs text-secondary">
              Original: {formatBytes(d.originalSizeBytes)} → Optimised: {formatBytes(d.derivedSizeBytes)} · Synchronised page {syncPage}
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={props.onClose}>Close</Button>
        </div>

        <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-default">
          <div className="flex flex-col min-h-0">
            <div className="border-b border-default bg-elevated px-3 py-1.5 text-xs font-medium text-secondary">
              Original PDF ({formatBytes(d.originalSizeBytes)})
            </div>
            <div className="flex-1 min-h-0 overflow-hidden" data-testid="side-by-side-original">
              <PdfCanvasViewer
                pdfUrl={origUrl}
                controlledPage={syncPage}
                onPageChange={setSyncPage}
                scrollRatio={syncScrollRatio}
                onScrollRatioChange={setSyncScrollRatio}
              />
            </div>
          </div>
          <div className="flex flex-col min-h-0">
            <div className="border-b border-default bg-elevated px-3 py-1.5 text-xs font-medium text-secondary">
              Optimised PDF ({formatBytes(d.derivedSizeBytes)})
            </div>
            <div className="flex-1 min-h-0 overflow-hidden" data-testid="side-by-side-derived">
              {d.derivedRelPath && d.status !== 'FAILED_VALIDATION' ? (
                <PdfCanvasViewer
                  pdfUrl={derivUrl}
                  controlledPage={syncPage}
                  onPageChange={setSyncPage}
                  scrollRatio={syncScrollRatio}
                  onScrollRatioChange={setSyncScrollRatio}
                />
              ) : (
                <div className="p-4 text-xs text-secondary">
                  No derived PDF file available ({validation?.failureReason ?? d.status}).
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="max-h-56 overflow-y-auto border-t border-default bg-elevated px-4 py-3 space-y-3 text-xs">
          {validation && (
            <div className="flex flex-wrap items-center gap-2" data-testid="derivative-validation-gates">
              <span className="font-semibold text-primary">5 Mandatory Gates:</span>
              <Badge variant={validation.pageCountEqual ? 'include' : 'exclude'}>Pages {validation.pageCountEqual ? 'PASS' : 'FAIL'}</Badge>
              <Badge variant={validation.fontsEqual ? 'include' : 'exclude'}>Fonts {validation.fontsEqual ? 'PASS' : 'FAIL'}</Badge>
              <Badge variant={validation.contentStreamsEqual ? 'include' : 'exclude'}>Content streams {validation.contentStreamsEqual ? 'PASS' : 'FAIL'}</Badge>
              <Badge variant={validation.extractedTextEqual ? 'include' : 'exclude'}>Extracted text {validation.extractedTextEqual ? 'PASS' : 'FAIL'}</Badge>
              <Badge variant={validation.underTargetBytes ? 'include' : 'exclude'}>Size ≤ 49 MB {validation.underTargetBytes ? 'PASS' : 'FAIL'}</Badge>
            </div>
          )}

          <div>
            <div className="font-semibold text-primary mb-1">Replaced Images ({images.length})</div>
            {images.length === 0 ? (
              <p className="text-secondary">No image streams were re-encoded (lossless stream recompression only).</p>
            ) : (
              <div className="overflow-x-auto rounded border border-default bg-surface">
                <table className="w-full text-left text-[11px]" data-testid="replaced-images-table">
                  <thead className="border-b border-default bg-elevated text-secondary">
                    <tr>
                      <th className="px-2 py-1">Page</th>
                      <th className="px-2 py-1">Class</th>
                      <th className="px-2 py-1">Original (px · DPI)</th>
                      <th className="px-2 py-1">New (px · DPI)</th>
                      <th className="px-2 py-1">Encoding / Quality</th>
                      <th className="px-2 py-1 text-right">Bytes Before → After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-subtle font-mono">
                    {images.map((img, idx) => (
                      <tr key={`${img.page}-${img.objectName}-${idx}`}>
                        <td className="px-2 py-1">p.{img.page}</td>
                        <td className="px-2 py-1 font-sans">{img.imageClass}</td>
                        <td className="px-2 py-1">{img.originalPixelWidth}×{img.originalPixelHeight} · {img.originalEffectiveDpi} dpi</td>
                        <td className="px-2 py-1">{img.newPixelWidth}×{img.newPixelHeight} · {img.newEffectiveDpi} dpi</td>
                        <td className="px-2 py-1">{img.encoding}{img.quality !== null ? ` q${img.quality}` : ''}</td>
                        <td className="px-2 py-1 text-right">{img.bytesBefore.toLocaleString('en-US')} → {img.bytesAfter.toLocaleString('en-US')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-default bg-surface px-4 py-2.5">
          <input
            type="text"
            aria-label="Rejection reason"
            placeholder="Optional rejection reason..."
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            className="h-8 flex-1 min-w-[200px] rounded border border-default bg-surface px-2.5 text-xs text-primary"
          />
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={submitting}
              data-testid="reject-derivative-btn"
              onClick={() => void handleDecision('REJECT')}
            >
              Reject
            </Button>
            <Button
              size="sm"
              variant="default"
              disabled={submitting || !validation?.passed}
              data-testid="confirm-derivative-btn"
              onClick={() => void handleDecision('CONFIRM')}
            >
              Confirm derivative
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
