'use client';

import React, { useState } from 'react';
import { Button } from '@/ui/components/Button';
import { themeTokens } from '@/ui/theme/tokens';

interface ValidationReport {
  readonly ok: boolean;
  readonly templateId?: string;
  readonly templateVersion?: string;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly usedFields: readonly string[];
  readonly indirectlyUsedFields: readonly string[];
  readonly unusedFields: readonly string[];
}

export function AnatomyTemplateValidatorDrawer({
  projectId,
  onClose,
}: {
  readonly projectId: string;
  readonly onClose: () => void;
}): React.ReactElement {
  const [yaml, setYaml] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ValidationReport | null>(null);

  const handleValidate = async () => {
    if (!yaml.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/visual/templates/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ yaml }),
      });
      const json = (await res.json()) as ValidationReport & { error?: string };
      if (!res.ok) {
        setError(json.error ?? `HTTP ${res.status}`);
        setReport(null);
      } else {
        setReport(json);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Validation request failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-4 mt-3 p-4 rounded border border-default bg-surface shadow-sm space-y-3 text-xs" data-testid="template-validator-drawer">
      <div className="flex items-center justify-between gap-2 border-b border-default pb-2">
        <div>
          <h3 className="text-sm font-semibold text-primary">Anatomy Template YAML Validator</h3>
          <p className="text-secondary">Validate a custom 3D anatomy YAML template against this project&apos;s active codebook.</p>
        </div>
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onClose}>
          Close
        </Button>
      </div>
      <textarea
        value={yaml}
        onChange={(e) => setYaml(e.target.value)}
        rows={6}
        placeholder="Paste anatomy template YAML here..."
        className="w-full p-2 rounded border border-default bg-canvas font-mono text-xs text-primary"
      />
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" disabled={busy || !yaml.trim()} onClick={() => void handleValidate()} className={themeTokens.classes.buttonPrimary}>
          {busy ? 'Validating...' : 'Validate YAML'}
        </Button>
        {error && <span className="text-[var(--status-error-text)]">{error}</span>}
      </div>
      {report && (
        <div className="space-y-1.5 pt-2 border-t border-default">
          <div className="font-semibold text-primary">
            Status: {report.ok ? 'VALID' : 'INVALID'}
            {report.templateId ? ` · ${report.templateId}@${report.templateVersion ?? '1.0'}` : ''}
          </div>
          {report.errors.length > 0 && (
            <ul className="list-disc pl-4 text-[var(--status-error-text)]">
              {report.errors.map((err, i) => <li key={i}>{err}</li>)}
            </ul>
          )}
          {report.warnings.length > 0 && (
            <ul className="list-disc pl-4 text-[var(--status-review-text)]">
              {report.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          )}
          <p className="text-secondary">
            Used fields ({report.usedFields.length}): <span className="font-mono">{report.usedFields.join(', ') || 'none'}</span>
          </p>
          <p className="text-secondary">
            Unused fields ({report.unusedFields.length}): <span className="font-mono">{report.unusedFields.join(', ') || 'none'}</span>
          </p>
        </div>
      )}
    </div>
  );
}
