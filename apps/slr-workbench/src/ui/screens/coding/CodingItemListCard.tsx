'use client';

import React from 'react';
import { Plus, EyeOff } from 'lucide-react';
import {
  buildDefaultItemFromCodebook,
  getRuntimeDimensionCodes,
  resolveCodebookLabel,
} from '@/domain/coding/codebook-form-helpers';
import type {
  CodingDerivedVariables,
  Stage4EvidenceItem,
  Stage4FieldItemList,
  Stage4ItemListItem,
} from '@/domain/coding/types';
import type { CodebookDef, CodebookFieldDef } from '@/domain/coding/validate';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { formatEnumLabel, formatSectionLabel } from '@/ui/lib/enum-labels';
import { CodingItemListTable } from './CodingItemListTable';

export interface CodingItemListCardProps {
  readonly fieldDef: CodebookFieldDef;
  readonly codebook: CodebookDef;
  readonly fieldEntry?: Stage4FieldItemList;
  readonly items: readonly Stage4ItemListItem[];
  readonly aiItems?: readonly Stage4ItemListItem[];
  readonly hardwareItems?: readonly Stage4ItemListItem[];
  readonly derived?: CodingDerivedVariables | null;
  readonly allEvidence: readonly Stage4EvidenceItem[];
  readonly referenceCounts?: Readonly<Record<string, number>>;
  readonly hideAiForBlindMode?: boolean;
  readonly readOnly?: boolean;
  readonly onStatusChange: (status: 'CODED' | 'NR', nextItems: Stage4ItemListItem[]) => void;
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

export function CodingItemListCard({
  fieldDef,
  codebook,
  fieldEntry,
  items,
  aiItems = [],
  hardwareItems = [],
  derived,
  allEvidence,
  referenceCounts = {},
  hideAiForBlindMode,
  readOnly = false,
  onStatusChange,
  onAddNewQuote,
  onLinkExistingQuote,
  onUnlinkQuote,
  onUpdateQuote,
  onJumpToPage,
  onShowInPdf,
}: CodingItemListCardProps): React.ReactElement {
  const isRuntime = fieldDef.id === 'runtime_measurements';
  const isNr =
    fieldEntry?.status === 'NR' ||
    items.some((i) => i.model_verbatim === 'NR' || i.dimension === 'NR');

  const handleAddRow = () => {
    const newRow = buildDefaultItemFromCodebook(fieldDef, items);
    const cleaned = items.filter((i) => i.model_verbatim !== 'NR' && i.dimension !== 'NR');
    onStatusChange('CODED', [...cleaned, newRow]);
  };

  const handleUpdateRow = (idx: number, patch: Partial<Stage4ItemListItem>) => {
    const prev = items[idx];
    if (!prev) return;
    const next = [...items];
    next[idx] = { ...prev, ...patch, evidence_ids: patch.evidence_ids ?? prev.evidence_ids ?? [] };
    onStatusChange('CODED', next);
  };

  const handleDeleteRow = (idx: number) => {
    const next = items.filter((_, i) => i !== idx);
    onStatusChange(next.length > 0 ? 'CODED' : 'NR', next);
  };

  const handleToggleNr = () => {
    if (isNr) {
      onStatusChange('CODED', []);
    } else {
      onStatusChange('NR', []);
    }
  };

  const runtimeDimensions = isRuntime ? getRuntimeDimensionCodes(codebook) : [];

  return (
    <div
      key={fieldDef.id}
      data-field-card={fieldDef.id}
      data-testid={`coding-item-list-card-${fieldDef.id}`}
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
          {!hideAiForBlindMode && aiItems.length > 0 && (
            <Badge variant="include" className="text-xs">
              AI suggested: {aiItems.length} item{aiItems.length === 1 ? '' : 's'}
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
          <span>AI item suggestions hidden (blind mode)</span>
        </div>
      )}

      {!isNr && (
        <div className="space-y-2 overflow-x-auto">
          <CodingItemListTable
            fieldDef={fieldDef}
            items={items}
            hardwareItems={hardwareItems}
            allEvidence={allEvidence}
            referenceCounts={referenceCounts}
            readOnly={readOnly}
            onUpdateRow={handleUpdateRow}
            onDeleteRow={handleDeleteRow}
            onAddNewQuote={onAddNewQuote}
            onLinkExistingQuote={onLinkExistingQuote}
            onUnlinkQuote={onUnlinkQuote}
            onUpdateQuote={onUpdateQuote}
            onJumpToPage={onJumpToPage}
            onShowInPdf={onShowInPdf}
          />

          <div className="flex items-center justify-between pt-1">
            {!readOnly ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleAddRow}
                className="text-xs h-7 gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add row</span>
              </Button>
            ) : (
              <span />
            )}
            {items.length > 0 && (
              <span className="text-xs text-muted">
                {items.length} item{items.length === 1 ? '' : 's'} recorded
              </span>
            )}
          </div>
        </div>
      )}

      {isRuntime && derived && (
        <div className="pt-2 border-t border-default space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-primary">
              Reporting status (computed)
            </span>
            <span className="text-muted text-xs">
              R = Reported on Target | M = Mentioned | N = Not reported
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {runtimeDimensions.map((dim) => {
              const status = (derived[`status_${dim}` as keyof typeof derived] as string) ?? 'N';
              const dimLabel = resolveCodebookLabel(codebook, 'runtime_measurements', dim, 'dimension');
              return (
                <div
                  key={dim}
                  data-dimension-status={`${dim}:${status}`}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs border font-medium ${
                    status === 'R'
                      ? 'bg-status-include-bg text-status-include-fg border-status-include-border font-semibold'
                      : status === 'M'
                        ? 'bg-status-review-bg text-status-review-fg border-status-review-border font-semibold'
                        : 'bg-surface text-muted border-default'
                  }`}
                >
                  <span>{dimLabel}:</span>
                  <span className="font-bold">{status}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
