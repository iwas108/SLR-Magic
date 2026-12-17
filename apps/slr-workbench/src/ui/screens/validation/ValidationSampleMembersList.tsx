'use client';

import React from 'react';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { UiSampleMemberReviewItem } from '../../validation-types';

export interface ValidationSampleMembersListProps {
  readonly items: readonly UiSampleMemberReviewItem[];
  readonly activeIndex: number;
  readonly onSelectIndex: (idx: number) => void;
}

export function ValidationSampleMembersList(props: ValidationSampleMembersListProps): React.ReactElement {
  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto border border-default rounded divide-y divide-default bg-surface"
      role="region"
      aria-label="Sample member list"
      tabIndex={0}
    >
      {props.items.length === 0 ? (
        <p className="p-3 text-xs text-muted">
          Draw an audit sample above to begin blind verification.
        </p>
      ) : (
        props.items.map((item, idx) => (
          <button
            key={item.recordId}
            type="button"
            onClick={() => props.onSelectIndex(idx)}
            className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
              idx === props.activeIndex
                ? 'bg-subtle font-semibold border-l-2 border-accent text-primary'
                : 'hover:bg-subtle/50 text-secondary'
            }`}
          >
            <span className="truncate">
              <span className="font-mono mr-1.5 text-muted">#{item.sampleOrder}</span>
              {item.title}
            </span>
            <span className="text-xs shrink-0 text-secondary font-medium">
              {item.blindDecision ? formatEnumLabel(item.blindDecision) : 'Pending'}
            </span>
          </button>
        ))
      )}
    </div>
  );
}
