'use client';

import React, { useEffect, useState } from 'react';
import type { ModelProfile } from '@slr-magic/contracts';
import type { ModelProfileTestResult } from '@/domain/llm/model-hub-types';
import { formatProviderDisplayLabel } from '@/domain/llm/model-profile-policy';
import { themeTokens } from '@/ui/theme/tokens';

export interface ModelProfileTestCardProps {
  readonly profiles: ReadonlyArray<ModelProfile>;
  readonly selectedProfileId: string;
  readonly onSelectProfileId: (id: string) => void;
  readonly externalResult?: ModelProfileTestResult | null;
}

const JSON_SMOKE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['INCLUDE', 'EXCLUDE'] },
    confidence: { type: 'number' },
    rationale: { type: 'string' },
  },
  required: ['decision', 'confidence', 'rationale'],
  additionalProperties: false,
};

function checkJsonSmokeOutput(text: string | undefined): { valid: boolean; note: string } | null {
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const okDecision = parsed.decision === 'INCLUDE' || parsed.decision === 'EXCLUDE';
    const okConf = typeof parsed.confidence === 'number';
    const okRat = typeof parsed.rationale === 'string' && parsed.rationale.length > 0;
    return okDecision && okConf && okRat
      ? { valid: true, note: 'Valid structured JSON schema output' }
      : { valid: false, note: 'JSON parsed, but missing decision/confidence/rationale' };
  } catch {
    return { valid: false, note: 'Response is not valid JSON' };
  }
}

export function ModelProfileTestCard({
  profiles,
  selectedProfileId,
  onSelectProfileId,
  externalResult,
}: ModelProfileTestCardProps): React.ReactElement {
  const [samplePrompt, setSamplePrompt] = useState(
    'Reply with one short sentence confirming you are ready for systematic literature review screening.'
  );
  const [jsonSmokeTest, setJsonSmokeTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localResult, setLocalResult] = useState<ModelProfileTestResult | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);

  useEffect(() => {
    if (externalResult !== undefined) {
      setLocalResult(null);
      setRequestError(null);
    }
  }, [externalResult]);

  const activeResult = localResult ?? externalResult ?? null;
  const jsonSmokeStatus = jsonSmokeTest && activeResult?.ok ? checkJsonSmokeOutput(activeResult.responseText) : null;

  const handleRunPing = async (): Promise<void> => {
    if (!selectedProfileId) return;
    setBusy(true);
    setRequestError(null);
    setLocalResult(null);
    try {
      const effectivePrompt = jsonSmokeTest
        ? 'Screen this dummy abstract: "A randomized trial of AI triage in radiology." Return JSON with decision INCLUDE, confidence 0.9, rationale "Matches clinical AI trial criteria."'
        : samplePrompt;
      const res = await fetch('/api/system/models/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: selectedProfileId,
          samplePrompt: effectivePrompt,
          ...(jsonSmokeTest ? { responseSchema: JSON_SMOKE_SCHEMA } : {}),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        result?: ModelProfileTestResult;
        error?: string;
      };
      if (data.result) {
        setLocalResult(data.result);
      } else {
        setRequestError(data.error ?? 'Failed to execute sample prompt test.');
      }
    } catch (err: unknown) {
      setRequestError(err instanceof Error ? err.message : 'Network error running test.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 space-y-3 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="font-semibold text-[var(--text-primary)]">
            Direct Connection &amp; Sample Prompt Test
          </h4>
          <p className="text-[var(--text-secondary)]">
            Runs immediately in-request without needing a screening run or Gemini key.
          </p>
        </div>
        <button
          type="button"
          disabled={busy || !selectedProfileId}
          onClick={() => void handleRunPing()}
          className={themeTokens.classes.buttonPrimary}
        >
          {busy ? 'Testing...' : 'Test Connection & Sample Prompt'}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label htmlFor="mp-test-select" className="block font-medium mb-1">
            Target Profile
          </label>
          <select
            id="mp-test-select"
            value={selectedProfileId}
            onChange={(e) => onSelectProfileId(e.target.value)}
            className={themeTokens.classes.input}
          >
            {profiles.length === 0 ? (
              <option value="">No saved profiles yet</option>
            ) : (
              profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} — {formatProviderDisplayLabel(p.provider, p.localFlavor)} ({p.modelId})
                </option>
              ))
            )}
          </select>
        </div>
        <div>
          <label htmlFor="mp-test-prompt" className="block font-medium mb-1">
            Sample Prompt
          </label>
          <input
            id="mp-test-prompt"
            type="text"
            value={samplePrompt}
            onChange={(e) => setSamplePrompt(e.target.value)}
            disabled={jsonSmokeTest}
            className={themeTokens.classes.input}
          />
          <label className="mt-1.5 flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={jsonSmokeTest}
              onChange={(e) => setJsonSmokeTest(e.target.checked)}
            />
            <span>Run Structured-Output JSON Schema Smoke Test</span>
          </label>
        </div>
      </div>

      {requestError && (
        <div
          role="alert"
          className="rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-2.5 text-[var(--status-error-text)]"
        >
          {requestError}
        </div>
      )}

      {activeResult && (
        <div
          className={`rounded border p-3 space-y-2 ${
            activeResult.ok
              ? 'border-[var(--status-include-border)] bg-[var(--status-include-bg)]/15'
              : 'border-[var(--status-error-border)] bg-[var(--status-error-bg)]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              {activeResult.ok ? 'Connected' : 'Connection Failed'} — {activeResult.modelId}
            </span>
            <div className="flex flex-wrap gap-2 text-xs font-mono">
              <span>{activeResult.durationMs} ms</span>
              <span>{activeResult.tokensPerSecond} tok/s</span>
              <span>
                {activeResult.inputTokens ?? '—'} in / {activeResult.outputTokens ?? '—'} out
              </span>
              <span>
                {activeResult.isLocal
                  ? '$0.0000 (Local)'
                  : `$${activeResult.costUsd.toFixed(6)} USD`}
              </span>
            </div>
          </div>

          {activeResult.ok ? (
            <div className="space-y-1.5">
              {jsonSmokeStatus && (
                <div
                  className={`inline-block rounded px-2 py-0.5 text-xs font-medium border ${
                    jsonSmokeStatus.valid
                      ? 'border-[var(--status-include-border)] bg-[var(--status-include-bg)]/20 text-[var(--status-include-fg)]'
                      : 'border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)]'
                  }`}
                >
                  JSON Smoke Test: {jsonSmokeStatus.note}
                </div>
              )}
              <div className="rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-2.5 text-[var(--text-primary)] whitespace-pre-wrap">
                {activeResult.responseText || '(Empty response)'}
              </div>
            </div>
          ) : (
            <div className="text-[var(--status-error-text)]">
              {activeResult.errorMessage ?? 'Model call failed.'}
            </div>
          )}

          {activeResult.reasoningTrace && (
            <details className="text-xs text-[var(--text-secondary)]">
              <summary className="cursor-pointer font-medium">
                Stripped reasoning trace ({activeResult.strippedReasoningChars} chars)
              </summary>
              <pre className="mt-1 p-2 rounded bg-[var(--bg-base)] border border-[var(--border-default)] whitespace-pre-wrap">
                {activeResult.reasoningTrace}
              </pre>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
