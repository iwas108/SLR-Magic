'use client';

import React from 'react';
import { EyeOff } from 'lucide-react';
import { formatItemFieldLabel, getItemFieldEntries } from '@/domain/coding/codebook-form-helpers';
import type { Stage4EvidenceItem, Stage4FieldMeasurement } from '@/domain/coding/types';
import type { CodebookFieldDef } from '@/domain/coding/validate';
import { Badge } from '@/ui/components/Badge';
import { Input } from '@/ui/components/Input';
import { formatEnumLabel, formatSectionLabel } from '@/ui/lib/enum-labels';
import { CodingEvidenceEditor } from './CodingEvidenceEditor';

export interface CodingMeasurementCardProps {
  readonly fieldDef: CodebookFieldDef;
  readonly fieldEntry?: Stage4FieldMeasurement;
  readonly aiFieldEntry?: Stage4FieldMeasurement;
  readonly allEvidence: readonly Stage4EvidenceItem[];
  readonly referenceCounts?: Readonly<Record<string, number>>;
  readonly hideAiForBlindMode?: boolean;
  readonly readOnly?: boolean;
  readonly onChange: (next: Stage4FieldMeasurement) => void;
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

export function CodingMeasurementCard({
  fieldDef,
  fieldEntry,
  aiFieldEntry,
  allEvidence,
  referenceCounts = {},
  hideAiForBlindMode,
  readOnly = false,
  onChange,
  onAddNewQuote,
  onLinkExistingQuote,
  onUnlinkQuote,
  onUpdateQuote,
  onJumpToPage,
  onShowInPdf,
}: CodingMeasurementCardProps): React.ReactElement {
  const isNr = fieldEntry?.status === 'NR';
  const currentValue = fieldEntry?.value !== undefined && fieldEntry?.value !== null ? String(fieldEntry.value) : '';
  const currentUnit = fieldEntry?.unit ?? '';
  const currentSingleRun = Boolean(fieldEntry?.single_run);
  const currentLocation = fieldEntry?.location ?? '';
  const currentNote = ((fieldEntry as Record<string, unknown> | undefined)?.notes ??
    (fieldEntry as Record<string, unknown> | undefined)?.note ??
    '') as string;
  const emitMeasurement = (patch: Record<string, unknown>) => {
    const clean = { ...(fieldEntry as unknown as Record<string, unknown> | undefined), ...patch };
    delete clean.codes;
    onChange(clean as unknown as Stage4FieldMeasurement);
  };

  const subfields = getItemFieldEntries(fieldDef);
  const hasLocation = subfields.some((s) => s.key === 'location');

  const handleToggleNr = () => {
    if (isNr) {
      onChange({
        ...fieldEntry,
        status: 'CODED',
        value: currentValue,
        unit: currentUnit,
        single_run: currentSingleRun,
        ...(hasLocation ? { location: currentLocation } : {}),
      });
    } else {
      onChange({
        ...fieldEntry,
        status: 'NR',
        value: '',
        unit: '',
        single_run: false,
        ...(hasLocation ? { location: '' } : {}),
      });
    }
  };

  return (
    <div
      key={fieldDef.id}
      data-field-id={fieldDef.id}
      data-field-card={fieldDef.id}
      className="p-3.5 rounded border border-default bg-subtle space-y-3 shadow-xs"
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
          {!hideAiForBlindMode && aiFieldEntry && (
            <Badge variant="include" className="text-xs">
              AI suggestion: {(() => {
                if (aiFieldEntry.status === 'NR') return 'NR';
                if (aiFieldEntry.value || aiFieldEntry.unit) {
                  return [aiFieldEntry.value, aiFieldEntry.unit].filter(Boolean).join(' ');
                }
                const extra = Object.entries(aiFieldEntry as unknown as Record<string, unknown>)
                  .filter(([k, v]) => !['status', 'confidence', 'needs_review', 'note', 'notes', 'evidence_ids', 'evidence_quote'].includes(k) && typeof v === 'string' && v.trim())
                  .map(([, v]) => String(v).trim());
                return extra.length > 0 ? extra.join(': ') : 'Coded';
              })()}
            </Badge>
          )}
          <button
            type="button"
            disabled={readOnly}
            onClick={handleToggleNr}
            className={`px-2 py-0.5 rounded text-xs border font-medium transition-colors ${
              readOnly ? 'cursor-default opacity-80' : 'cursor-pointer'
            } ${
              isNr
                ? 'bg-status-review-bg text-status-review-fg border-status-review-border font-semibold'
                : 'bg-surface text-muted border-default hover:text-primary'
            }`}
          >
            {isNr ? 'Not Reported (NR) ✓' : 'Mark as NR'}
          </button>
        </div>
      </div>

      {hideAiForBlindMode && (
        <div
          data-testid="blind-mode-shield"
          className="p-2 rounded border border-default bg-surface/70 text-xs text-muted flex items-center gap-1.5"
        >
          <EyeOff className="h-3.5 w-3.5 shrink-0" />
          <span>AI suggestion hidden (blind mode)</span>
        </div>
      )}

      {!isNr && (
        <div className="p-3 rounded border border-default bg-surface space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-3">
            {subfields.map(({ key: subKey, def: subDef }) => {
              if (subDef.type === 'evidence_ref') return null;
              const label = formatItemFieldLabel(subKey);
              if (subDef.type === 'boolean' || subKey === 'single_run') {
                const boolChecked = Boolean((fieldEntry as unknown as Record<string, unknown> | undefined)?.[subKey]);
                const boolLabel = subKey === 'single_run' ? 'Single run / trial only' : label;
                return (
                  <div key={subKey} data-subfield={subKey} className="flex items-center gap-2 pt-4">
                    <input
                      id={`${fieldDef.id}-${subKey}`}
                      type="checkbox"
                      aria-label={subKey === 'single_run' ? 'Single run' : label}
                      disabled={readOnly}
                      checked={boolChecked}
                      onChange={(e) => !readOnly && emitMeasurement({ status: 'CODED', [subKey]: e.target.checked })}
                      className="rounded border-default text-accent focus:ring-accent h-4 w-4"
                    />
                    <label
                      htmlFor={`${fieldDef.id}-${subKey}`}
                      className="text-xs text-primary font-medium cursor-pointer"
                    >
                      {boolLabel}
                    </label>
                  </div>
                );
              }
              const rawRec = fieldEntry as unknown as Record<string, unknown> | undefined;
              const val =
                subKey === 'value'
                  ? currentValue
                  : subKey === 'unit'
                    ? currentUnit
                    : subKey === 'location'
                      ? currentLocation
                      : typeof rawRec?.[subKey] === 'string'
                        ? (rawRec[subKey] as string)
                        : rawRec?.[subKey] !== undefined
                          ? String(rawRec[subKey])
                          : '';
              if (subDef.type === 'single_choice' && Array.isArray(subDef.codes) && subDef.codes.length > 0) {
                return (
                  <div key={subKey} data-subfield={subKey} className="w-40">
                    <label className="text-xs font-semibold text-muted block mb-0.5">{label}</label>
                    <select
                      aria-label={`${fieldDef.id} ${subKey}`}
                      value={val}
                      disabled={readOnly}
                      onChange={(e) => !readOnly && emitMeasurement({ status: 'CODED', [subKey]: e.target.value })}
                      className="h-7 w-full rounded border border-default bg-surface px-2 text-xs text-primary"
                    >
                      <option value="">Select…</option>
                      {subDef.codes.map((c) => (
                        <option key={c.code} value={c.code}>{c.label ?? c.code}</option>
                      ))}
                    </select>
                  </div>
                );
              }
              return (
                <div key={subKey} data-subfield={subKey} className="w-36">
                  <label className="text-xs font-semibold text-muted block mb-0.5">
                    {label}
                  </label>
                  <Input
                    type="text"
                    aria-label={`${fieldDef.id} ${subKey}`}
                    value={val}
                    readOnly={readOnly}
                    onChange={(e) => !readOnly && emitMeasurement({ status: 'CODED', [subKey]: e.target.value })}
                    placeholder={subDef.definition?.slice(0, 32) ?? ''}
                    className="h-7 text-xs bg-surface"
                  />
                </div>
              );
            })}
          </div>

          <div data-subfield="evidence_ids">
            <CodingEvidenceEditor
              scopeLabel={fieldDef.id}
              linkedIds={fieldEntry?.evidence_ids ?? []}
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
          </div>

          <div>
            <label className="text-xs font-semibold text-muted block mb-0.5">
              Reviewer Note / Change Rationale
            </label>
            <Input
              type="text"
              aria-label={`${fieldDef.id} note`}
              value={currentNote}
              readOnly={readOnly}
              onChange={(e) =>
                !readOnly &&
                onChange({
                  ...fieldEntry,
                  status: isNr ? 'NR' : 'CODED',
                  notes: e.target.value,
                  note: e.target.value,
                } as Stage4FieldMeasurement)
              }
              placeholder="Rationale if changed from AI output"
              className="h-7 text-xs bg-surface"
            />
          </div>
        </div>
      )}
    </div>
  );
}
