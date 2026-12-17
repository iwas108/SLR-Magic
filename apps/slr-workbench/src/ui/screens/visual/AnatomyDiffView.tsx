'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { ArrowLeftRight } from 'lucide-react';
import { computeStudyAnatomyDiff } from '@/domain/visual/scene-diff';
import type { SceneModel } from '@/domain/visual/scene-model';
import { Button } from '@/ui/components/Button';
import { Anatomy2DFallback } from './Anatomy2DFallback';
import { AnatomyDiffEvidenceTable } from './AnatomyDiffEvidenceTable';
import type { CameraPreset } from './three/scene-engine';
import type { AnatomySelection } from './visual-types';

const ThreeSceneRenderer = dynamic(() => import('./ThreeSceneRenderer'), { ssr: false });

const COMPARE_PRESETS: ReadonlyArray<{ readonly id: CameraPreset; readonly label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'physical', label: 'Physical asset' },
  { id: 'bridge', label: 'Sync bridge' },
  { id: 'digital', label: 'Digital twin' },
  { id: 'top', label: 'Top view' },
];

export interface AnatomyDiffViewProps {
  readonly scenes: readonly SceneModel[];
  readonly leftRecordId: string | null;
  readonly rightRecordId: string | null;
  readonly onChangeLeft: (id: string) => void;
  readonly onChangeRight: (id: string) => void;
  readonly onSwap: () => void;
  readonly theme: 'light' | 'dark';
  readonly showIdealGhost: boolean;
  readonly onToggleIdealGhost: () => void;
  readonly pausePulse: boolean;
  readonly onTogglePausePulse: () => void;
}

export function AnatomyDiffView({
  scenes,
  leftRecordId,
  rightRecordId,
  onChangeLeft,
  onChangeRight,
  onSwap,
  theme,
  showIdealGhost,
  onToggleIdealGhost,
  pausePulse,
  onTogglePausePulse,
}: AnatomyDiffViewProps): React.ReactElement {
  const [stageMode, setStageMode] = useState<'3d' | '2d'>('3d');
  const [showDiffsOnly, setShowDiffsOnly] = useState(false);
  const [leftTarget, setLeftTarget] = useState<AnatomySelection>(null);
  const [rightTarget, setRightTarget] = useState<AnatomySelection>(null);
  const [presetReq, setPresetReq] = useState<{ readonly preset: CameraPreset; readonly nonce: number } | null>(null);

  const leftScene = useMemo(
    () => scenes.find((s) => s.recordId === leftRecordId) ?? scenes[0] ?? null,
    [scenes, leftRecordId]
  );
  const rightScene = useMemo(
    () => scenes.find((s) => s.recordId === rightRecordId) ?? scenes.find((s) => s.recordId !== leftScene?.recordId) ?? leftScene,
    [scenes, rightRecordId, leftScene]
  );

  const diff = useMemo(
    () => (leftScene && rightScene ? computeStudyAnatomyDiff(leftScene, rightScene) : null),
    [leftScene, rightScene]
  );

  if (!leftScene || !rightScene || !diff) {
    return (
      <div className="p-6 text-xs text-secondary">
        At least one coded study is required to compare architectures.
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4" data-testid="anatomy-compare-view">
      <div className="rounded border border-default bg-surface p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-secondary">
            <span>Study A:</span>
            <select
              aria-label="Compare Study A"
              data-testid="anatomy-diff-left-select"
              value={leftScene.recordId}
              onChange={(e) => { onChangeLeft(e.target.value); setLeftTarget(null); }}
              className="h-7 px-2 rounded border border-default bg-canvas text-primary max-w-[220px] cursor-pointer"
            >
              {scenes.map((s) => (
                <option key={s.recordId} value={s.recordId}>{s.citationKey} · {s.title.slice(0, 32)}</option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="anatomy-diff-swap-btn"
            onClick={onSwap}
            className="h-7 px-2 text-xs gap-1"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span>Swap A ↔ B</span>
          </Button>
          <label className="inline-flex items-center gap-1.5 text-secondary">
            <span>Study B:</span>
            <select
              aria-label="Compare Study B"
              data-testid="anatomy-diff-right-select"
              value={rightScene.recordId}
              onChange={(e) => { onChangeRight(e.target.value); setRightTarget(null); }}
              className="h-7 px-2 rounded border border-default bg-canvas text-primary max-w-[220px] cursor-pointer"
            >
              {scenes.map((s) => (
                <option key={s.recordId} value={s.recordId}>{s.citationKey} · {s.title.slice(0, 32)}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {stageMode === '3d' && COMPARE_PRESETS.map((p) => (
            <Button
              key={p.id}
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => setPresetReq((prev) => ({ preset: p.id, nonce: (prev?.nonce ?? 0) + 1 }))}
            >
              {p.label}
            </Button>
          ))}
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-secondary">
            <input type="checkbox" checked={showDiffsOnly} onChange={() => setShowDiffsOnly((v) => !v)} />
            <span>Differences only</span>
          </label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setStageMode((m) => (m === '3d' ? '2d' : '3d'))}
          >
            {stageMode === '3d' ? 'Dual 2D' : 'Dual 3D'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {[
          { key: 'A', scene: leftScene, target: leftTarget, setTarget: setLeftTarget },
          { key: 'B', scene: rightScene, target: rightTarget, setTarget: setRightTarget },
        ].map((pane) => (
          <div key={pane.key} className="rounded border border-default bg-surface flex flex-col h-[360px] overflow-hidden">
            <div className="px-3 py-1.5 border-b border-default bg-subtle flex items-center justify-between gap-2 text-xs shrink-0">
              <span className="font-semibold text-primary truncate">
                Study {pane.key} · <span className="font-mono" data-identifier>{pane.scene.citationKey}</span>
              </span>
              <span className="text-secondary shrink-0">
                QA {typeof pane.scene.qaTotal === 'number' ? `${pane.scene.qaTotal}/8` : '—'}
              </span>
            </div>
            {stageMode === '3d' ? (
              <ThreeSceneRenderer
                compact
                scene={pane.scene}
                theme={theme}
                showIdealGhost={showIdealGhost}
                onToggleIdealGhost={onToggleIdealGhost}
                pausePulse={pausePulse}
                onTogglePausePulse={onTogglePausePulse}
                onSwitchTo2D={() => setStageMode('2d')}
                selectedTarget={pane.target}
                onSelect={pane.setTarget}
                externalPresetRequest={presetReq}
              />
            ) : (
              <Anatomy2DFallback scene={pane.scene} selectedTarget={pane.target} onSelect={pane.setTarget} />
            )}
          </div>
        ))}
      </div>

      <AnatomyDiffEvidenceTable diff={diff} showDiffsOnly={showDiffsOnly} />
    </div>
  );
}
