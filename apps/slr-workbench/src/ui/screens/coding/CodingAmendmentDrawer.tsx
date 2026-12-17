'use client';

import React, { useState, useEffect, useMemo } from 'react';
import type { ProtocolAmendmentEntity } from '@/domain/coding/types';
import type { CodebookFieldDef } from '@/domain/coding/validate';

export function CodingAmendmentDrawer(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly currentProtocolSemver: string;
  readonly codebookFields?: readonly CodebookFieldDef[];
  readonly initialFieldId?: string;
  readonly initialOtherText?: string;
  readonly amendments: readonly ProtocolAmendmentEntity[];
  readonly onPropose: (params: {
    fromProtocolVersion: string;
    toProtocolVersion: string;
    fieldId: string;
    fromCode: string;
    newCode: string;
    newLabel: string;
    rationale: string;
    matchOtherTexts?: readonly string[];
  }) => void;
  readonly isSubmitting?: boolean;
}): React.ReactElement | null {
  const {
    open,
    onClose,
    currentProtocolSemver,
    codebookFields = [],
    initialFieldId,
    initialOtherText = '',
    amendments,
    onPropose,
    isSubmitting,
  } = props;

  const choiceFields = useMemo(
    () => codebookFields.filter((f) => f.type === 'single_choice' || f.type === 'multi_choice'),
    [codebookFields]
  );
  const defaultFieldId = initialFieldId || choiceFields[0]?.id || 'domain';
  const [fieldId, setFieldId] = useState(defaultFieldId);
  const [fromCode] = useState('OTHER');
  const [matchOtherText, setMatchOtherText] = useState(initialOtherText);
  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState(initialOtherText);
  const [rationale, setRationale] = useState('');

  useEffect(() => {
    setFieldId(initialFieldId || choiceFields[0]?.id || 'domain');
    setMatchOtherText(initialOtherText);
    setNewLabel(initialOtherText);
    setNewCode(
      initialOtherText
        ? initialOtherText
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
        : ''
    );
  }, [initialFieldId, initialOtherText, choiceFields, open]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim() || !newLabel.trim() || !rationale.trim()) return;
    onPropose({
      fromProtocolVersion: currentProtocolSemver,
      toProtocolVersion: `${currentProtocolSemver}-amended`,
      fieldId,
      fromCode,
      newCode: newCode.trim(),
      newLabel: newLabel.trim(),
      rationale: rationale.trim(),
      matchOtherTexts: matchOtherText.trim() ? [matchOtherText.trim()] : undefined,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Codebook Amendment Drawer"
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex justify-end"
    >
      <div className="w-full max-w-lg bg-[var(--bg-surface)] h-full shadow-2xl border-l border-[var(--border-default)] flex flex-col">
        {/* Header */}
        <div className="p-4 border-b border-[var(--border-default)] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Propose Codebook Amendment
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Remap recurring OTHER tokens into a standard code for amended protocol.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs p-1.5 rounded hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
          >
            &times; Close
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 p-4 overflow-y-auto space-y-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="amend-field" className="text-xs font-medium text-[var(--text-primary)] block mb-1">
                Field ID
              </label>
              {choiceFields.length > 0 ? (
                <select
                  id="amend-field"
                  value={fieldId}
                  onChange={(e) => setFieldId(e.target.value)}
                  className="w-full text-xs p-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] font-mono"
                >
                  {choiceFields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.id} ({f.section ?? f.type})
                    </option>
                  ))}
                  {!choiceFields.some((f) => f.id === fieldId) && (
                    <option value={fieldId}>{fieldId}</option>
                  )}
                </select>
              ) : (
                <input
                  id="amend-field"
                  type="text"
                  value={fieldId}
                  onChange={(e) => setFieldId(e.target.value)}
                  className="w-full text-xs p-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] font-mono"
                  required
                />
              )}
            </div>

            <div>
              <label htmlFor="amend-from" className="text-xs font-medium text-[var(--text-primary)] block mb-1">
                Remap From Code
              </label>
              <input
                id="amend-from"
                type="text"
                value={fromCode}
                disabled
                className="w-full text-xs p-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-mono opacity-70"
              />
            </div>

            <div>
              <label htmlFor="amend-match-other" className="text-xs font-medium text-[var(--text-primary)] block mb-1">
                Match OTHER text (optional, leave blank to remap all OTHER)
              </label>
              <input
                id="amend-match-other"
                type="text"
                value={matchOtherText}
                onChange={(e) => setMatchOtherText(e.target.value)}
                placeholder="Exact OTHER text to remap..."
                className="w-full text-xs p-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label htmlFor="amend-new-code" className="text-xs font-medium text-[var(--text-primary)] block mb-1">
                New Standard Code (UPPER_SNAKE_CASE)
              </label>
              <input
                id="amend-new-code"
                type="text"
                value={newCode}
                placeholder="e.g. PRECISION_AQUACULTURE"
                onChange={(e) => setNewCode(e.target.value)}
                className="w-full text-xs p-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] font-mono"
                required
              />
            </div>

            <div>
              <label htmlFor="amend-new-label" className="text-xs font-medium text-[var(--text-primary)] block mb-1">
                Human-Readable Label
              </label>
              <input
                id="amend-new-label"
                type="text"
                value={newLabel}
                placeholder="e.g. Precision Aquaculture"
                onChange={(e) => setNewLabel(e.target.value)}
                className="w-full text-xs p-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                required
              />
            </div>

            <div>
              <label htmlFor="amend-rationale" className="text-xs font-medium text-[var(--text-primary)] block mb-1">
                Methodological Rationale
              </label>
              <textarea
                id="amend-rationale"
                rows={3}
                value={rationale}
                placeholder="Explain why this domain/code appeared with sufficient empirical frequency..."
                onChange={(e) => setRationale(e.target.value)}
                className="w-full text-xs p-2 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                required
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 rounded text-xs border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="h-8 px-4 rounded text-xs font-medium bg-[var(--accent-primary)] text-[var(--accent-contrast)] hover:opacity-90 disabled:opacity-50"
              >
                {isSubmitting ? 'Proposing...' : 'Propose Amendment'}
              </button>
            </div>
          </form>

          {/* Past amendments */}
          <div className="pt-4 border-t border-[var(--border-default)] space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Proposed Amendments ({amendments.length})
            </h3>
            {amendments.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] italic">
                No amendments proposed yet for this project.
              </p>
            ) : (
              <div className="space-y-2">
                {amendments.map((am) => (
                  <div
                    key={am.id}
                    className="p-3 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold text-[var(--text-primary)]">
                      <span data-identifier="true">{am.fieldId}: {am.fromCode} &rarr; {am.newCode}</span>
                      <span className="text-xs font-normal text-[var(--text-secondary)]">
                        {am.affectedRecordsCount} papers affected
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      Label: {am.newLabel}
                    </div>
                    <p className="text-xs text-[var(--text-primary)] italic">
                      &ldquo;{am.rationale}&rdquo;
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
