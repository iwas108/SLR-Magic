'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { themeTokens } from '@/ui/theme/tokens';
import type { SystemStatusUiDto } from '@/ui/types';

export interface RetrievalSettingsPanelProps {
  readonly systemStatus: SystemStatusUiDto;
  readonly onSystemUpdated: () => void;
}

export function RetrievalSettingsPanel({
  systemStatus,
  onSystemUpdated,
}: RetrievalSettingsPanelProps): React.ReactElement {
  const isDirtyRef = useRef(false);
  const [unpaywallEnabled, setUnpaywallEnabled] = useState(
    systemStatus.settings.unpaywallEnabled
  );
  const [unpaywallEmail, setUnpaywallEmail] = useState(
    systemStatus.settings.unpaywallEmail
  );
  const [pdfishEnabled, setPdfishEnabled] = useState(
    systemStatus.settings.pdfishEnabled ?? false
  );
  const [pdfishBaseUrl, setPdfishBaseUrl] = useState(
    systemStatus.settings.pdfishBaseUrl ?? 'http://localhost:5000'
  );
  const [maxPdfSizeMb, setMaxPdfSizeMb] = useState(
    String(systemStatus.settings.maxPdfSizeMb ?? 50)
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (isDirtyRef.current) return;
    setUnpaywallEnabled(systemStatus.settings.unpaywallEnabled);
    setUnpaywallEmail(systemStatus.settings.unpaywallEmail);
    setPdfishEnabled(systemStatus.settings.pdfishEnabled ?? false);
    setPdfishBaseUrl(systemStatus.settings.pdfishBaseUrl ?? 'http://localhost:5000');
    setMaxPdfSizeMb(String(systemStatus.settings.maxPdfSizeMb ?? 50));
  }, [
    systemStatus.settings.unpaywallEnabled,
    systemStatus.settings.unpaywallEmail,
    systemStatus.settings.pdfishEnabled,
    systemStatus.settings.pdfishBaseUrl,
    systemStatus.settings.maxPdfSizeMb,
  ]);

  const handleSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setSavedNotice(null);
    const res = await fetch('/api/system/status', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        unpaywallEnabled,
        unpaywallEmail: unpaywallEmail.trim(),
        pdfishEnabled,
        pdfishBaseUrl: pdfishBaseUrl.trim() || 'http://localhost:5000',
        maxPdfSizeMb: Math.max(5, Math.min(500, Math.round(Number(maxPdfSizeMb) || 50))),
      }),
    });
    if (res.ok) {
      isDirtyRef.current = false;
      const unpaywallState = !unpaywallEnabled
        ? 'disabled'
        : unpaywallEmail.trim()
          ? 'enabled'
          : 'contact email required';
      const pdfishState = pdfishEnabled ? 'enabled' : 'disabled';
      setSavedNotice(`Saved · Unpaywall ${unpaywallState} · PDFish ${pdfishState}`);
      onSystemUpdated();
    } else {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      setSavedNotice(`Error saving: ${errData.error || 'Failed to update settings'}`);
    }
  };

  const handleTestConnection = async (): Promise<void> => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/system/status', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_pdfish',
          baseUrl: pdfishBaseUrl.trim(),
          async: true,
        }),
      });
      let data: { ok: boolean; message: string };
      if (res.status === 202) {
        const { pollGeminiRequest } = await import('@/ui/screens/screening/poll-request');
        const acc = (await res.json()) as { requestId: string };
        const poll = await pollGeminiRequest<{ ok: boolean; message: string }>(acc.requestId);
        data = poll.result ?? { ok: false, message: poll.error || 'Connection test failed' };
      } else {
        data = (await res.json()) as { ok: boolean; message: string };
      }
      setTestResult(data);
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to reach PDFish service',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-6" data-testid="retrieval-settings-form">
      {/* Unpaywall Section */}
      <div className="flex flex-col gap-3 border-b border-[var(--border-default)] pb-5">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">Unpaywall Retrieval</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Automated open-access PDF resolution for records with a DOI.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
          <input
            type="checkbox"
            data-testid="enable-unpaywall-toggle"
            checked={unpaywallEnabled}
            onChange={(e) => {
              isDirtyRef.current = true;
              setUnpaywallEnabled(e.target.checked);
            }}
          />
          <span>Enable Unpaywall</span>
        </label>
        <div>
          <label htmlFor="unpaywall-email-input" className={themeTokens.classes.label}>
            Researcher contact email (required by Unpaywall API)
          </label>
          <input
            id="unpaywall-email-input"
            data-testid="unpaywall-email-input"
            type="email"
            value={unpaywallEmail}
            onChange={(e) => {
              isDirtyRef.current = true;
              setUnpaywallEmail(e.target.value);
            }}
            className={themeTokens.classes.input}
            placeholder="researcher@institution.edu"
          />
        </div>
      </div>

      {/* PDFish External Service Section */}
      <div className="flex flex-col gap-3 border-b border-[var(--border-default)] pb-5">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">PDFish External PDF Service (LAN)</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Connect to a local or WLAN PDF service (e.g. running on another machine) to query and retrieve verified PDFs.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
          <input
            type="checkbox"
            data-testid="enable-pdfish-toggle"
            checked={pdfishEnabled}
            onChange={(e) => {
              isDirtyRef.current = true;
              setPdfishEnabled(e.target.checked);
            }}
          />
          <span>Enable PDFish service</span>
        </label>
        <div>
          <label htmlFor="pdfish-url-input" className={themeTokens.classes.label}>
            PDFish Base URL / LAN IP
          </label>
          <div className="flex gap-2">
            <input
              id="pdfish-url-input"
              data-testid="pdfish-url-input"
              type="text"
              value={pdfishBaseUrl}
              onChange={(e) => {
                isDirtyRef.current = true;
                setPdfishBaseUrl(e.target.value);
              }}
              className={themeTokens.classes.input}
              placeholder="http://192.168.1.100:5000"
            />
            <button
              type="button"
              data-testid="test-pdfish-btn"
              disabled={testing}
              onClick={() => void handleTestConnection()}
              className="px-3 py-1.5 text-xs font-medium rounded border border-[var(--border-default)] bg-[var(--surface-default)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap flex items-center gap-1.5"
            >
              {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Test Connection</span>
            </button>
          </div>
          <span className="text-xs text-[var(--text-secondary)] mt-1 block">
            Set host IP and port if PDFish is running on another computer in your local network.
          </span>
        </div>

        {testResult && (
          <div
            data-testid="pdfish-test-status"
            className={`p-2.5 rounded text-xs flex items-center gap-2 border ${
              testResult.ok
                ? 'bg-[var(--status-include-bg)] text-[var(--status-include-text)] border-[var(--status-include-border)]'
                : 'bg-[var(--status-exclude-bg)] text-[var(--status-exclude-text)] border-[var(--status-exclude-border)]'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{testResult.message}</span>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1 border-b border-[var(--border-default)] pb-4 text-xs text-[var(--text-secondary)]">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          Second-Source Citation Chasing APIs
        </h3>
        <p>
          OpenCitations Index v2 and Semantic Scholar Graph API run unauthenticated by default (optional tokens can be stored in the Vault tab). Crossref metadata fallback sends the researcher contact email above for polite identification.
        </p>
        <p>
          Vault keys:{' '}
          OpenCitations {systemStatus.vault.secrets.OPENCITATIONS_TOKEN?.configured ? 'configured' : 'unauthenticated'}
          {' · '}
          Semantic Scholar {systemStatus.vault.secrets.SEMANTIC_SCHOLAR_API_KEY?.configured ? 'configured' : 'unauthenticated'}
        </p>
      </div>

      <div className="flex flex-col gap-2 border-b border-[var(--border-default)] pb-4">
        <label htmlFor="max-pdf-size-mb-input" className={themeTokens.classes.label}>
          Oversized PDF threshold (MB, range 5–500)
        </label>
        <input
          id="max-pdf-size-mb-input"
          type="number"
          min={5}
          max={500}
          value={maxPdfSizeMb}
          onChange={(e) => {
            isDirtyRef.current = true;
            setMaxPdfSizeMb(e.target.value);
          }}
          className={`${themeTokens.classes.input} w-32 font-mono`}
        />
        <span className="text-xs text-[var(--text-secondary)]">
          PDFs exceeding this size are flagged for optional image downsampling / preparation before LLM upload.
        </span>
      </div>

      {savedNotice && (
        <p data-testid="unpaywall-saved-notice" className="text-xs font-medium text-[var(--status-include-text)]">
          {savedNotice}
        </p>
      )}

      <button
        type="submit"
        data-testid="save-retrieval-settings-btn"
        className={themeTokens.classes.buttonPrimary}
      >
        Save
      </button>
    </form>
  );
}
