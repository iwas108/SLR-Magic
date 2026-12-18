'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { SceneModel } from '@/domain/visual/scene-model';
import {
  mountAnatomyScene,
  type CameraPreset,
  type HoveredSceneTarget,
  type InteractionMode,
  type MountedAnatomyScene,
  type PickTarget,
  type ProjectedLabelsFrame,
} from './three/scene-engine';
import { Anatomy2DFallback } from './Anatomy2DFallback';
import {
  ThreeHoverCallout,
  ThreeNavigationControls,
  ThreeProjectedLabelsOverlay,
  type LabelDensityMode,
} from './ThreeNavigationControls';
import { ThreeViewportToolbar } from './ThreeViewportToolbar';
import { formatDimensionLabel } from './visual-labels';
import type { AnatomySelection } from './visual-types';

export interface ThreeSceneRendererProps {
  readonly scene: SceneModel;
  readonly theme: 'light' | 'dark';
  readonly showIdealGhost: boolean;
  readonly onToggleIdealGhost: () => void;
  readonly pausePulse: boolean;
  readonly onTogglePausePulse: () => void;
  readonly onSwitchTo2D: () => void;
  readonly selectedTarget: AnatomySelection;
  readonly onSelect: (target: AnatomySelection) => void;
  readonly focusRequest?: { readonly target: PickTarget; readonly nonce: number } | null;
  readonly externalPresetRequest?: { readonly preset: CameraPreset; readonly nonce: number } | null;
  readonly compact?: boolean;
}

export default function ThreeSceneRenderer({
  scene,
  theme,
  showIdealGhost,
  onToggleIdealGhost,
  pausePulse,
  onTogglePausePulse,
  onSwitchTo2D,
  selectedTarget,
  onSelect,
  focusRequest = null,
  externalPresetRequest = null,
  compact = false,
}: ThreeSceneRendererProps): React.ReactElement {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef<MountedAnatomyScene | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [labelMode, setLabelMode] = useState<LabelDensityMode>('auto');
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('orbit');
  const [showBarriers, setShowBarriers] = useState(false);
  const [projectedFrame, setProjectedFrame] = useState<ProjectedLabelsFrame>({ labels: [], width: 640, height: 420 });
  const [hoveredTarget, setHoveredTarget] = useState<HoveredSceneTarget | null>(null);
  const latestOptionsRef = useRef({ showIdealGhost, showBarriers, pausePulse, selectedTarget });
  latestOptionsRef.current = { showIdealGhost, showBarriers, pausePulse, selectedTarget };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const mounted = mountAnatomyScene(el, {
      onSelect: (t) => onSelectRef.current(t),
      onHover: (h) => setHoveredTarget(h),
      onProjectedLabels: (frame) => setProjectedFrame(frame),
    });
    if (!mounted) {
      setWebglUnavailable(true);
      return;
    }
    mountedRef.current = mounted;
    setWebglUnavailable(false);
    return () => {
      mounted.dispose();
      mountedRef.current = null;
    };
  }, []);

  useEffect(() => {
    const opts = latestOptionsRef.current;
    mountedRef.current?.setScene(scene, {
      theme,
      showIdealGhost: opts.showIdealGhost,
      showBarriers: opts.showBarriers,
      pausePulse: opts.pausePulse,
      selectedTarget: opts.selectedTarget,
    });
  }, [scene, theme]);

  useEffect(() => {
    mountedRef.current?.setOptions({
      showIdealGhost,
      showBarriers,
      pausePulse,
      selectedTarget,
    });
  }, [showIdealGhost, showBarriers, pausePulse, selectedTarget]);

  useEffect(() => {
    mountedRef.current?.setInteractionMode(interactionMode);
  }, [interactionMode]);

  useEffect(() => {
    if (focusRequest) {
      mountedRef.current?.focusTarget(focusRequest.target);
    }
  }, [focusRequest]);

  useEffect(() => {
    if (externalPresetRequest) {
      mountedRef.current?.setCameraPreset(externalPresetRequest.preset);
    }
  }, [externalPresetRequest]);

  const handleCanvasKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const m = mountedRef.current;
    if (!m) return;
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { e.preventDefault(); m.panBy(-1, 0); }
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { e.preventDefault(); m.panBy(1, 0); }
    else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') { e.preventDefault(); m.panBy(0, 1); }
    else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') { e.preventDefault(); m.panBy(0, -1); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); m.zoomBy(0.8); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); m.zoomBy(1.25); }
    else if (e.key === 'r' || e.key === 'R' || e.key === '0') { e.preventDefault(); m.resetView(); }
  };

  if (webglUnavailable) {
    return (
      <Anatomy2DFallback
        scene={scene}
        selectedTarget={selectedTarget}
        onSelect={onSelect}
        webglNotice="WebGL is unavailable in this browser context; showing the accessible 2D anatomy diagram."
      />
    );
  }

  const barrierCount = scene.twinContext?.barriers.length ?? 0;

  return (
    <div className="flex-1 min-h-0 flex flex-col relative bg-canvas overflow-hidden">
      <ThreeViewportToolbar
        compact={compact}
        interactionMode={interactionMode}
        onInteractionModeChange={setInteractionMode}
        onPreset={(p) => mountedRef.current?.setCameraPreset(p)}
        labelMode={labelMode}
        onLabelModeChange={setLabelMode}
        barrierCount={barrierCount}
        showBarriers={showBarriers}
        onToggleBarriers={() => setShowBarriers((v) => !v)}
        showIdealGhost={showIdealGhost}
        onToggleIdealGhost={onToggleIdealGhost}
        pausePulse={pausePulse}
        onTogglePausePulse={onTogglePausePulse}
        onSwitchTo2D={onSwitchTo2D}
        onCapturePng={() => {
          const url = mountedRef.current?.capturePng();
          if (!url) return;
          const a = document.createElement('a');
          a.href = url;
          a.download = `${(scene.shortId || scene.recordId).replace(/[^a-zA-Z0-9_-]+/g, '_')}_3d.png`;
          a.click();
        }}
      />

      <div
        ref={viewportRef}
        className="flex-1 min-h-0 w-full relative overflow-hidden focus:outline-none focus:ring-1 focus:ring-[var(--accent-primary)]"
        tabIndex={0}
        onKeyDown={handleCanvasKeyDown}
        aria-label="Interactive 3D twin anatomy viewport. Use arrow keys to pan, plus and minus to zoom, R to reset."
      >
        <div
          ref={containerRef}
          role="region"
          aria-label="Interactive 3D twin anatomy"
          onPointerDown={() => viewportRef.current?.focus({ preventScroll: true })}
          className="w-full h-full relative"
          data-testid="anatomy-3d-canvas"
        />
        <div className="pointer-events-none absolute top-2 left-3 right-3 flex justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-secondary">
          <span className="px-2 py-0.5 rounded bg-surface/85 border border-default whitespace-nowrap">
            Part 1 · Physical asset
          </span>
          <span className="px-2 py-0.5 rounded bg-surface/85 border border-default whitespace-nowrap">
            Sync &amp; actuation bridge
          </span>
          <span className="px-2 py-0.5 rounded bg-surface/85 border border-default whitespace-nowrap">
            Part 2 · Digital twin
          </span>
        </div>
        <ThreeProjectedLabelsOverlay
          labels={projectedFrame.labels}
          densityMode={labelMode}
          containerWidth={projectedFrame.width}
          containerHeight={projectedFrame.height}
        />
        <ThreeHoverCallout
          hovered={hoveredTarget}
          containerWidth={projectedFrame.width}
          containerHeight={projectedFrame.height}
        />
        <ThreeNavigationControls
          interactionMode={interactionMode}
          onPan={(dx, dy) => mountedRef.current?.panBy(dx, dy)}
          onZoom={(f) => mountedRef.current?.zoomBy(f)}
          onReset={() => mountedRef.current?.resetView()}
        />
      </div>

      <div className="px-3 py-2 border-t border-default bg-surface flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Vital rings quick select">
          {scene.rings.map((ring) => {
            const active = selectedTarget?.kind === 'ring' && selectedTarget.id === ring.id;
            const badgeCls =
              ring.status === 'R'
                ? 'border-[var(--status-include-border)] bg-[var(--status-include-bg)] text-[var(--status-include-text)]'
                : ring.status === 'M'
                  ? 'border-[var(--status-review-border)] bg-[var(--status-review-bg)] text-[var(--status-review-text)]'
                  : 'border-default bg-canvas text-secondary';
            return (
              <button
                key={ring.id}
                type="button"
                data-testid={`vital-ring-${ring.dimension}`}
                aria-pressed={active}
                onClick={() => onSelect({ kind: 'ring', id: ring.id })}
                onDoubleClick={() => mountedRef.current?.focusTarget({ kind: 'ring', id: ring.id })}
                title="Click to inspect evidence; double-click to focus camera"
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border cursor-pointer ${badgeCls} ${active ? 'ring-2 ring-[var(--accent-primary)]' : ''}`}
              >
                <span>{formatDimensionLabel(ring.dimension)}</span>
                <span className="font-mono font-semibold">{ring.status}</span>
              </button>
            );
          })}
        </div>
        <span className="text-secondary">
          Loop pulse: <strong className="text-primary font-medium">{scene.pulse.verbatimLabel}</strong>
        </span>
      </div>
    </div>
  );
}
