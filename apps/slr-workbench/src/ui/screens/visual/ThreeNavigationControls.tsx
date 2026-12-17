'use client';

import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatVisualLabel } from './visual-labels';
import type { HoveredSceneTarget, InteractionMode, ProjectedSceneLabel } from './three/scene-engine';
import { layoutProjectedLabels } from './three/scene-navigation';

export type LabelDensityMode = 'auto' | 'all' | 'off';

export function ThreeProjectedLabelsOverlay({
  labels,
  densityMode,
  containerWidth,
  containerHeight,
}: {
  readonly labels: readonly ProjectedSceneLabel[];
  readonly densityMode: LabelDensityMode;
  readonly containerWidth: number;
  readonly containerHeight: number;
}): React.ReactElement | null {
  const placed = layoutProjectedLabels({
    labels,
    densityMode,
    width: containerWidth,
    height: containerHeight,
  });
  if (placed.length === 0) return null;

  return (
    <>
      {placed.map(({ label: lbl, x, y, opacity, scale }) => {
        if (lbl.tier === 'primary') {
          return (
            <div
              key={lbl.id}
              data-testid={`scene-label-${lbl.id}`}
              style={{ transform: `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)` }}
              className="pointer-events-none absolute top-0 left-0 px-1.5 py-0.5 rounded bg-surface/92 border border-default text-xs font-medium text-primary shadow-sm whitespace-nowrap max-w-[210px] truncate"
            >
              {lbl.text}
            </div>
          );
        }

        return (
          <div
            key={lbl.id}
            data-testid={`scene-detail-label-${lbl.id}`}
            style={{
              transform: `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%) scale(${scale.toFixed(2)})`,
              opacity,
            }}
            className="pointer-events-none absolute top-0 left-0 px-1.5 py-0.5 rounded bg-surface/88 border border-default text-xs leading-tight text-primary shadow-xs whitespace-nowrap max-w-[190px] truncate"
          >
            <span>{lbl.text}</span>
            {lbl.subtext && (
              <span className="ml-1 text-secondary font-normal">· {lbl.subtext}</span>
            )}
          </div>
        );
      })}
    </>
  );
}

export function ThreeHoverCallout({
  hovered,
  containerWidth,
  containerHeight,
}: {
  readonly hovered: HoveredSceneTarget | null;
  readonly containerWidth: number;
  readonly containerHeight: number;
}): React.ReactElement | null {
  if (!hovered) return null;
  const maxW = Math.max(containerWidth, 264);
  const maxH = Math.max(containerHeight, 240);
  const left = Math.max(12, Math.min(hovered.x + 14, maxW - 252));
  const top = Math.max(36, Math.min(hovered.y - 12, maxH - 128));

  return (
    <div
      data-testid="anatomy-hover-tooltip"
      role="status"
      style={{ transform: `translate(${Math.round(left)}px, ${Math.round(top)}px)` }}
      className="pointer-events-none absolute top-0 left-0 z-20 w-60 rounded border border-strong bg-surface/96 px-2.5 py-1.5 shadow-md text-xs space-y-0.5"
    >
      <div className="font-semibold text-primary leading-snug line-clamp-2 break-words">{hovered.meta.title}</div>
      <div className="text-xs text-secondary truncate">
        {hovered.meta.category} · {formatVisualLabel(hovered.meta.zone)}
      </div>
      <div className="text-xs text-primary/90 leading-snug line-clamp-2 break-words">{hovered.meta.summary}</div>
      <div className="text-xs text-secondary">Click to inspect evidence</div>
    </div>
  );
}

export function ThreeNavigationControls({
  interactionMode,
  onPan,
  onZoom,
  onReset,
}: {
  readonly interactionMode: InteractionMode;
  readonly onPan: (dx: number, dy: number) => void;
  readonly onZoom: (factor: number) => void;
  readonly onReset: () => void;
}): React.ReactElement {
  const btnCls =
    'h-6 w-6 flex items-center justify-center rounded border border-default bg-surface/92 text-primary hover:bg-subtle cursor-pointer transition-colors';

  return (
    <>
      <div className="pointer-events-none absolute bottom-2 left-3 hidden sm:block">
        <span className="px-2 py-0.5 rounded bg-surface/85 border border-default text-xs text-secondary">
          {interactionMode === 'pan'
            ? 'Drag: pan · Right-drag: orbit · Scroll: zoom · Hover component for details'
            : 'Drag: orbit · Right-drag / Pan mode / Arrows: pan · Scroll: zoom · Hover for details'}
        </span>
      </div>

      <div
        className="absolute bottom-2 right-3 z-10 flex items-end gap-1.5"
        role="group"
        aria-label="3D view pan and zoom controls"
        data-testid="anatomy-3d-nav-pad"
      >
        <div className="grid grid-cols-3 gap-0.5 p-1 rounded border border-default bg-surface/88 shadow-sm">
          <div />
          <button type="button" aria-label="Pan view up" title="Pan up (Up arrow)" className={btnCls} onClick={() => onPan(0, 1)}>
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <div />
          <button type="button" aria-label="Pan view left" title="Pan left (Left arrow)" className={btnCls} onClick={() => onPan(-1, 0)}>
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button type="button" aria-label="Reset 3D view" title="Reset view (R)" className={btnCls} onClick={onReset}>
            <RotateCcw className="h-3 w-3" />
          </button>
          <button type="button" aria-label="Pan view right" title="Pan right (Right arrow)" className={btnCls} onClick={() => onPan(1, 0)}>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <div />
          <button type="button" aria-label="Pan view down" title="Pan down (Down arrow)" className={btnCls} onClick={() => onPan(0, -1)}>
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <div />
        </div>

        <div className="flex flex-col gap-0.5 p-1 rounded border border-default bg-surface/88 shadow-sm">
          <button type="button" aria-label="Zoom in 3D view" title="Zoom in (+)" className={btnCls} onClick={() => onZoom(0.8)}>
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button type="button" aria-label="Zoom out 3D view" title="Zoom out (-)" className={btnCls} onClick={() => onZoom(1.25)}>
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </>
  );
}
