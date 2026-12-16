'use client';

import React from 'react';
import { CheckCircle2, Loader2, RefreshCw, Server, XCircle } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import type { PdfishConfigUiDto } from '@/ui/types';

export interface PdfishConnectionBarProps {
  readonly config: PdfishConfigUiDto | null;
  readonly testing: boolean;
  readonly loading: boolean;
  readonly importing: boolean;
  readonly testResult: { ok: boolean; message: string } | null;
  readonly onTestConnection: () => Promise<void>;
  readonly onRefresh: () => Promise<void>;
}

export function PdfishConnectionBar({
  config,
  testing,
  loading,
  importing,
  testResult,
  onTestConnection,
  onRefresh,
}: PdfishConnectionBarProps): React.ReactElement {
  return (
    <div className="p-3.5 rounded border border-default bg-subtle flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-[var(--accent-primary)]" />
          <span className="text-xs font-semibold text-primary">PDFish Service Endpoint:</span>
          <span className="font-mono text-xs text-secondary">
            {config?.baseUrl ?? 'http://localhost:5000'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={testing || importing}
            onClick={() => void onTestConnection()}
            className="text-xs h-7 gap-1"
            data-testid="pdfish-drawer-test-btn"
          >
            {testing && <Loader2 className="h-3 w-3 animate-spin" />}
            <span>Test Connection</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={loading || importing}
            onClick={() => void onRefresh()}
            className="text-xs h-7 gap-1"
            data-testid="pdfish-drawer-refresh-btn"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {testResult && (
        <div
          className={`p-2 rounded text-xs flex items-center gap-1.5 border ${
            testResult.ok
              ? 'bg-[var(--status-include-bg)] text-[var(--status-include-text)] border-[var(--status-include-border)]'
              : 'bg-[var(--status-exclude-bg)] text-[var(--status-exclude-text)] border-[var(--status-exclude-border)]'
          }`}
        >
          {testResult.ok ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <XCircle className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{testResult.message}</span>
        </div>
      )}
    </div>
  );
}
