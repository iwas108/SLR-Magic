'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileWarning,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { broadcastSync, subscribeSyncChannel } from '@/lib/sync-utils';
import type { EffectivePdfLimits } from '@/lib/pdf-optimization/pdf-optimization';
import type {
  OversizedPaperListItem,
  SerializedDerivativeRecord,
} from '@/lib/services/oversized-pdf-service';
import PdfPreview from './paper-details/PdfPreview';

interface OversizedPdfPrepModalProps {
  readonly isOpen: boolean;
  readonly projectId: string;
  readonly onClose: () => void;
  readonly formatBytes?: (bytes: number) => string;
  readonly showToast?: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
  readonly onChanged?: () => void;
}

function defaultFormatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(Math.abs(bytes)) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
}

function getStatusBadge(item: OversizedPaperListItem): { label: string; className: string } {
  if (item.isConfirmedAndValid) {
    return {
      label: 'Confirmed',
      className: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    };
  }
  if (item.staleReason) {
    return {
      label: 'Re-prep Needed',
      className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
    };
  }
  const st = item.latestDerivative?.status;
  if (st === 'PENDING_CONFIRMATION') {
    return {
      label: 'Pending Approval',
      className: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30',
    };
  }
  if (st === 'REJECTED') {
    return {
      label: 'Rejected',
      className: 'bg-muted text-muted-foreground border-border',
    };
  }
  if (st === 'FAILED_VALIDATION') {
    return {
      label: 'Validation Failed',
      className: 'bg-destructive/15 text-destructive border-destructive/30',
    };
  }
  if (st === 'FLOOR_EXHAUSTED') {
    return {
      label: 'Floor Exhausted',
      className: 'bg-destructive/15 text-destructive border-destructive/30',
    };
  }
  if (st === 'WRONG_FILE') {
    return {
      label: 'Wrong File',
      className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
    };
  }
  return {
    label: 'Needs Prep',
    className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  };
}

function GateChip({ label, ok }: { readonly label: string; readonly ok: boolean | undefined }) {
  return (
    <div
      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 ${
        ok
          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
          : 'bg-destructive/10 border-destructive/30 text-destructive'
      }`}
    >
      {ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
      <span>{label}</span>
    </div>
  );
}

export default function OversizedPdfPrepModal({
  isOpen,
  projectId,
  onClose,
  formatBytes = defaultFormatBytes,
  showToast,
  onChanged,
}: OversizedPdfPrepModalProps) {
  const [loading, setLoading] = useState(false);
  const [limits, setLimits] = useState<EffectivePdfLimits | null>(null);
  const [papers, setPapers] = useState<OversizedPaperListItem[]>([]);
  const [selectedPaperId, setSelectedPaperId] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [deciding, setDeciding] = useState(false);

  const loadData = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/pdf/oversized?projectId=${encodeURIComponent(projectId)}`);
      const data = await res.json();
      if (res.ok && data.success) {
        setLimits(data.limits);
        const list = (data.papers ?? []) as OversizedPaperListItem[];
        setPapers(list);
        setSelectedPaperId((prev) =>
          prev && list.some((p) => p.paperId === prev) ? prev : list[0]?.paperId ?? null
        );
      } else {
        showToast?.(data.error || 'Failed to load oversized PDFs', 'error');
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Failed to load oversized PDFs', 'error');
    } finally {
      setLoading(false);
    }
  }, [projectId, showToast]);

  const loadDataRef = useRef(loadData);
  loadDataRef.current = loadData;

  useEffect(() => {
    if (isOpen && projectId) {
      loadData();
    }
  }, [isOpen, projectId, loadData]);

  useEffect(() => {
    const unsubscribe = subscribeSyncChannel((syncType) => {
      if (isOpen && (syncType === 'SYNC_PAPERS' || syncType === 'SYNC_PROJECTS')) {
        loadDataRef.current();
      }
    });
    return unsubscribe;
  }, [isOpen]);

  if (!isOpen) return null;

  const selected = papers.find((p) => p.paperId === selectedPaperId) ?? null;
  const deriv: SerializedDerivativeRecord | null = selected?.latestDerivative ?? null;
  const val = (deriv?.validation ?? {}) as Record<string, any>;
  const wrongFileHardBlocked = Boolean(deriv?.status === 'WRONG_FILE' && val.hardBlocked);

  const handlePrepare = async (allowWrongFileOverride: boolean = false) => {
    if (!selected || preparing) return;
    setPreparing(true);
    try {
      const res = await fetch('/api/pdf/oversized/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          paperId: selected.paperId,
          allowWrongFileOverride,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast?.(data.error || 'Failed to prepare derivative', 'error');
        return;
      }
      const status = data.derivative?.status;
      if (status === 'PENDING_CONFIRMATION') {
        showToast?.('Validated derivative ready for side-by-side approval.', 'success');
      } else {
        showToast?.(`Preparation finished with status: ${status}`, 'warning');
      }
      await loadData();
      broadcastSync('SYNC_PAPERS');
      onChanged?.();
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Failed to prepare derivative', 'error');
    } finally {
      setPreparing(false);
    }
  };

  const handleDecision = async (action: 'CONFIRM' | 'REJECT') => {
    if (!deriv || deciding) return;
    setDeciding(true);
    try {
      const res = await fetch(`/api/pdf/oversized/${encodeURIComponent(deriv.id)}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, action }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast?.(data.error || `Failed to ${action.toLowerCase()} derivative`, 'error');
        return;
      }
      showToast?.(
        action === 'CONFIRM'
          ? 'Derivative confirmed and active for LLM calls.'
          : 'Derivative rejected and deleted.',
        action === 'CONFIRM' ? 'success' : 'info'
      );
      await loadData();
      broadcastSync('SYNC_PAPERS');
      onChanged?.();
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Failed to save decision', 'error');
    } finally {
      setDeciding(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-7xl h-[90vh] bg-card border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-border bg-secondary/30 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400">
              <FileWarning className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Oversized PDF Prep (Non-Destructive Derivative Review)
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Original PDFs are never altered. Validated derivatives are generated only when an original exceeds your configured LLM limit.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {limits && (
              <span className="px-3 py-1 rounded-full bg-secondary border border-border text-[11px] font-mono text-foreground">
                Limit: {limits.maxSizeMb} MB · {limits.maxPages} pages{' '}
                <span className="text-muted-foreground">
                  ({limits.source === 'project_override' ? 'Project Override' : 'Global Default'})
                </span>
              </span>
            )}
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="p-1.5 rounded-lg border border-border bg-background hover:bg-secondary text-muted-foreground hover:text-foreground disabled:opacity-50"
              title="Refresh list"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
              title="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left Pane: Oversized Paper List */}
          <div className="w-80 border-r border-border bg-secondary/10 flex flex-col overflow-hidden shrink-0">
            <div className="px-3.5 py-2.5 border-b border-border/60 text-[11px] font-bold text-muted-foreground uppercase tracking-wide flex justify-between">
              <span>Tracked PDFs ({papers.length})</span>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-border/50">
              {loading && papers.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Scanning project PDFs...
                </div>
              ) : papers.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground space-y-2">
                  <ShieldCheck className="w-8 h-8 text-emerald-500 mx-auto opacity-80" />
                  <p className="font-semibold text-foreground">No Oversized PDFs</p>
                  <p>All local PDFs in this project are within the configured limits.</p>
                </div>
              ) : (
                papers.map((item) => {
                  const badge = getStatusBadge(item);
                  const active = selected?.paperId === item.paperId;
                  return (
                    <button
                      key={item.paperId}
                      type="button"
                      onClick={() => setSelectedPaperId(item.paperId)}
                      className={`w-full text-left p-3 space-y-1.5 transition-colors cursor-pointer ${
                        active ? 'bg-primary/10 border-l-2 border-l-primary' : 'hover:bg-secondary/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] text-muted-foreground truncate">
                          {item.paperId}
                        </span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${badge.className}`}>
                          {badge.label}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-foreground line-clamp-2 leading-snug">
                        {item.title || '(Untitled Paper)'}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] text-muted-foreground font-mono">
                        <span>{formatBytes(item.originalSizeBytes)}</span>
                        <span>·</span>
                        <span>{item.pageCount > 0 ? `${item.pageCount} pp` : '? pp'}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Derivative Inspection & Side-by-Side Comparison */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-background/40">
            {!selected ? (
              <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
                Select a paper on the left to inspect or prepare a validated derivative.
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col p-4 gap-3 overflow-hidden">
                {/* Summary + Actions Bar */}
                <div className="p-3.5 rounded-xl bg-card border border-border/70 space-y-3 shrink-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <h4 className="text-xs font-bold text-foreground truncate">{selected.title}</h4>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground font-mono">
                        <span>Original: {formatBytes(selected.originalSizeBytes)}</span>
                        {deriv?.derivedSizeBytes != null && (
                          <span className="text-foreground font-bold">
                            → Derived: {formatBytes(deriv.derivedSizeBytes)}
                          </span>
                        )}
                        <span>Pages: {selected.pageCount}</span>
                        {deriv?.ladderRung && (
                          <span className="px-2 py-0.5 rounded bg-secondary text-foreground">
                            Rung: {deriv.ladderRung}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handlePrepare(false)}
                        disabled={preparing || deciding}
                        className="px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/95 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {preparing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {deriv ? 'Re-prepare Derivative' : 'Prepare Validated Derivative'}
                      </button>

                      {deriv?.status === 'WRONG_FILE' && !wrongFileHardBlocked && (
                        <button
                          type="button"
                          onClick={() => handlePrepare(true)}
                          disabled={preparing || deciding}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold"
                        >
                          Proceed Anyway (Override Warning)
                        </button>
                      )}

                      {deriv?.status === 'PENDING_CONFIRMATION' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDecision('CONFIRM')}
                            disabled={deciding || preparing}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Confirm &amp; Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision('REJECT')}
                            disabled={deciding || preparing}
                            className="px-3 py-1.5 rounded-lg border border-destructive/40 bg-destructive/10 hover:bg-destructive/20 text-destructive text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Reject &amp; Delete
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {selected.staleReason && (
                    <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-[11px] flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{selected.staleReason}</span>
                    </div>
                  )}

                  {val.failureReason && (
                    <div className="p-2.5 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-[11px] flex items-start gap-2">
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{String(val.failureReason)}</span>
                    </div>
                  )}

                  {deriv && deriv.method !== 'WRONG_FILE_CHECK' && (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <GateChip label="Page Count" ok={Boolean(val.pageCountEqual)} />
                      <GateChip label="Fonts" ok={Boolean(val.fontsEqual)} />
                      <GateChip label="Content Streams" ok={Boolean(val.contentStreamsEqual)} />
                      <GateChip label="Extracted Text" ok={Boolean(val.extractedTextEqual)} />
                      <GateChip label="Under Target" ok={Boolean(val.underTargetBytes)} />
                    </div>
                  )}
                </div>

                {/* Side-by-Side PDF Comparison */}
                <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-3 overflow-hidden">
                  <div className="flex flex-col border border-border rounded-xl overflow-hidden bg-card min-h-0">
                    <div className="px-3 py-2 border-b border-border bg-secondary/30 text-[11px] font-bold text-foreground shrink-0">
                      Original PDF ({formatBytes(selected.originalSizeBytes)})
                    </div>
                    <div className="flex-1 min-h-0">
                      <PdfPreview localPdfPath={selected.originalRelPath} />
                    </div>
                  </div>

                  <div className="flex flex-col border border-border rounded-xl overflow-hidden bg-card min-h-0">
                    <div className="px-3 py-2 border-b border-border bg-secondary/30 text-[11px] font-bold text-foreground shrink-0">
                      {deriv?.derivedRelPath
                        ? `Validated Derivative (${formatBytes(deriv.derivedSizeBytes ?? 0)})`
                        : 'Validated Derivative Preview'}
                    </div>
                    <div className="flex-1 min-h-0 flex items-center justify-center">
                      {deriv?.derivedRelPath ? (
                        <PdfPreview localPdfPath={deriv.derivedRelPath} />
                      ) : (
                        <p className="text-xs text-muted-foreground px-6 text-center">
                          Click &ldquo;Prepare Validated Derivative&rdquo; above to generate and inspect a non-destructive derivative before approving.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
