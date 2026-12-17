'use client';

import React, { useEffect, useState } from 'react';
import { Download, FolderSearch, Globe, Loader2, Server } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { toast } from '@/ui/components/Sonner';
import { pollGeminiRequest } from '@/ui/screens/screening/poll-request';
import { formatPdfishRecordChip } from '@/domain/fulltext/pdfish-grouping';
import type { CanonicalRecord, UnpaywallLookupResultUiDto } from '@/ui/types';

export interface FullTextExternalLookupSectionProps {
  readonly projectId: string | null;
  readonly record: CanonicalRecord;
  readonly lastUnpaywallLookup: UnpaywallLookupResultUiDto | null;
  readonly busy: boolean;
  readonly onLookupUnpaywall: () => Promise<void>;
  readonly onRescanRecord?: (recordId: string) => Promise<void>;
  readonly onAttached?: () => void;
}

interface PdfishRecordInfo {
  readonly recordId: string;
  readonly isValid: boolean;
  readonly retrievalStatus?: string;
  readonly title?: string;
  readonly doi?: string;
  readonly fileSizeBytes?: number;
  readonly titleMatchScore?: number;
  readonly validityReason: string;
}

export function FullTextExternalLookupSection({
  projectId,
  record,
  lastUnpaywallLookup,
  busy,
  onLookupUnpaywall,
  onRescanRecord,
  onAttached,
}: FullTextExternalLookupSectionProps): React.ReactElement {
  const [checkingPdfish, setCheckingPdfish] = useState(false);
  const [rescanningFolder, setRescanningFolder] = useState(false);
  const [pdfishInfo, setPdfishInfo] = useState<PdfishRecordInfo | null>(null);
  const [importingFromPdfish, setImportingFromPdfish] = useState(false);

  useEffect(() => {
    setPdfishInfo(null);
  }, [record.id]);

  const handleRescan = async (): Promise<void> => {
    if (!onRescanRecord) return;
    setRescanningFolder(true);
    try {
      await onRescanRecord(record.id);
      onAttached?.();
    } finally {
      setRescanningFolder(false);
    }
  };

  const handleLookupPdfish = async (): Promise<void> => {
    if (!projectId) return;
    setCheckingPdfish(true);
    setPdfishInfo(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/fulltexts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'lookup_pdfish',
          recordId: record.id,
          async: true,
        }),
      });
      let data: { error?: string; record?: PdfishRecordInfo; recordId?: string };
      if (res.status === 202) {
        const acc = (await res.json()) as { requestId: string };
        const poll = await pollGeminiRequest<typeof data>(acc.requestId);
        if (!poll.ok) throw new Error(poll.error || 'PDFish lookup failed');
        data = poll.result ?? {};
      } else {
        data = (await res.json()) as typeof data;
      }
      const resolvedRecord = data.record ?? (data.recordId ? (data as unknown as PdfishRecordInfo) : null);
      if (!resolvedRecord) {
        toast.error(data.error ?? 'PDFish lookup failed');
        return;
      }
      setPdfishInfo(resolvedRecord);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to query PDFish');
    } finally {
      setCheckingPdfish(false);
    }
  };

  const handleImportSinglePdfish = async (): Promise<void> => {
    if (!projectId || !pdfishInfo) return;
    setImportingFromPdfish(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/fulltexts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'import_pdfish',
          recordIds: [record.id],
          async: true,
        }),
      });
      let data: { attachedCount?: number; errors?: Array<string | { recordId?: string; reason?: string }> };
      if (res.status === 202) {
        const acc = (await res.json()) as { requestId: string };
        const poll = await pollGeminiRequest<typeof data>(acc.requestId);
        if (!poll.ok) throw new Error(poll.error || 'Failed to import from PDFish');
        data = poll.result ?? {};
      } else {
        data = (await res.json()) as typeof data;
      }
      if (data.errors && data.errors.length > 0) {
        const firstErr = data.errors[0];
        const msg = typeof firstErr === 'string'
          ? firstErr
          : `${firstErr?.recordId ?? 'record'}: ${firstErr?.reason ?? 'Failed to import from PDFish'}`;
        toast.error(msg);
        return;
      }
      toast.success('Successfully imported and verified PDF from PDFish');
      setPdfishInfo(null);
      onAttached?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setImportingFromPdfish(false);
    }
  };

  const pdfishChip = pdfishInfo ? formatPdfishRecordChip(pdfishInfo) : null;

  return (
    <div className="space-y-2 border-b border-default pb-3">
      {/* Unpaywall OA Lookup */}
      {record.doi && (
        <div className="p-2.5 rounded border border-default bg-subtle flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <Globe className="h-3.5 w-3.5 text-[var(--status-include-text)]" />
            <strong className="text-primary">Unpaywall OA:</strong>{' '}
            <span className="font-mono text-secondary">{record.doi}</span>
            {lastUnpaywallLookup && lastUnpaywallLookup.recordId === record.id && (
              <span className="ml-1 font-mono text-muted">
                {lastUnpaywallLookup.oaUrl ? (
                  <>
                    (
                    <a
                      href={lastUnpaywallLookup.oaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline text-accent hover:text-primary"
                    >
                      {lastUnpaywallLookup.retrieved ? 'OA PDF' : 'Open OA Link'}
                    </a>
                    {' — '}
                    {lastUnpaywallLookup.reason})
                  </>
                ) : (
                  `(${lastUnpaywallLookup.reason})`
                )}
              </span>
            )}
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void onLookupUnpaywall()}
            className="text-xs h-6 px-2"
          >
            Check Unpaywall
          </Button>
        </div>
      )}

      {/* Local pdf_library Scan */}
      {onRescanRecord && (
        <div className="p-2.5 rounded border border-default bg-subtle flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <FolderSearch className="h-3.5 w-3.5 text-accent" />
            <strong className="text-primary">Local Folder:</strong>{' '}
            <span className="text-muted">Scan pdf_library/ for #{record.id.slice(-8)}.pdf</span>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || rescanningFolder}
            onClick={() => void handleRescan()}
            className="text-xs h-6 px-2 gap-1"
          >
            {rescanningFolder && <Loader2 className="h-3 w-3 animate-spin" />}
            <span>{rescanningFolder ? 'Scanning…' : 'Scan pdf_library'}</span>
          </Button>
        </div>
      )}

      {/* PDFish External Service Lookup */}
      <div className="p-2.5 rounded border border-default bg-subtle flex flex-col gap-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Server className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <strong className="text-primary">PDFish Service:</strong>
            <span className="text-muted">Query LAN PDF store</span>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || checkingPdfish}
            onClick={() => void handleLookupPdfish()}
            className="text-xs h-6 px-2 gap-1"
            data-testid="check-pdfish-btn"
          >
            {checkingPdfish && <Loader2 className="h-3 w-3 animate-spin" />}
            <span>{checkingPdfish ? 'Checking…' : 'Check PDFish'}</span>
          </Button>
        </div>

        {pdfishInfo && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-default/40">
            <div className="flex items-center gap-2">
              {pdfishChip && (
                <span className={`px-1.5 py-0.5 rounded text-xs font-semibold ${
                  pdfishChip.badgeClass === 'success'
                    ? 'bg-[var(--status-include-bg)] text-[var(--status-include-text)]'
                    : 'bg-[var(--status-exclude-bg)] text-[var(--status-exclude-text)]'
                }`}>
                  {pdfishChip.label}
                </span>
              )}
              <span className="text-muted text-xs">{pdfishInfo.validityReason}</span>
            </div>

            {pdfishInfo.isValid && (
              <Button
                size="sm"
                variant="default"
                disabled={busy || importingFromPdfish}
                onClick={() => void handleImportSinglePdfish()}
                className="text-xs h-6 px-2 gap-1"
                data-testid="import-pdfish-record-btn"
              >
                {importingFromPdfish ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Download className="h-3 w-3" />
                )}
                <span>Import to Record</span>
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
