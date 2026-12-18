'use client';

import React from 'react';
import { Move, Rotate3d } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import type { CameraPreset, InteractionMode } from './three/scene-engine';
import type { LabelDensityMode } from './ThreeNavigationControls';

const PRESET_BUTTONS: ReadonlyArray<{ readonly id: CameraPreset; readonly label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'physical', label: 'Physical asset' },
  { id: 'bridge', label: 'Sync bridge' },
  { id: 'digital', label: 'Digital twin' },
  { id: 'top', label: 'Top view' },
];

export interface ThreeViewportToolbarProps {
  readonly compact?: boolean;
  readonly interactionMode: InteractionMode;
  readonly onInteractionModeChange: (mode: InteractionMode) => void;
  readonly onPreset: (preset: CameraPreset) => void;
  readonly labelMode: LabelDensityMode;
  readonly onLabelModeChange: (mode: LabelDensityMode) => void;
  readonly barrierCount: number;
  readonly showBarriers: boolean;
  readonly onToggleBarriers: () => void;
  readonly showIdealGhost: boolean;
  readonly onToggleIdealGhost: () => void;
  readonly pausePulse: boolean;
  readonly onTogglePausePulse: () => void;
  readonly onSwitchTo2D: () => void;
  readonly onCapturePng?: () => void;
}

export function ThreeViewportToolbar({
  compact = false,
  interactionMode,
  onInteractionModeChange,
  onPreset,
  labelMode,
  onLabelModeChange,
  barrierCount,
  showBarriers,
  onToggleBarriers,
  showIdealGhost,
  onToggleIdealGhost,
  pausePulse,
  onTogglePausePulse,
  onSwitchTo2D,
  onCapturePng,
}: ThreeViewportToolbarProps): React.ReactElement {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-default bg-surface text-xs shrink-0">
      <div className="flex flex-wrap items-center gap-1.5">
        {!compact && PRESET_BUTTONS.map((preset) => (
          <Button
            key={preset.id}
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => onPreset(preset.id)}
          >
            {preset.label}
          </Button>
        ))}
        <div className="inline-flex rounded border border-default overflow-hidden ml-1" role="group" aria-label="3D navigation mode">
          <button
            type="button"
            data-testid="anatomy-orbit-mode-btn"
            aria-pressed={interactionMode === 'orbit'}
            onClick={() => onInteractionModeChange('orbit')}
            className={`h-7 px-2 inline-flex items-center gap-1 cursor-pointer ${
              interactionMode === 'orbit'
                ? 'bg-accent text-accent-contrast font-medium'
                : 'bg-surface text-secondary hover:bg-subtle'
            }`}
            title="Left-drag to rotate/orbit (right-drag still pans)"
          >
            <Rotate3d className="h-3.5 w-3.5" />
            <span>Orbit</span>
          </button>
          <button
            type="button"
            data-testid="anatomy-pan-mode-btn"
            aria-pressed={interactionMode === 'pan'}
            onClick={() => onInteractionModeChange('pan')}
            className={`h-7 px-2 inline-flex items-center gap-1 cursor-pointer border-l border-default ${
              interactionMode === 'pan'
                ? 'bg-accent text-accent-contrast font-medium'
                : 'bg-surface text-secondary hover:bg-subtle'
            }`}
            title="Left-drag to pan the 3D scene"
          >
            <Move className="h-3.5 w-3.5" />
            <span>Pan</span>
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1 text-secondary">
          <span>Labels:</span>
          <select
            aria-label="Component label mode"
            data-testid="anatomy-label-mode-select"
            value={labelMode}
            onChange={(e) => onLabelModeChange(e.target.value as LabelDensityMode)}
            className="h-7 px-1.5 rounded border border-default bg-canvas text-primary text-xs cursor-pointer"
          >
            <option value="auto">Smart (zoom)</option>
            <option value="all">All components</option>
            <option value="off">Off</option>
          </select>
        </label>
        {!compact && barrierCount > 0 && (
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-secondary">
            <input type="checkbox" checked={showBarriers} onChange={onToggleBarriers} />
            <span>Barriers ({barrierCount})</span>
          </label>
        )}
        {!compact && (
          <>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-secondary">
              <input type="checkbox" checked={showIdealGhost} onChange={onToggleIdealGhost} />
              <span>Ideal body overlay</span>
            </label>
            <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={onTogglePausePulse}>
              {pausePulse ? 'Resume pulse' : 'Pause pulse'}
            </Button>
            <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={onSwitchTo2D}>
              2D diagram
            </Button>
            {onCapturePng && (
              <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={onCapturePng}>
                Snapshot PNG
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
