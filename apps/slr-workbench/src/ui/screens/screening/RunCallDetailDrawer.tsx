'use client';

import React, { useEffect } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { RunCallDetailDto } from '@/domain/screening/run-call-detail';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { RunCallResultTab } from './RunCallResultTab';
import { RunCallJsonViewer } from './RunCallJsonViewer';

export type CallDetailTabId = 'result' | 'json' | 'settings' | 'attempts';

interface RunCallDetailDrawerProps {
  readonly open: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly detail: RunCallDetailDto | null;
  readonly activeTab: CallDetailTabId;
  readonly onChangeTab: (tab: CallDetailTabId) => void;
  readonly onClose: () => void;
  readonly onPrev: (() => void) | null;
  readonly onNext: (() => void) | null;
}

function RequestSettingsTab({ detail }: { readonly detail: RunCallDetailDto }): React.JSX.Element {
  const rows: ReadonlyArray<{ readonly label: string; readonly value: string }> = [
    { label: 'Model', value: detail.modelId },
    { label: 'Service tier', value: detail.serviceTier ?? 'standard' },
    { label: 'Thinking level', value: detail.thinkingLevel },
    { label: 'Max output tokens', value: detail.maxOutputTokens !== null ? `${detail.maxOutputTokens.toLocaleString('en-US')} tok` : '—' },
    { label: 'Streamed', value: detail.streamed ? 'Yes' : 'No' },
    { label: 'Segments', value: detail.segments.toLocaleString('en-US') },
    { label: 'Protocol version', value: `v${detail.protocolSemver}${detail.protocolHashShort ? ` (${detail.protocolHashShort})` : ''}` },
    { label: 'Protocol hash (SHA-256)', value: detail.protocolHash || '—' },
    { label: 'Request hash', value: detail.requestHash || '—' },
    { label: 'Prompt / stage hash', value: detail.promptHash || '—' },
    { label: 'Input method', value: detail.inputMethod || '—' },
    { label: 'PDF SHA-256', value: detail.pdfSha256 || '—' },
    ...(detail.derivativeId ? [{ label: 'Derivative ID', value: detail.derivativeId }] : []),
    ...(detail.originalFileSha256 ? [{ label: 'Original PDF SHA-256', value: detail.originalFileSha256 }] : []),
    ...(detail.uploadedFileSha256 ? [{ label: 'Uploaded PDF SHA-256', value: detail.uploadedFileSha256 }] : []),
  ];

  return (
    <div className="overflow-x-auto rounded border border-[var(--border-default)] bg-[var(--bg-surface)]" data-testid="call-detail-settings-tab">
      <table className="w-full text-left text-xs">
        <tbody className="divide-y divide-[var(--border-subtle)]">
          {rows.map((r) => (
            <tr key={r.label}>
              <th className="w-48 bg-[var(--bg-elevated)] px-3.5 py-2.5 font-medium text-[var(--text-secondary)]">{r.label}</th>
              <td data-identifier="setting-value" className="px-3.5 py-2.5 break-all font-mono text-[var(--text-primary)]">{r.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AttemptsTelemetryTab({ detail }: { readonly detail: RunCallDetailDto }): React.JSX.Element {
  return (
    <div className="space-y-3" data-testid="call-detail-attempts-tab">
      <div className="overflow-x-auto rounded border border-[var(--border-default)] bg-[var(--bg-surface)]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border-default)] bg-[var(--bg-elevated)] text-[11px] uppercase text-[var(--text-secondary)]">
            <tr>
              <th className="px-3 py-2 font-semibold">Attempt</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              <th className="px-3 py-2 font-semibold">Error / Warning</th>
              <th className="px-3 py-2 font-semibold text-right">Latency</th>
              <th className="px-3 py-2 font-semibold text-right">In Tok</th>
              <th className="px-3 py-2 font-semibold text-right">Out Tok</th>
              <th className="px-3 py-2 font-semibold text-right">Think Tok</th>
              <th className="px-3 py-2 font-semibold text-right">Cached Tok</th>
              <th className="px-3 py-2 font-semibold text-right">Segs</th>
              <th className="px-3 py-2 font-semibold text-right">Cost</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)] font-mono">
            {detail.attempts.map((a) => (
              <tr key={a.id} className={a.id === detail.callId ? 'bg-[var(--bg-selected)]' : ''}>
                <td className="px-3 py-2 font-semibold text-[var(--text-primary)]">#{a.attemptNumber}</td>
                <td className="px-3 py-2">
                  <Badge variant={a.status === 'completed' ? 'include' : a.status === 'incomplete' ? 'review' : 'exclude'}>{a.status}</Badge>
                </td>
                <td data-identifier="attempt-error" className="px-3 py-2 font-sans text-[var(--text-secondary)]">
                  {a.errorCode || a.errorMessage ? `${a.errorCode ?? 'ERR'}: ${a.errorMessage ?? ''}` : a.warning ?? '—'}
                </td>
                <td className="px-3 py-2 text-right text-[var(--text-primary)]">{(a.durationMs / 1000).toFixed(2)} s</td>
                <td className="px-3 py-2 text-right text-[var(--text-primary)]">{a.inputTokens.toLocaleString('en-US')}</td>
                <td className="px-3 py-2 text-right text-[var(--text-primary)]">{a.outputTokens.toLocaleString('en-US')}</td>
                <td className="px-3 py-2 text-right text-[var(--text-primary)]">{a.thinkingTokens.toLocaleString('en-US')}</td>
                <td className="px-3 py-2 text-right text-[var(--text-secondary)]">{a.cachedTokens.toLocaleString('en-US')}</td>
                <td className="px-3 py-2 text-right text-[var(--text-secondary)]">{a.segments}</td>
                <td className="px-3 py-2 text-right text-[var(--text-primary)]">${a.costUsd.toFixed(4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function RunCallDetailDrawer({
  open, loading, error, detail, activeTab, onChangeTab, onClose, onPrev, onNext,
}: RunCallDetailDrawerProps): React.JSX.Element | null {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      const isEditing = tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (isEditing) return;
      if ((e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') && onPrev) {
        e.preventDefault();
        onPrev();
      } else if ((e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') && onNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, onPrev, onNext]);

  if (!open) return null;

  const tabs: ReadonlyArray<{ readonly id: CallDetailTabId; readonly label: string }> = [
    { id: 'result', label: 'Result' },
    { id: 'json', label: 'JSON' },
    { id: 'settings', label: 'Request & settings' },
    { id: 'attempts', label: `Attempts & telemetry${detail ? ` (${detail.attempts.length})` : ''}` },
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={onClose} data-testid="run-call-detail-backdrop">
      <aside
        className="flex h-full w-full max-w-4xl flex-col border-l border-[var(--border-default)] bg-[var(--bg-canvas)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="LLM Call Detail"
        data-testid="run-call-detail-drawer"
      >
        <header className="flex items-start justify-between gap-4 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-5 py-3.5">
          <div className="min-w-0 flex-1 space-y-1">
            <div data-identifier="call-header-meta" className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] font-mono">
              <span className="font-semibold text-[var(--text-primary)]" data-testid="call-detail-record-id">{detail?.recordId ?? '—'}</span>
              {detail?.recordYear && <span>({detail.recordYear})</span>}
              {detail && <span>• Call {detail.callId.slice(0, 10)}</span>}
              {detail && <span>• {(detail.durationMs / 1000).toFixed(2)} s</span>}
              {detail && <span>• {(detail.inputTokens + detail.outputTokens + detail.thinkingTokens).toLocaleString('en-US')} tok</span>}
            </div>
            <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]" title={detail?.recordTitle}>
              {detail?.recordTitle ?? (loading ? 'Loading call detail…' : 'No call recorded')}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button size="sm" variant="secondary" disabled={!onPrev} onClick={() => onPrev?.()} title="Previous record (↑ or K)" data-testid="call-detail-prev-btn">
              <ChevronUp className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="secondary" disabled={!onNext} onClick={() => onNext?.()} title="Next record (↓ or J)" data-testid="call-detail-next-btn">
              <ChevronDown className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="ghost" onClick={onClose} title="Close (Esc)" data-testid="call-detail-close-btn">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <nav className="flex items-center gap-1 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] px-5">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id} type="button" onClick={() => onChangeTab(tab.id)} data-testid={`call-detail-tab-${tab.id}`}
                className={`border-b-2 px-3.5 py-2.5 text-xs font-medium transition-colors ${
                  active ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]' : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        <div className="flex-1 overflow-y-auto p-5">
          {loading && !detail ? (
            <div className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-center text-xs text-[var(--text-secondary)]">
              Loading call detail…
            </div>
          ) : error || !detail ? (
            <div className="rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-center text-xs text-[var(--text-secondary)]" data-testid="call-detail-empty">
              {error ?? 'No call recorded for this record.'}
            </div>
          ) : detail.blindLocked && (activeTab === 'result' || activeTab === 'json') ? (
            <div className="rounded border border-status-review-border bg-subtle p-6 text-xs text-status-review-fg space-y-2" data-testid="call-detail-blind-shield">
              <div className="font-semibold text-primary">AI Stage 4 output hidden under D38 blindness lock</div>
              <p>Parsed Stage 4 codings, extracted quotes, and raw LLM JSON for this paper are withheld until all active independent core-field draws are blind-coded. Operational request settings and telemetry remain available in the other tabs.</p>
            </div>
          ) : activeTab === 'result' ? (
            <RunCallResultTab detail={detail} />
          ) : activeTab === 'json' ? (
            <RunCallJsonViewer rawResponseText={detail.rawResponseText} isValidJson={detail.isValidJson} runId={detail.runId} recordId={detail.recordId} callId={detail.callId} />
          ) : activeTab === 'settings' ? (
            <RequestSettingsTab detail={detail} />
          ) : (
            <AttemptsTelemetryTab detail={detail} />
          )}
        </div>
      </aside>
    </div>
  );
}
