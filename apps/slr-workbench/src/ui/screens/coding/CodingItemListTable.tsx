'use client';

import React from 'react';
import { Trash2 } from 'lucide-react';
import {
  formatItemFieldLabel,
  getHardwareUnitRefOptions,
  getItemFieldEntries,
  partitionMetricTypeCodes,
} from '@/domain/coding/codebook-form-helpers';
import type { Stage4EvidenceItem, Stage4ItemListItem } from '@/domain/coding/types';
import type { CodebookFieldDef } from '@/domain/coding/validate';
import { Input } from '@/ui/components/Input';
import { ENUM_DISPLAY_LABELS } from '@/ui/lib/enum-labels';
import { CodingEvidenceEditor } from './CodingEvidenceEditor';

export interface CodingItemListTableProps {
  readonly fieldDef: CodebookFieldDef;
  readonly items: readonly Stage4ItemListItem[];
  readonly hardwareItems?: readonly Stage4ItemListItem[];
  readonly allEvidence: readonly Stage4EvidenceItem[];
  readonly referenceCounts?: Readonly<Record<string, number>>;
  readonly readOnly?: boolean;
  readonly onUpdateRow: (idx: number, patch: Partial<Stage4ItemListItem>) => void;
  readonly onDeleteRow: (idx: number) => void;
  readonly onAddNewQuote: (itemIndex: number) => void;
  readonly onLinkExistingQuote: (itemIndex: number, evidenceId: string) => void;
  readonly onUnlinkQuote: (itemIndex: number, evidenceId: string) => void;
  readonly onUpdateQuote: (
    evidenceId: string,
    patch: { readonly quote?: string; readonly location?: string }
  ) => void;
  readonly onJumpToPage?: (pageNum: number) => void;
  readonly onShowInPdf?: (ev: Stage4EvidenceItem) => void;
}

export function CodingItemListTable({
  fieldDef,
  items,
  hardwareItems = [],
  allEvidence,
  referenceCounts = {},
  readOnly = false,
  onUpdateRow,
  onDeleteRow,
  onAddNewQuote,
  onLinkExistingQuote,
  onUnlinkQuote,
  onUpdateQuote,
  onJumpToPage,
  onShowInPdf,
}: CodingItemListTableProps): React.ReactElement {
  if (items.length === 0) {
    return (
      <div className="p-3 text-xs text-muted text-center border border-dashed border-default rounded">
        {readOnly ? 'No rows coded.' : 'No rows coded. Click "Add row" below to add one.'}
      </div>
    );
  }

  const subfields = getItemFieldEntries(fieldDef);
  const knownKeys = new Set(subfields.map((s) => s.key));
  const hwOptions = getHardwareUnitRefOptions(hardwareItems);

  return (
    <div className="space-y-3">
      {items.map((row, idx) => {
        const legacyEntries = Object.entries(row).filter(
          ([k, v]) =>
            !knownKeys.has(k) &&
            k !== 'other_text' &&
            k !== 'is_ai' &&
            v !== undefined &&
            v !== null &&
            String(v).trim() !== '' &&
            !(Array.isArray(v) && v.length === 0)
        );
        const rowScope = `${fieldDef.id} row ${idx + 1}`;

        return (
          <div
            key={idx}
            data-field-id={fieldDef.id}
            data-row-index={idx}
            className="p-3 rounded border border-default bg-surface space-y-2.5 shadow-xs"
          >
            <div className="flex flex-wrap items-start gap-2">
              <fieldset disabled={readOnly} className="contents">
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 min-w-[240px]">
                {subfields.map(({ key: subKey, def: subDef }) => {
                  if (subDef.type === 'evidence_ref') return null;
                  const label = formatItemFieldLabel(subKey);
                  const ariaLabel = `${label} row ${idx + 1}`;
                  const rawVal = row[subKey];

                  if (subDef.type === 'boolean') {
                    const strBool = rawVal === true ? 'true' : rawVal === false ? 'false' : '';
                    return (
                      <div key={subKey} data-subfield={subKey}>
                        <label className="text-[11px] font-semibold text-muted block mb-0.5">
                          {label}
                        </label>
                        <select
                          aria-label={ariaLabel}
                          value={strBool}
                          onChange={(e) => {
                            const v = e.target.value;
                            onUpdateRow(idx, {
                              [subKey]: v === 'true' ? true : v === 'false' ? false : undefined,
                            });
                          }}
                          title={subDef.definition}
                          className="w-full h-7 px-2 rounded border border-default bg-surface text-xs text-primary"
                        >
                          <option value="">— Select —</option>
                          <option value="true">Yes</option>
                          <option value="false">No</option>
                        </select>
                      </div>
                    );
                  }

                  if (subKey === 'device_ref') {
                    const strVal = typeof rawVal === 'string' ? rawVal : '';
                    const isListed =
                      strVal === '' ||
                      strVal === 'NR' ||
                      hwOptions.some((o) => o.unitId === strVal);
                    return (
                      <div key={subKey} data-subfield={subKey}>
                        <label className="text-[11px] font-semibold text-muted block mb-0.5">
                          {label}
                        </label>
                        <select
                          aria-label={ariaLabel}
                          value={strVal}
                          onChange={(e) => onUpdateRow(idx, { device_ref: e.target.value })}
                          title={subDef.definition}
                          className="w-full h-7 px-2 rounded border border-default bg-surface text-xs text-primary"
                        >
                          <option value="">— Select —</option>
                          {hwOptions.map((opt) => (
                            <option key={opt.unitId} value={opt.unitId}>
                              {opt.label.replace(/\s·\s([A-Z][A-Z0-9_]+)$/, (_m, c: string) => ` · ${ENUM_DISPLAY_LABELS[c] ?? c}`)}
                            </option>
                          ))}
                          <option value="NR">Not reported</option>
                          {!isListed && (
                            <option value={strVal}>
                              {strVal} (not in hardware units)
                            </option>
                          )}
                        </select>
                      </div>
                    );
                  }

                  if (subDef.type === 'single_choice' && Array.isArray(subDef.codes)) {
                    const strVal = typeof rawVal === 'string' ? rawVal : '';
                    const isKnown =
                      strVal === '' || subDef.codes.some((c) => c.code === strVal);
                    const isMetricType =
                      fieldDef.id === 'runtime_measurements' && subKey === 'metric_type';
                    const partitioned = isMetricType
                      ? partitionMetricTypeCodes(
                          subDef.codes,
                          typeof row.dimension === 'string' ? row.dimension : undefined
                        )
                      : { matching: subDef.codes, other: [] };

                    return (
                      <div key={subKey} data-subfield={subKey}>
                        <label className="text-[11px] font-semibold text-muted block mb-0.5">
                          {label}
                        </label>
                        <select
                          aria-label={ariaLabel}
                          value={strVal}
                          onChange={(e) => onUpdateRow(idx, { [subKey]: e.target.value })}
                          title={subDef.definition}
                          className="w-full h-7 px-2 rounded border border-default bg-surface text-xs text-primary"
                        >
                          <option value="">— Select —</option>
                          {partitioned.other.length > 0 ? (
                            <>
                              <optgroup label="Matching dimension">
                                {partitioned.matching.map((c) => (
                                  <option key={c.code} value={c.code} title={c.definition}>
                                    {c.label ?? c.code}
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label="Other dimensions">
                                {partitioned.other.map((c) => (
                                  <option key={c.code} value={c.code} title={c.definition}>
                                    {c.label ?? c.code}
                                  </option>
                                ))}
                              </optgroup>
                            </>
                          ) : (
                            partitioned.matching.map((c) => (
                              <option key={c.code} value={c.code} title={c.definition}>
                                {c.label ?? c.code}
                              </option>
                            ))
                          )}
                          {!isKnown && (
                            <option value={strVal}>
                              {strVal} (not in codebook)
                            </option>
                          )}
                        </select>
                        {strVal === 'OTHER' && (
                          <Input
                            type="text"
                            aria-label={`${label} other text row ${idx + 1}`}
                            value={typeof row.other_text === 'string' ? row.other_text : ''}
                            onChange={(e) => onUpdateRow(idx, { other_text: e.target.value })}
                            placeholder="Specify 1-5 words..."
                            className="h-7 text-xs bg-subtle mt-1"
                          />
                        )}
                      </div>
                    );
                  }

                  const textVal = typeof rawVal === 'string' ? rawVal : '';
                  return (
                    <div key={subKey} data-subfield={subKey}>
                      <label className="text-[11px] font-semibold text-muted block mb-0.5">
                        {label}
                      </label>
                      <Input
                        type="text"
                        aria-label={ariaLabel}
                        value={textVal}
                        onChange={(e) => onUpdateRow(idx, { [subKey]: e.target.value })}
                        title={subDef.definition}
                        placeholder={subDef.definition?.slice(0, 48) ?? ''}
                        className="h-7 text-xs bg-surface"
                      />
                    </div>
                  );
                })}
                </div>
              </fieldset>

              {!readOnly && (
                <button
                  type="button"
                  aria-label={`Delete ${fieldDef.id} row ${idx + 1}`}
                  onClick={() => onDeleteRow(idx)}
                  className="mt-4 p-1 rounded text-muted hover:text-primary hover:bg-subtle transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>

            {legacyEntries.length > 0 && (
              <div className="p-2 rounded border border-status-review-border bg-status-review-bg/20 text-xs text-status-review-fg flex flex-wrap gap-x-2 gap-y-1">
                <span>Legacy unmapped values preserved:</span>
                {legacyEntries.map(([k, v]) => (
                  <span key={k}>
                    {formatItemFieldLabel(k)}: <span data-identifier="true" className="font-mono">{String(v)}</span>
                  </span>
                ))}
              </div>
            )}

            <div data-subfield="evidence_ids">
              <CodingEvidenceEditor
                scopeLabel={rowScope}
                linkedIds={row.evidence_ids ?? []}
                allEvidence={allEvidence}
                referenceCounts={referenceCounts}
                readOnly={readOnly}
                onAddNewQuote={() => onAddNewQuote(idx)}
                onLinkExisting={(eid) => onLinkExistingQuote(idx, eid)}
                onUnlink={(eid) => onUnlinkQuote(idx, eid)}
                onUpdateQuote={onUpdateQuote}
                onJumpToPage={onJumpToPage}
                onShowInPdf={onShowInPdf}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
