'use client';

import React from 'react';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import type { UiSampleMemberReviewItem } from '@/ui/validation-types';

export interface ValidationStage34PilotSectionProps {
  readonly activeItem: UiSampleMemberReviewItem | null;
  readonly activeIndex: number;
  readonly totalItems: number;
  readonly stage3_4PilotProgress?: {
    readonly stage3: { readonly humanScoredCount: number; readonly aiRunCount: number; readonly total: number };
    readonly stage4: { readonly humanScoredCount: number; readonly aiRunCount: number; readonly total: number };
  } | null;
  readonly onPrev: () => void;
  readonly onNext: () => void;
}

export function ValidationStage34PilotSection({
  activeItem,
  activeIndex,
  totalItems,
  stage3_4PilotProgress,
  onPrev,
  onNext,
}: ValidationStage34PilotSectionProps): React.ReactElement {
  if (!activeItem) {
    return (
      <div className="border border-default rounded p-6 bg-surface text-sm text-muted">
        No sample member selected.
      </div>
    );
  }

  return (
    <div
      tabIndex={0}
      aria-label="Pilot review navigation pane"
      className="border border-default rounded p-5 bg-surface flex flex-col gap-4 overflow-y-auto h-full focus:outline-none focus:ring-1 focus:ring-accent"
    >
      <div className="flex items-start justify-between gap-4 border-b border-default pb-3">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-mono text-muted">
            Sample Order #{activeItem.sampleOrder} of {totalItems} • Record{' '}
            {activeItem.recordId.slice(-8)}
          </div>
          <h3 className="text-base font-semibold mt-1 text-primary break-words">
            {activeItem.title}
          </h3>
          <p className="text-xs text-muted mt-0.5">
            {activeItem.authors || 'Unknown authors'} ({activeItem.year ?? 'n.d.'})
          </p>
          {activeItem.doi && (
            <p className="text-xs text-muted font-mono mt-0.5">
              DOI: {activeItem.doi}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            size="sm"
            variant="outline"
            disabled={activeIndex <= 0}
            onClick={onPrev}
            className="text-xs h-7 px-2"
          >
            Prev
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={activeIndex + 1 >= totalItems}
            onClick={onNext}
            className="text-xs h-7 px-2"
          >
            Next
          </Button>
        </div>
      </div>

      <div
        data-identifier="paper-abstract"
        className="text-base leading-[1.6] max-w-[80ch] whitespace-pre-wrap bg-subtle p-4 rounded border border-default text-primary"
      >
        {activeItem.abstract || '(No abstract text recorded)'}
      </div>

      {/* Stage 3 & 4 Progress Box */}
      {stage3_4PilotProgress && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded border border-default bg-subtle">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-primary">Stage 3 (Quality Appraisal)</span>
            <p className="text-xs text-muted">
              Progress: <strong className="text-primary font-semibold">{stage3_4PilotProgress.stage3.humanScoredCount}/{stage3_4PilotProgress.stage3.total}</strong> human scored · <strong className="text-primary font-semibold">{stage3_4PilotProgress.stage3.aiRunCount}/{stage3_4PilotProgress.stage3.total}</strong> AI run
            </p>
          </div>
          <div className="space-y-1">
            <span className="text-xs font-semibold text-primary">Stage 4 (Coding)</span>
            <p className="text-xs text-muted">
              Progress: <strong className="text-primary font-semibold">{stage3_4PilotProgress.stage4.humanScoredCount}/{stage3_4PilotProgress.stage4.total}</strong> human scored · <strong className="text-primary font-semibold">{stage3_4PilotProgress.stage4.aiRunCount}/{stage3_4PilotProgress.stage4.total}</strong> AI run
            </p>
          </div>
        </div>
      )}

      {/* Action Links */}
      <div className="border-t border-default pt-3 flex flex-wrap items-center gap-3">
        <Button asChild size="sm" variant="default" className="text-xs font-semibold h-8 gap-1.5">
          <a href={`/?screen=review&stage=STAGE_3&filter=PILOT_SAMPLE&record=${activeItem.recordId}`}>
            Score Stage 3 in Review
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Button>
        <Button asChild size="sm" variant="outline" className="text-xs font-semibold h-8 gap-1.5">
          <a href={`/?screen=coding&filter=PILOT_SAMPLE&record=${activeItem.recordId}`}>
            Code Stage 4 in Coding
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Button>
      </div>
    </div>
  );
}
