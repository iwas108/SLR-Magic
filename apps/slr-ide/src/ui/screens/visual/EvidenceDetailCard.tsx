'use client';

import React from 'react';
import { Crosshair } from 'lucide-react';
import type { SceneBadge, SceneLink, SceneNode } from '@/domain/visual/scene-builders';
import type { SceneModel } from '@/domain/visual/scene-model';
import type { EvidenceRef, SceneRing } from '@/domain/visual/scene-vitals';
import { useWorkbenchMode, WorkbenchLink } from '@/ui/lib/workbench-mode';
import type { PickTarget } from './three/scene-engine';
import {
  formatBadgeValue,
  formatBarrierLabel,
  formatDimensionLabel,
  formatDomainLabel,
  formatNodeKindLabel,
  formatSceneNodeLabel,
  formatStatusLabel,
  formatStyleLabel,
  formatVisualLabel,
} from './visual-labels';
import type { AnatomySelection } from './visual-types';

function parsePageHint(location?: string | null): number | null {
  if (!location) return null;
  const m = /\b(?:p\.?|page)\s*(\d+)\b/i.exec(location);
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

function EvidenceQuotes({
  items,
  recordId,
}: {
  readonly items: readonly EvidenceRef[];
  readonly recordId?: string;
}): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  if (items.length === 0) {
    return <p className="text-xs text-secondary">No verbatim quote recorded for this element.</p>;
  }
  return (
    <div className="space-y-2">
      {items.map((ev, idx) => {
        const pageHint = parsePageHint(ev.location);
        return (
          <blockquote key={`${ev.field}-${idx}`} className="rounded border border-default bg-subtle p-2.5 text-xs space-y-1">
            <p className="text-primary leading-relaxed">&ldquo;{ev.quote}&rdquo;</p>
            <footer className="text-secondary flex flex-wrap items-center justify-between gap-2">
              <span>
                Location: <span className="font-medium">{ev.location || 'Not specified'}</span>
              </span>
              {isReadOnly && recordId && ev.quote && (
                <WorkbenchLink
                  href={`/?screen=coding&record=${encodeURIComponent(recordId)}${pageHint ? `&page=${pageHint}` : ''}&quote=${encodeURIComponent(ev.quote)}`}
                  className="underline text-[var(--accent-primary)] hover:opacity-80"
                >
                  Verify in PDF
                </WorkbenchLink>
              )}
            </footer>
          </blockquote>
        );
      })}
    </div>
  );
}

export function EvidenceDetailCard({
  scene,
  selectedTarget,
  onFocusIn3D,
}: {
  readonly scene: SceneModel;
  readonly selectedTarget: AnatomySelection;
  readonly onFocusIn3D?: (target: PickTarget) => void;
}): React.ReactElement {
  const card = renderDetailBody(scene, selectedTarget);
  if (!selectedTarget) return card;
  return (
    <div className="space-y-1.5">
      {card}
      {onFocusIn3D && (
        <div className="flex justify-end">
          <button
            type="button"
            data-testid="anatomy-focus-3d-btn"
            onClick={() => onFocusIn3D(selectedTarget)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-default bg-surface text-xs text-primary hover:bg-subtle cursor-pointer"
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span>Focus in 3D</span>
          </button>
        </div>
      )}
    </div>
  );
}

function renderDetailBody(
  scene: SceneModel,
  selectedTarget: AnatomySelection
): React.ReactElement {
  if (!selectedTarget) {
    return (
      <div className="rounded border border-default bg-subtle p-3 text-xs text-secondary" data-testid="anatomy-evidence-detail">
        Select any element, connection, barrier, or vital ring to inspect coded values and verbatim quotes.
      </div>
    );
  }
  if (selectedTarget.kind === 'ring') {
    const ring: SceneRing | undefined = scene.rings.find((r) => r.id === selectedTarget.id);
    if (!ring) return <></>;
    return (
      <div className="rounded border border-default bg-canvas p-3 space-y-2.5" data-testid="anatomy-evidence-detail">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-primary">{formatDimensionLabel(ring.dimension)}</span>
          <span className="text-xs font-medium text-secondary">{formatStatusLabel(ring.status)}</span>
        </div>
        {ring.values.length === 0 ? (
          <p className="text-xs text-secondary">Not reported in this study.</p>
        ) : (
          <div className="space-y-2">
            {ring.values.map((v, i) => (
              <div key={i} className="rounded border border-default bg-surface p-2 space-y-1.5 text-xs">
                <div className="font-medium text-primary">
                  {v.value} {v.unit} {v.statistic ? `(${formatVisualLabel(v.statistic)})` : ''}
                </div>
                <div className="text-secondary">
                  {v.rmn === 'R' ? 'Reported (R)' : 'Mentioned (M)'}
                  {v.scope ? ` · ${formatVisualLabel(v.scope)}` : ''}
                  {v.measuredOn ? ` · ${formatVisualLabel(v.measuredOn)}` : ''}
                  {v.phase ? ` · ${formatVisualLabel(v.phase)}` : ''}
                </div>
                {v.reasons.length > 0 && (
                  <div className="text-secondary">
                    Reason: {v.reasons.map((r) => formatVisualLabel(r)).join(', ')}
                  </div>
                )}
                <EvidenceQuotes items={[v.evidence]} recordId={scene.recordId} />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
  if (selectedTarget.kind === 'node') {
    const node: SceneNode | undefined = scene.nodes.find((n) => n.id === selectedTarget.id);
    if (!node) return <></>;
    return (
      <div className="rounded border border-default bg-canvas p-3 space-y-2" data-testid="anatomy-evidence-detail">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-primary" data-identifier>{formatSceneNodeLabel(node)}</span>
          <span className="text-xs text-secondary">{formatNodeKindLabel(node.kind)}</span>
        </div>
        <div className="text-xs text-secondary">
          {formatVisualLabel(node.zone)} · {formatStatusLabel(node.status)} · {formatStyleLabel(node.style)}
          {node.role ? ` · ${formatVisualLabel(node.role)}` : ''}
        </div>
        {node.specVerbatim && <div className="text-xs text-primary">Spec: <span className="font-mono">{node.specVerbatim}</span></div>}
        {node.costVerbatim && <div className="text-xs text-primary">Cost: <span className="font-mono">{node.costVerbatim}</span></div>}
        {node.modelHost && <div className="text-xs text-secondary">Coded host: <span className="font-medium text-primary">{formatVisualLabel(node.modelHost)}</span></div>}
        {node.accuracyReporting && (
          <div className="text-xs text-secondary">
            Accuracy: <span className="font-medium text-primary">{formatVisualLabel(node.accuracyReporting)}</span>
            {node.accuracyMetricVerbatim && node.accuracyMetricVerbatim !== 'NR' ? ` (${node.accuracyMetricVerbatim})` : ''}
          </div>
        )}
        {node.domainLabels && node.domainLabels.length > 0 && (
          <div className="text-xs text-secondary">Domains: {node.domainLabels.map((d) => formatDomainLabel(d)).join(', ')}</div>
        )}
        <EvidenceQuotes items={node.evidence} recordId={scene.recordId} />
      </div>
    );
  }
  if (selectedTarget.kind === 'link') {
    const link: SceneLink | undefined = scene.links.find((l) => l.id === selectedTarget.id);
    if (!link) return <></>;
    return (
      <div className="rounded border border-default bg-canvas p-3 space-y-2" data-testid="anatomy-evidence-detail">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-primary">{formatVisualLabel(link.kind)}</span>
          <span className="text-xs text-secondary">{formatStatusLabel(link.status)}</span>
        </div>
        {link.label && <div className="text-xs text-primary" data-identifier>{link.label}</div>}
        {link.protocolLayers && link.protocolLayers.length > 0 && (
          <div className="space-y-1 text-xs">
            {link.protocolLayers.map((pl) => (
              <div key={pl.layer} className="text-secondary">
                <span className="font-medium text-primary">{formatVisualLabel(pl.layer)}</span>: {pl.names.join(', ')}
              </div>
            ))}
          </div>
        )}
        {link.controlParadigm && (
          <div className="text-xs text-secondary">Control law: <span className="font-medium text-primary">{formatVisualLabel(link.controlParadigm)}</span></div>
        )}
        <EvidenceQuotes items={link.evidence} recordId={scene.recordId} />
      </div>
    );
  }
  if (selectedTarget.kind === 'barrier') {
    const barrier = scene.twinContext?.barriers.find((b) => b.id === selectedTarget.id);
    if (!barrier) return <></>;
    return (
      <div className="rounded border border-default bg-canvas p-3 space-y-2" data-testid="anatomy-evidence-detail">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-primary">{formatBarrierLabel(barrier.code)}</span>
          <span className="text-xs text-secondary">Deployment barrier</span>
        </div>
        <div className="text-xs text-secondary">Zone: {formatVisualLabel(barrier.zone)}</div>
        <EvidenceQuotes items={barrier.evidence} recordId={scene.recordId} />
      </div>
    );
  }
  if (selectedTarget.kind === 'context') {
    const ctx = scene.twinContext;
    if (!ctx) return <></>;
    const title = selectedTarget.id === 'optimisation'
      ? 'Edge optimisation'
      : selectedTarget.id === 'core_triad'
        ? 'Core triad reported (R)'
        : 'Asset nature';
    const body = selectedTarget.id === 'optimisation'
      ? ctx.optimisation.map((o) => formatVisualLabel(o)).join(', ')
      : selectedTarget.id === 'core_triad'
        ? 'Latency, Memory, and Energy dimensions all have target runtime measurements reported (R).'
        : ctx.assetNatures.map((n) => formatVisualLabel(n)).join(', ');
    return (
      <div className="rounded border border-default bg-canvas p-3 space-y-1.5" data-testid="anatomy-evidence-detail">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-primary">{title}</span>
          <span className="text-xs text-secondary">Context marker</span>
        </div>
        <div className="text-xs text-primary">{body}</div>
      </div>
    );
  }
  const badge: SceneBadge | undefined = scene.badges.find((b) => b.id === selectedTarget.id);
  if (!badge) {
    if (selectedTarget.id === 'badge-control_paradigm' && scene.twinContext?.controlParadigm && scene.twinContext.controlParadigm !== 'NA') {
      const status = scene.twinContext.controlParadigm === 'NR' ? 'N' : 'R';
      return (
        <div className="rounded border border-default bg-canvas p-3 space-y-2" data-testid="anatomy-evidence-detail">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-primary">{formatVisualLabel('control_paradigm')}</span>
            <span className="text-xs text-secondary">{formatStatusLabel(status)}</span>
          </div>
          <div className="text-xs text-primary" data-identifier>
            {formatBadgeValue('control_paradigm', scene.twinContext.controlParadigm, status)}
          </div>
        </div>
      );
    }
    return <></>;
  }
  return (
    <div className="rounded border border-default bg-canvas p-3 space-y-2" data-testid="anatomy-evidence-detail">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-primary">{formatVisualLabel(badge.field)}</span>
        <span className="text-xs text-secondary">{formatStatusLabel(badge.status)}</span>
      </div>
      <div className="text-xs text-primary" data-identifier>{formatBadgeValue(badge.field, badge.value, badge.status)}</div>
      <EvidenceQuotes items={badge.evidence} recordId={scene.recordId} />
    </div>
  );
}
