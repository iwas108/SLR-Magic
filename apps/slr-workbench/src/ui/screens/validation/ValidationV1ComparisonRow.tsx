'use client';

import React from 'react';
import {
  DISAGREEMENT_LABELS,
  type DisagreementLabel,
  type V1ComparisonItem,
} from '@/domain/validation/types';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { formatEnumLabel } from '@/ui/lib/enum-labels';

export interface ValidationV1ComparisonRowProps {
  readonly item: V1ComparisonItem;
  readonly currentNote: string;
  readonly status: 'idle' | 'saving' | 'saved' | 'error';
  readonly isFocused: boolean;
  readonly busy: boolean;
  readonly onFocus: () => void;
  readonly onBlur: () => void;
  readonly onNoteChange: (val: string) => void;
  readonly onRetrySave: () => void;
  readonly onClassificationClick: (label: DisagreementLabel) => void;
}

export function ValidationV1ComparisonRow({
  item,
  currentNote,
  status,
  isFocused,
  busy,
  onFocus,
  onBlur,
  onNoteChange,
  onRetrySave,
  onClassificationClick,
}: ValidationV1ComparisonRowProps): React.ReactElement {
  return (
    <tr className="hover:bg-subtle/50">
      <td data-identifier="record-id" className="py-2 px-2.5 font-mono text-muted">
        {item.recordId.slice(-8)}
      </td>
      <td data-identifier="paper-title" className="py-2 px-2.5 max-w-xs truncate text-primary" title={item.title}>
        {item.title}
      </td>
      <td className="py-2 px-2.5">
        <StatusBadge
          status={item.v1Decision === 'INCLUDE' ? 'include' : 'exclude'}
          label={
            item.v1Decision === 'EXCLUDE' && item.v1ExclusionCode
              ? `${formatEnumLabel(item.v1Decision)} (${item.v1ExclusionCode})`
              : formatEnumLabel(item.v1Decision)
          }
        />
      </td>
      <td className="py-2 px-2.5">
        <StatusBadge
          status={item.v2Decision === 'INCLUDE' ? 'include' : 'exclude'}
          label={
            item.v2Decision === 'EXCLUDE' && item.v2PrimaryCode
              ? `${formatEnumLabel(item.v2Decision)} (${item.v2PrimaryCode})`
              : formatEnumLabel(item.v2Decision)
          }
        />
      </td>
      <td className="py-2 px-2.5">
        {item.isAgreement ? (
          <span className="text-xs text-muted italic">Agreement</span>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              aria-label={`Disagreement note for ${item.recordId}`}
              type="text"
              placeholder="Add note..."
              value={currentNote}
              onFocus={onFocus}
              onBlur={onBlur}
              onChange={(e) => onNoteChange(e.target.value)}
              className={`border border-default rounded px-2 py-1 text-xs bg-surface text-primary h-7 transition-all ${
                isFocused ? 'w-56 ring-1 ring-accent' : 'w-28'
              }`}
            />
            {status === 'saving' && (
              <span className="text-xs text-muted italic">Saving…</span>
            )}
            {status === 'saved' && (
              <span className="text-xs text-status-include-fg font-medium">Saved</span>
            )}
            {status === 'error' && (
              <button
                type="button"
                onClick={onRetrySave}
                className="text-xs text-rose-600 underline cursor-pointer font-medium"
              >
                Not saved, retry
              </button>
            )}
            {DISAGREEMENT_LABELS.map((label) => {
              const isSelected = item.disagreementLabel === label;
              return (
                <button
                  key={label}
                  type="button"
                  disabled={busy}
                  onClick={() => onClassificationClick(label)}
                  className={`px-2 py-1 rounded text-xs border font-medium cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-accent text-accent-contrast border-accent font-semibold shadow-xs'
                      : 'bg-surface text-muted border-default hover:text-primary hover:bg-subtle'
                  }`}
                >
                  {formatEnumLabel(label)}
                </button>
              );
            })}
          </div>
        )}
      </td>
    </tr>
  );
}
