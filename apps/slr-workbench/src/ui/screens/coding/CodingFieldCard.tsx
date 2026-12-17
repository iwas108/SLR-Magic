'use client';

import React, { useState } from 'react';
import { EyeOff } from 'lucide-react';
import type { Stage4EvidenceItem, Stage4FieldEntry } from '@/domain/coding/types';
import type { CodebookFieldDef } from '@/domain/coding/validate';
import { Badge } from '@/ui/components/Badge';
import { Input } from '@/ui/components/Input';
import { ENUM_DISPLAY_LABELS, formatEnumLabel, formatSectionLabel } from '@/ui/lib/enum-labels';
import { CodingEvidenceEditor } from './CodingEvidenceEditor';

export interface CodingFieldCardProps {
  readonly fieldDef: CodebookFieldDef;
  readonly fieldEntry?: Stage4FieldEntry;
  readonly aiFieldEntry?: Stage4FieldEntry;
  readonly allEvidence: readonly Stage4EvidenceItem[];
  readonly referenceCounts?: Readonly<Record<string, number>>;
  readonly hideAiForBlindMode?: boolean;
  readonly readOnly?: boolean;
  readonly onCodeChange: (fieldDef: CodebookFieldDef, code: string) => void;
  readonly onOtherTextChange: (fieldId: string, val: string) => void;
  readonly onScalarChange?: (next: Stage4FieldEntry) => void;
  readonly onOpenAmend?: (fieldId: string, fromCode: string, otherText?: string) => void;
  readonly onAddNewQuote: () => void;
  readonly onLinkExistingQuote: (evidenceId: string) => void;
  readonly onUnlinkQuote: (evidenceId: string) => void;
  readonly onUpdateQuote: (
    evidenceId: string,
    patch: { readonly quote?: string; readonly location?: string }
  ) => void;
  readonly onJumpToPage?: (pageNum: number) => void;
  readonly onShowInPdf?: (ev: Stage4EvidenceItem) => void;
}

export function CodingFieldCard(props: CodingFieldCardProps): React.ReactElement {
  const {
    fieldDef,
    fieldEntry,
    aiFieldEntry,
    allEvidence,
    referenceCounts = {},
    hideAiForBlindMode,
    readOnly = false,
    onCodeChange,
    onOtherTextChange,
    onScalarChange,
    onOpenAmend,
    onAddNewQuote,
    onLinkExistingQuote,
    onUnlinkQuote,
    onUpdateQuote,
    onJumpToPage,
    onShowInPdf,
  } = props;

  const selectedCodes =
    fieldEntry && 'codes' in fieldEntry ? (fieldEntry.codes ?? []) : [];
  const otherText =
    fieldEntry && 'other_text' in fieldEntry ? fieldEntry.other_text : '';
  const linkedEvidenceIds =
    fieldEntry && 'evidence_ids' in fieldEntry ? (fieldEntry.evidence_ids ?? []) : [];
  const aiCodes =
    aiFieldEntry && 'codes' in aiFieldEntry ? (aiFieldEntry.codes ?? []) : [];
  const aiScalarLabel = (() => {
    if (!aiFieldEntry || !['boolean', 'numeric', 'free_text'].includes(fieldDef.type)) return null;
    const r = aiFieldEntry as unknown as Record<string, unknown>;
    if (r.status === 'NR') return 'NR';
    if (fieldDef.type === 'boolean' && typeof r.value === 'boolean') return r.value ? 'Yes (true)' : 'No (false)';
    if (fieldDef.type === 'numeric' && (typeof r.value === 'number' || typeof r.value === 'string') && String(r.value) !== '') {
      return r.unit ? `${r.value} ${r.unit}` : String(r.value);
    }
    if (fieldDef.type === 'free_text' && typeof r.value === 'string' && r.value.trim()) {
      return r.value.length > 48 ? `${r.value.slice(0, 48)}…` : r.value;
    }
    return null;
  })();
  const currentNote = String((fieldEntry as Record<string, unknown> | undefined)?.notes ?? (fieldEntry as Record<string, unknown> | undefined)?.note ?? '');
  const [showNote, setShowNote] = useState(Boolean(currentNote));

  const definedCodeSet = new Set((fieldDef.codes ?? []).map((c) => c.code));
  const unknownSavedCodes = selectedCodes.filter((c) => !definedCodeSet.has(c));

  return (
    <div
      key={fieldDef.id}
      data-field-id={fieldDef.id}
      data-field-card={fieldDef.id}
      className="p-3.5 rounded border border-default bg-subtle space-y-2.5 shadow-xs"
    >
      <div className="space-y-1">
        <h3 className="w-full text-xs font-semibold text-primary break-words leading-snug">
          {fieldDef.question}
        </h3>
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <code data-identifier="true" className="font-mono text-xs text-muted">
            {fieldDef.id}
          </code>
          <Badge variant="outline" className="text-xs">
            {formatSectionLabel(fieldDef.section)}
          </Badge>
          <Badge variant="secondary" className="text-xs">
            {formatEnumLabel(fieldDef.type)}
          </Badge>
          {!hideAiForBlindMode && (aiCodes.length > 0 || aiScalarLabel) && (
            <Badge variant="include" className="text-xs">
              AI suggested:{' '}
              {aiScalarLabel ??
                aiCodes
                  .map(
                    (cd) =>
                      fieldDef.codes?.find((c) => c.code === cd)?.label ??
                      ENUM_DISPLAY_LABELS[cd] ??
                      cd
                  )
                  .join(', ')}
            </Badge>
          )}
        </div>
      </div>

      {hideAiForBlindMode ? (
        <div
          data-testid="blind-mode-shield"
          className="p-2 rounded border border-default bg-surface/70 text-xs text-muted flex items-center gap-1.5"
        >
          <EyeOff className="h-3.5 w-3.5 shrink-0" />
          <span>AI codes hidden (blind mode)</span>
        </div>
      ) : null}

      {fieldDef.type === 'boolean' || fieldDef.type === 'numeric' || fieldDef.type === 'free_text' ? (() => {
        const rawRec = (fieldEntry ?? {}) as Record<string, unknown>;
        const isNr = rawRec.status === 'NR';
        const val = rawRec.value;
        const unit = typeof rawRec.unit === 'string' ? rawRec.unit : '';
        const emit = (patch: Record<string, unknown>) => {
          if (readOnly) return;
          const next = { ...(rawRec as object), ...patch } as Record<string, unknown>;
          delete next.codes;
          onScalarChange?.(next as unknown as Stage4FieldEntry);
        };
        return (
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {fieldDef.type === 'boolean' && [true, false].map((boolVal) => (
                <button key={String(boolVal)} type="button" disabled={readOnly} onClick={() => emit({ status: 'CODED', value: boolVal })}
                  className={`px-2.5 py-1 rounded text-xs border font-medium ${!isNr && val === boolVal ? 'bg-accent text-accent-contrast border-accent font-semibold' : 'bg-surface text-primary border-default'}`}>
                  {boolVal ? 'Yes (true)' : 'No (false)'}
                </button>
              ))}
              {fieldDef.type === 'numeric' && (
                <>
                  <Input type="number" aria-label={`${fieldDef.id} value`} readOnly={readOnly} disabled={isNr}
                    value={typeof val === 'number' ? String(val) : typeof val === 'string' ? val : ''}
                    onChange={(e) => emit({ status: 'CODED', value: e.target.value === '' ? '' : Number(e.target.value) })}
                    placeholder="Numeric value" className="h-7 w-36 text-xs bg-surface" />
                  <Input type="text" aria-label={`${fieldDef.id} unit`} readOnly={readOnly} disabled={isNr}
                    value={unit} onChange={(e) => emit({ status: 'CODED', unit: e.target.value })}
                    placeholder="Unit (optional)" className="h-7 w-28 text-xs bg-surface" />
                </>
              )}
              {fieldDef.type === 'free_text' && (
                <Input type="text" aria-label={`${fieldDef.id} text`} readOnly={readOnly} disabled={isNr}
                  value={typeof val === 'string' ? val : ''}
                  onChange={(e) => emit({ status: 'CODED', value: e.target.value })}
                  placeholder="Enter extracted text..." className="h-7 flex-1 min-w-[200px] text-xs bg-surface" />
              )}
              <button type="button" disabled={readOnly} onClick={() => emit(isNr ? { status: 'CODED' } : { status: 'NR', value: undefined })}
                className={`px-2 py-1 rounded text-xs border font-medium ${isNr ? 'bg-status-review-bg text-status-review-fg border-status-review-border font-semibold' : 'bg-surface text-muted border-default'}`}>
                {isNr ? 'NR ✓' : 'Mark NR'}
              </button>
            </div>
          </div>
        );
      })() : (
      <div className="flex flex-wrap gap-1.5 pt-1">
        {(fieldDef.codes ?? []).map((c) => {
          const isSelected = selectedCodes.includes(c.code);
          return (
            <button
              key={c.code}
              type="button"
              disabled={readOnly}
              data-code={c.code}
              aria-pressed={isSelected}
              aria-label={`${c.code} - ${c.label}`}
              onClick={() => !readOnly && onCodeChange(fieldDef, c.code)}
              className={`px-2.5 py-1 rounded text-xs border font-medium transition-colors text-left ${
                readOnly ? 'cursor-default' : 'cursor-pointer'
              } ${
                isSelected
                  ? 'bg-accent text-accent-contrast border-accent font-semibold shadow-xs'
                  : 'bg-surface text-primary border-default hover:bg-surface/80'
              }`}
              title={c.definition}
            >
              {c.label}
            </button>
          );
        })}
        {unknownSavedCodes.map((uc) => (
          <button
            key={uc}
            type="button"
            disabled={readOnly}
            data-code={uc}
            onClick={() => !readOnly && onCodeChange(fieldDef, uc)}
            className={`px-2.5 py-1 rounded text-xs border font-medium bg-status-review-bg text-status-review-fg border-status-review-border ${
              readOnly ? 'cursor-default' : 'cursor-pointer'
            }`}
            title={readOnly ? 'Legacy code not in active codebook' : 'Legacy code not in active codebook (click to remove)'}
          >
            {uc} (not in codebook)
          </button>
        ))}
      </div>
      )}

      {selectedCodes.includes('OTHER') && (
        <div className="p-2.5 rounded border border-default bg-surface space-y-2 mt-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-muted">
              <span data-identifier="true">OTHER</span> value specified:
            </span>
            {!readOnly && onOpenAmend && (
              <button
                type="button"
                onClick={() => onOpenAmend(fieldDef.id, 'OTHER', otherText)}
                className="text-accent underline text-xs hover:opacity-80 cursor-pointer"
              >
                Propose Codebook Amendment &rarr;
              </button>
            )}
          </div>
          <Input
            type="text"
            value={otherText ?? ''}
            readOnly={readOnly}
            placeholder="Enter verbatim value for OTHER (1-5 words)..."
            onChange={(e) => !readOnly && onOtherTextChange(fieldDef.id, e.target.value)}
            className="h-7 text-xs bg-subtle"
          />
        </div>
      )}

      <CodingEvidenceEditor
        scopeLabel={fieldDef.id}
        linkedIds={linkedEvidenceIds}
        allEvidence={allEvidence}
        referenceCounts={referenceCounts}
        readOnly={readOnly}
        onAddNewQuote={onAddNewQuote}
        onLinkExisting={onLinkExistingQuote}
        onUnlink={onUnlinkQuote}
        onUpdateQuote={onUpdateQuote}
        onJumpToPage={onJumpToPage}
        onShowInPdf={onShowInPdf}
      />
      {(showNote || currentNote) ? (
        <div className="pt-1">
          <Input type="text" aria-label={`${fieldDef.id} note`} value={currentNote} readOnly={readOnly}
            onChange={(e) => {
              if (readOnly || !onScalarChange) return;
              const base = (fieldEntry as unknown as Record<string, unknown> | undefined) ?? (['boolean', 'numeric', 'free_text'].includes(fieldDef.type) ? { status: 'CODED' } : { codes: [], evidence_ids: [] });
              onScalarChange({ ...base, notes: e.target.value, note: e.target.value } as unknown as Stage4FieldEntry);
            }}
            placeholder="Reviewer rationale note (optional)..." className="h-7 text-xs bg-surface" />
        </div>
      ) : !readOnly && onScalarChange ? (
        <button type="button" onClick={() => setShowNote(true)} className="text-xs text-muted hover:text-primary underline cursor-pointer">
          + Add rationale note
        </button>
      ) : null}
    </div>
  );
}
