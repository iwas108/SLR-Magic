import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, XCircle } from 'lucide-react';

interface ScraperSettingsTabProps {
  configs: Record<string, string>;
  handleChange: (key: string, value: string) => void;
}

export default function ScraperSettingsTab({
  configs,
  handleChange
}: ScraperSettingsTabProps) {
  const [testingPdfish, setTestingPdfish] = useState(false);
  const [pdfishTestStatus, setPdfishTestStatus] = useState<{ ok: boolean; message: string } | null>(null);

  const handleTestPdfishConnection = async () => {
    setTestingPdfish(true);
    setPdfishTestStatus(null);
    try {
      const res = await fetch('/api/pdfish/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: configs.PDFISH_BASE_URL || 'http://localhost:5000' }),
      });
      const data = await res.json();
      setPdfishTestStatus({ ok: Boolean(data.ok), message: data.message || 'Connection test finished.' });
    } catch (err) {
      setPdfishTestStatus({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingPdfish(false);
    }
  };

  return (
    <div className="space-y-4 text-xs animate-in fade-in duration-200">
      <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <div className="space-y-1 text-[11px] leading-relaxed">
          <p className="font-bold">Responsible &amp; Authorized Use</p>
          <p>
            Use the standalone <strong>PDFish</strong> retrieval server only for open-access articles or publications covered by your authorized institutional access. Prefer local cache matching, manual downloads, or publisher-approved TDM APIs first. Verify institutional license agreements, publisher Terms of Service, and <code className="font-mono">robots.txt</code> before running automated sessions, keep delays conservative, stop immediately if rate-limited or challenged, and review <code className="font-mono">RESPONSIBLE_USE.md</code>.
          </p>
        </div>
      </div>

      <div className="p-3.5 rounded-xl bg-secondary/20 border border-border/70 space-y-3">
        <h4 className="text-xs font-bold text-foreground">Standalone PDFish Server</h4>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-muted-foreground">Enable PDFish Integration</label>
            <div className="flex items-center h-10">
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={configs.PDFISH_ENABLED !== 'false'}
                  onChange={(e) => handleChange('PDFISH_ENABLED', String(e.target.checked))}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-muted peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary"></div>
                <span className="ml-3 text-xs font-semibold text-foreground">
                  {configs.PDFISH_ENABLED !== 'false' ? 'Enabled' : 'Disabled'}
                </span>
              </label>
            </div>
            <p className="text-[10px] text-muted-foreground">Connects SLR-IDE to your local or LAN PDFish server for queue push and verified PDF import.</p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-muted-foreground">PDFish Server Base URL</label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                className="flex-1 bg-secondary border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary font-mono text-[11px]"
                value={configs.PDFISH_BASE_URL ?? 'http://localhost:5000'}
                onChange={(e) => handleChange('PDFISH_BASE_URL', e.target.value)}
                placeholder="http://localhost:5000"
              />
              <button
                type="button"
                onClick={handleTestPdfishConnection}
                disabled={testingPdfish}
                className="px-3 py-2 rounded-lg border border-border bg-background hover:bg-secondary text-[11px] font-semibold text-foreground inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testingPdfish ? 'animate-spin' : ''}`} />
                Test Connection
              </button>
            </div>
            {pdfishTestStatus && (
              <p className={`text-[10px] inline-flex items-center gap-1 font-medium ${pdfishTestStatus.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'}`}>
                {pdfishTestStatus.ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                {pdfishTestStatus.message}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="block text-xs font-semibold text-muted-foreground">Institutional Library Proxy Prefix (Manual DOI Links)</label>
        <input
          type="text"
          className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary font-mono text-[11px]"
          value={configs.SCRAPER_PROXY_BASE_URL || ''}
          onChange={(e) => handleChange('SCRAPER_PROXY_BASE_URL', e.target.value)}
          placeholder="https://ezproxy.library.domain.com/login?url=https://doi.org/"
        />
        <p className="text-[10px] text-muted-foreground">Optional authenticated institutional proxy URL prefix used solely to format clickable manual DOI links in paper detail views for authorized library access.</p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-muted-foreground">Fuzzy Title Match Threshold (%)</label>
          <input
            type="number"
            className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary font-mono text-[11px]"
            value={configs.FUZZY_MATCH_THRESHOLD || '90'}
            onChange={(e) => handleChange('FUZZY_MATCH_THRESHOLD', e.target.value)}
            min="1"
            max="100"
          />
          <p className="text-[10px] text-muted-foreground">Required percentage similarity for fuzzy matching cached file names to paper titles.</p>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-muted-foreground">Minimum PDF File Size (KB)</label>
          <input
            type="number"
            className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary font-mono text-[11px]"
            value={configs.PDF_VERIFY_MIN_SIZE_KB || '55'}
            onChange={(e) => handleChange('PDF_VERIFY_MIN_SIZE_KB', e.target.value)}
            min="1"
          />
          <p className="text-[10px] text-muted-foreground">Files below this size are flagged as NEEDS_REVIEW during verification. Default: 55 KB.</p>
        </div>
      </div>

      <div className="border-t border-border my-2 pt-2">
        <h4 className="text-xs font-bold text-foreground mb-3">Tesseract OCR (Scanned PDFs fallback)</h4>
        
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-muted-foreground">Enable Tesseract OCR</label>
            <div className="flex items-center h-10">
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={configs.OCR_ENABLED === 'true'}
                  onChange={(e) => handleChange('OCR_ENABLED', String(e.target.checked))}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-muted peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary"></div>
                <span className="ml-3 text-xs font-semibold text-foreground">
                  {configs.OCR_ENABLED === 'true' ? 'Enabled' : 'Disabled'}
                </span>
              </label>
            </div>
            <p className="text-[10px] text-muted-foreground">Perform OCR scan on first page if standard PDF text extraction returns empty.</p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-muted-foreground">Tesseract Executable Path</label>
            <input
              type="text"
              className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary font-mono text-[11px]"
              value={configs.TESSERACT_PATH || 'tesseract'}
              onChange={(e) => handleChange('TESSERACT_PATH', e.target.value)}
              placeholder="e.g., C:\Program Files\Tesseract-OCR\tesseract.exe"
            />
            <p className="text-[10px] text-muted-foreground">Specify path if tesseract is not on system path. Default is &apos;tesseract&apos;.</p>
          </div>
        </div>
      </div>

      <div className="border-t border-border my-2 pt-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-foreground">LLM PDF Size &amp; Page Limits (Global Defaults)</h4>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                handleChange('PDF_MAX_SIZE_MB', '50');
                handleChange('PDF_MAX_PAGES', '1000');
              }}
              className="px-2.5 py-1 rounded-md border border-border bg-secondary hover:bg-secondary/80 text-[10px] font-semibold text-foreground"
            >
              Gemini Files API (50 MB / 1000 pp)
            </button>
            <button
              type="button"
              onClick={() => {
                handleChange('PDF_MAX_SIZE_MB', '20');
                handleChange('PDF_MAX_PAGES', '1000');
              }}
              className="px-2.5 py-1 rounded-md border border-border bg-secondary hover:bg-secondary/80 text-[10px] font-semibold text-foreground"
            >
              Gemini Inline / Compact (20 MB / 1000 pp)
            </button>
          </div>
        </div>

        <p className="text-[10px] text-muted-foreground leading-relaxed">
          Blanket Ghostscript compression has been removed to protect PDF integrity. Original PDFs are preserved verbatim and synced untouched. Files exceeding these limits require a non-destructive, side-by-side approved derivative in Oversized PDF Prep before LLM upload. Per-project overrides can be set in <strong>Project Settings → Budget &amp; Safety</strong>.
        </p>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-muted-foreground">Default Max PDF Size (MB)</label>
            <input
              type="number"
              className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary font-mono text-[11px]"
              value={configs.PDF_MAX_SIZE_MB || '50'}
              onChange={(e) => handleChange('PDF_MAX_SIZE_MB', e.target.value)}
              min="1"
              max="500"
              step="any"
            />
            <p className="text-[10px] text-muted-foreground">Range: 1–500 MB. Default: 50 MB.</p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-muted-foreground">Default Max Page Count</label>
            <input
              type="number"
              className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-foreground focus:outline-none focus:border-primary font-mono text-[11px]"
              value={configs.PDF_MAX_PAGES || '1000'}
              onChange={(e) => handleChange('PDF_MAX_PAGES', e.target.value)}
              min="1"
              max="5000"
              step="1"
            />
            <p className="text-[10px] text-muted-foreground">Range: 1–5000 pages. Default: 1000 pages.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
