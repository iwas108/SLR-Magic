'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, FileJson, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { ConsistencyRule } from '@slr-magic/contracts';
import { evaluateCodingPayload } from '@/domain/coding/evaluate';
import {
  checkStage4PayloadStructure,
  parseStage4PayloadText,
  summarizeStage4Import,
  type Stage4ImportSummary,
} from '@/domain/coding/parse-stage4-text';
import type { Stage4FieldEntry, Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { sha256Hex } from '@/domain/shared/sha256';
import { Button } from '@/ui/components/Button';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { ENUM_DISPLAY_LABELS, formatEnumLabel } from '@/ui/lib/enum-labels';

export interface CodingJsonImportDrawerProps {
  readonly open: boolean;
  readonly codebook: CodebookDef;
  readonly consistencyRules?: readonly ConsistencyRule[];
  readonly fullText: string;
  readonly existingDraftCounts: { readonly codedFieldCount: number; readonly evidenceCount: number };
  readonly onClose: () => void;
  readonly onImport: (payload: Stage4Payload, rawTextSha256: string, summary: Stage4ImportSummary) => void;
}

export function CodingJsonImportDrawer({
  open, codebook, consistencyRules, fullText, existingDraftCounts, onClose, onImport,
}: CodingJsonImportDrawerProps): React.ReactElement | null {
  const [rawText, setRawText] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (open) {
      setRawText('');
      setTimeout(() => textareaRef.current?.focus(), 0);
    }
  }, [open]);

  const hasFullText = fullText.trim().length > 0;

  const analysis = useMemo(() => {
    const trimmed = rawText.trim();
    if (!trimmed) return null;

    const parsed = parseStage4PayloadText(trimmed);
    if (!parsed.ok) return { kind: 'ERROR' as const, errors: [parsed.error] };

    const structErrors = checkStage4PayloadStructure(parsed.value);
    if (structErrors.length > 0) return { kind: 'ERROR' as const, errors: structErrors };

    const summary = summarizeStage4Import(parsed.value, codebook);
    const codebookIds = new Set((codebook.fields ?? []).map((f) => f.id));
    const filteredFields: Record<string, Stage4FieldEntry> = {};
    for (const [k, v] of Object.entries(parsed.value.fields)) {
      if (codebookIds.has(k)) filteredFields[k] = v;
    }
    const cleanPayload: Stage4Payload = { evidence: parsed.value.evidence, fields: filteredFields };

    const evaluated = evaluateCodingPayload({
      payload: cleanPayload, codebook, fullText, verifyQuotes: hasFullText, allowIncomplete: true, consistencyRules,
    });
    const verifiedQuoteCount = evaluated.verifiedPayload.evidence.filter(
      (e) => e.quote_verified && e.quote_verified !== 'UNVERIFIED'
    ).length;

    return { kind: 'EVALUATED' as const, payload: evaluated.verifiedPayload, summary, evaluated, verifiedQuoteCount };
  }, [rawText, codebook, consistencyRules, fullText, hasFullText]);

  if (!open) return null;

  const canImport = analysis !== null && analysis.kind === 'EVALUATED' && analysis.evaluated.validation.status !== 'INVALID';

  const handleConfirmImport = () => {
    if (!canImport || analysis.kind !== 'EVALUATED') return;
    onImport(analysis.payload, sha256Hex(rawText.trim()), analysis.summary);
  };

  const hasExistingDraft = existingDraftCounts.codedFieldCount > 0 || existingDraftCounts.evidenceCount > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import coding from JSON"
      className="fixed top-12 bottom-0 right-0 z-40 w-full max-w-xl bg-surface border-l border-t border-default shadow-xl flex flex-col"
    >
      <div className="p-4 border-b border-default bg-subtle flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileJson className="h-4 w-4 text-accent shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-primary">Import coding from JSON</h2>
            <p className="text-xs text-muted">
              Paste a Stage 4 JSON payload to validate against codebook {codebook.version ?? ''} and autofill the form.
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close JSON import drawer"
          onClick={onClose}
          className="p-1 rounded text-muted hover:text-primary cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
        <div>
          <label
            htmlFor="stage4-json-import-textarea"
            className="text-xs font-semibold text-primary block mb-1"
          >
            Stage 4 JSON Payload
          </label>
          <textarea
            id="stage4-json-import-textarea"
            ref={textareaRef}
            aria-label="Stage 4 JSON payload"
            data-identifier="true"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && canImport) {
                e.preventDefault();
                handleConfirmImport();
              }
            }}
            placeholder='{"evidence": [...], "fields": {...}}'
            rows={12}
            className="w-full p-2.5 rounded border border-default bg-surface text-xs font-mono text-primary focus:outline-none focus:ring-2 focus:ring-accent resize-y"
          />
        </div>

        {hasExistingDraft && (
          <div className="p-2.5 rounded border border-status-review-border bg-status-review-bg/20 text-xs text-status-review-fg flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              This replaces {existingDraftCounts.codedFieldCount} coded fields and{' '}
              {existingDraftCounts.evidenceCount} quotes in the current draft.
            </span>
          </div>
        )}

        {analysis?.kind === 'ERROR' && (
          <div
            role="alert"
            className="p-3 rounded border border-status-exclude-border bg-status-exclude-bg/20 text-xs text-status-exclude-fg space-y-1"
          >
            <div className="font-semibold">Invalid Stage 4 JSON</div>
            <ul className="list-disc pl-4 space-y-0.5">
              {analysis.errors.map((errMsg, idx) => (
                <li key={idx} data-identifier="true">
                  {errMsg}
                </li>
              ))}
            </ul>
          </div>
        )}

        {analysis?.kind === 'EVALUATED' && (
          <div className="p-3 rounded border border-default bg-subtle space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-primary">
                <CheckCircle2 className="h-4 w-4 text-accent shrink-0" />
                <span>Validation summary</span>
              </div>
              <StatusBadge
                status={
                  analysis.evaluated.validation.status === 'VALID'
                    ? 'include'
                    : analysis.evaluated.validation.status === 'VALID_WITH_FLAGS' ||
                        analysis.evaluated.validation.status === 'INCOMPLETE'
                      ? 'needs_review'
                      : 'exclude'
                }
                label={formatEnumLabel(analysis.evaluated.validation.status)}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2 rounded bg-surface border border-default">
                <span className="text-muted block">Recognized fields</span>
                <span className="font-semibold text-primary font-mono">
                  {analysis.summary.recognizedFieldCount} / {analysis.summary.totalCodebookFields}
                </span>
              </div>
              <div className="p-2 rounded bg-surface border border-default">
                <span className="text-muted block">Evidence quotes</span>
                <span className="font-semibold text-primary font-mono">
                  {analysis.summary.evidenceCount}
                </span>
              </div>
            </div>

            <div className="text-xs text-secondary">
              {hasFullText
                ? `${analysis.verifiedQuoteCount} of ${analysis.summary.evidenceCount} quotes found in the full text`
                : 'Quotes not checked: no full text extracted'}
            </div>

            {Object.keys(analysis.summary.itemCountsByField).length > 0 && (
              <div className="flex flex-wrap gap-1.5 text-xs text-secondary">
                {Object.entries(analysis.summary.itemCountsByField).map(([fid, cnt]) => (
                  <span
                    key={fid}
                    className="px-2 py-0.5 rounded bg-surface border border-default"
                  >
                    <code data-identifier="true" className="font-mono text-primary">
                      {fid}
                    </code>
                    : {cnt}
                  </span>
                ))}
              </div>
            )}

            {analysis.summary.unknownFieldIds.length > 0 && (
              <div className="text-xs text-status-review-fg">
                Ignored unknown field IDs:{' '}
                {analysis.summary.unknownFieldIds.map((id, i) => (
                  <React.Fragment key={id}>
                    {i > 0 && ', '}
                    <code data-identifier="true" className="font-mono">
                      {id}
                    </code>
                  </React.Fragment>
                ))}
              </div>
            )}

            {analysis.evaluated.validation.flags.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-default">
                <div className="font-semibold text-primary">
                  Validation flags ({analysis.evaluated.validation.flags.length})
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-secondary">
                  {analysis.evaluated.validation.flags.slice(0, 8).map((f, i) => (
                    <li key={i} title={f.message}>
                      <code data-identifier="true" className="font-medium text-primary">
                        {f.fieldId ?? 'study'}
                      </code>
                      : {ENUM_DISPLAY_LABELS[f.rule] ?? f.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="p-3 border-t border-default bg-subtle flex items-center justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!canImport}
          onClick={handleConfirmImport}
        >
          Import
        </Button>
      </div>
    </div>
  );
}
