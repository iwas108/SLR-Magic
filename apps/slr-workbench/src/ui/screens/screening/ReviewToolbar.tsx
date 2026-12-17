'use client';

import * as React from 'react';
import { Highlighter } from 'lucide-react';
import { formatProtocolVersionOptionLabel } from '@/ui/lib/protocol-labels';
import type { ProtocolVersionUiDto, ScreeningStageUi } from '@/ui/types';

export const STAGE_OPTIONS: ReadonlyArray<{ readonly value: ScreeningStageUi; readonly label: string }> = [
  { value: 'STAGE_1', label: 'Stage 1 (Title / Abstract)' },
  { value: 'STAGE_2', label: 'Stage 2 (Full-Text Eligibility)' },
  { value: 'STAGE_3', label: 'Stage 3 (Quality Appraisal)' },
];

export interface ReviewToolbarProps {
  readonly stage: ScreeningStageUi;
  readonly onStageChange: (stage: ScreeningStageUi) => void;
  readonly protocols: ReadonlyArray<ProtocolVersionUiDto>;
  readonly availableProtocols?: ReadonlyArray<{ id: string; semver: string; versionNumber?: number; status: string }>;
  readonly protocolVersionId: string | null;
  readonly onProtocolVersionChange: (id: string) => void;
  readonly inheritedLabel: string | null;
  readonly showHighlights: boolean;
  readonly onToggleHighlights: (checked: boolean) => void;
  readonly blindMode: boolean;
  readonly onToggleBlindMode: (checked: boolean) => void;
  readonly autoAdvance?: boolean;
  readonly onToggleAutoAdvance?: (checked: boolean) => void;
  readonly sessionReviewedCount?: number;
  readonly sessionPacePerHour?: number | null;
  readonly onToggleShortcutHelp: () => void;
}

export function ReviewToolbar({
  stage,
  onStageChange,
  protocols,
  availableProtocols,
  protocolVersionId,
  onProtocolVersionChange,
  inheritedLabel,
  showHighlights,
  onToggleHighlights,
  blindMode,
  onToggleBlindMode,
  autoAdvance = false,
  onToggleAutoAdvance,
  sessionReviewedCount = 0,
  sessionPacePerHour = null,
  onToggleShortcutHelp,
}: ReviewToolbarProps): React.ReactElement {
  const protocolList = protocols.length > 0 ? protocols : (availableProtocols ?? []);

  return (
    <div className="px-4 py-2 border-b border-default bg-subtle flex flex-wrap items-center justify-between gap-3 shrink-0 select-none">
      <div className="flex items-center gap-3">
        <div className="inline-flex rounded border border-default p-0.5 bg-surface text-xs shadow-2xs">
          {STAGE_OPTIONS.map((st) => (
            <button
              key={st.value}
              type="button"
              onClick={() => onStageChange(st.value)}
              className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer ${
                stage === st.value ? 'bg-subtle text-primary shadow-xs font-semibold' : 'text-muted hover:text-primary'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>

        {protocolList.length > 0 && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-muted font-medium">Protocol:</span>
            <select
              aria-label="Select Protocol Version"
              value={protocolVersionId ?? ''}
              onChange={(e) => onProtocolVersionChange(e.target.value)}
              className="h-7 px-2 rounded border border-default bg-surface text-xs font-mono font-medium cursor-pointer"
            >
              {protocolList.map((p) => (
                <option key={p.id} value={p.id}>
                  {formatProtocolVersionOptionLabel(p, stage)}
                </option>
              ))}
            </select>
            {inheritedLabel && (
              <span className="text-muted text-xs font-mono font-medium" data-testid="inherited-protocol-label">
                {inheritedLabel}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none px-2 py-1 rounded border border-default bg-surface hover:bg-subtle transition-colors">
          <input
            type="checkbox"
            aria-label="Highlight quotes"
            checked={showHighlights}
            onChange={(e) => onToggleHighlights(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-default text-accent focus:ring-accent"
          />
          <Highlighter className="h-3.5 w-3.5 text-muted" />
          <span>Highlights</span>
        </label>
        <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none px-2 py-1 rounded border border-default bg-surface hover:bg-subtle transition-colors">
          <input
            type="checkbox"
            aria-label="Blind Mode"
            checked={blindMode}
            onChange={(e) => onToggleBlindMode(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-default text-accent focus:ring-accent"
          />
          <span>Blind Mode</span>
        </label>
        {onToggleAutoAdvance && (
          <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none px-2 py-1 rounded border border-default bg-surface hover:bg-subtle transition-colors">
            <input
              type="checkbox"
              aria-label="Auto-advance"
              checked={autoAdvance}
              onChange={(e) => onToggleAutoAdvance(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-default text-accent focus:ring-accent"
            />
            <span>Auto-advance</span>
          </label>
        )}
        {sessionReviewedCount > 0 && (
          <span className="text-xs font-mono text-muted px-2 py-1 rounded border border-default bg-surface">
            Reviewed: {sessionReviewedCount}{sessionPacePerHour !== null ? ` (~${sessionPacePerHour}/hr)` : ''}
          </span>
        )}
        <button
          type="button"
          onClick={onToggleShortcutHelp}
          className="h-7 px-2.5 rounded border border-default bg-surface hover:bg-subtle text-xs font-medium transition-colors cursor-pointer"
        >
          Shortcuts (?)
        </button>
      </div>
    </div>
  );
}
