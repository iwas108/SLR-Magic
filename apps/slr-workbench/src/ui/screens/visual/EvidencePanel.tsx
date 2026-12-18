'use client';

import React from 'react';
import type { SceneModel } from '@/domain/visual/scene-model';
import { Button } from '@/ui/components/Button';
import { WorkbenchLink } from '@/ui/lib/workbench-mode';
import { EvidenceDetailCard } from './EvidenceDetailCard';
import {
  formatBadgeValue,
  formatBarrierLabel,
  formatCoderLabel,
  formatPartLabel,
  formatVisualLabel,
} from './visual-labels';
import type { PickTarget } from './three/scene-engine';
import type { AnatomySelection } from './visual-types';

export interface EvidencePanelProps {
  readonly scene: SceneModel;
  readonly selectedTarget: AnatomySelection;
  readonly onSelect: (target: AnatomySelection) => void;
  readonly onFocusIn3D?: (target: PickTarget) => void;
  readonly onPinCompare?: (recordId: string) => void;
}

export function EvidencePanel({ scene, selectedTarget, onSelect, onFocusIn3D, onPinCompare }: EvidencePanelProps): React.ReactElement {
  const ctx = scene.twinContext;
  const zoneGroups = [
    { id: 'physical', title: 'Part 1 · Physical asset' },
    { id: 'bridge', title: 'Sync & actuation bridge' },
    { id: 'digital_edge', title: 'Part 2 · Digital twin' },
  ] as const;

  return (
    <aside aria-label="Study evidence and completeness" className="h-full bg-surface overflow-y-auto p-4 space-y-4">
      <div className="space-y-1.5 border-b border-default pb-3">
        <div className="flex items-center justify-between gap-2 text-xs text-secondary">
          <span className="font-mono" data-identifier>{scene.citationKey}</span>
          <span>{scene.year ?? 'Year not reported'} · {formatCoderLabel(scene.coderType)}</span>
        </div>
        <h2 className="text-sm font-semibold text-primary leading-snug">{scene.title}</h2>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-secondary">
          <span>
            Template: <span className="font-mono" data-identifier>{scene.templateFileName}</span> (
            <span className="font-mono" data-identifier>{scene.templateSha256.slice(0, 8)}</span>)
          </span>
          <div className="flex items-center gap-1.5">
            {onPinCompare && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="anatomy-pin-compare-btn"
                className="h-6 px-2 text-xs"
                onClick={() => onPinCompare(scene.recordId)}
              >
                Pin to compare
              </Button>
            )}
            <Button asChild size="sm" variant="outline" className="h-6 px-2 text-xs">
              <WorkbenchLink href={`/?screen=journey&bucket=s4_coded&record=${encodeURIComponent(scene.recordId)}`}>
                Inspect full journey
              </WorkbenchLink>
            </Button>
          </div>
        </div>
        {scene.provenanceSummary && (
          <div
            data-testid="anatomy-provenance-ribbon"
            className="flex flex-wrap items-center gap-1 pt-1 text-xs"
          >
            <span className="px-1.5 py-0.5 rounded border border-default bg-subtle text-secondary">
              S0: {scene.provenanceSummary.sourceDbs.join(', ') || formatVisualLabel(scene.provenanceSummary.searchArm)}
            </span>
            <span className="px-1.5 py-0.5 rounded border border-default bg-subtle text-secondary">
              S1: {scene.provenanceSummary.stage1Decision ?? '—'} ({formatVisualLabel(scene.provenanceSummary.stage1Actor)})
            </span>
            <span className="px-1.5 py-0.5 rounded border border-default bg-subtle text-secondary">
              FT: {scene.provenanceSummary.fulltextState}
            </span>
            <span className="px-1.5 py-0.5 rounded border border-default bg-subtle text-secondary">
              S2: {scene.provenanceSummary.stage2Decision ?? '—'}
            </span>
            <span className="px-1.5 py-0.5 rounded border border-default bg-subtle text-secondary">
              S3: {scene.provenanceSummary.qaTotal !== null ? `${scene.provenanceSummary.qaTotal}${scene.qaMaxTotal ? `/${scene.qaMaxTotal}` : ''}` : '—'}
              {scene.provenanceSummary.qaBand ? ` (${formatVisualLabel(scene.provenanceSummary.qaBand)})` : ''}
            </span>
            <span className="px-1.5 py-0.5 rounded border border-default bg-subtle text-secondary">
              S4: {formatVisualLabel(scene.provenanceSummary.codingStatus)} · {formatCoderLabel(scene.coderType)}
            </span>
          </div>
        )}
        <div className="flex flex-wrap gap-1.5 pt-1 text-xs">
          {(typeof scene.qaTotal === 'number' || scene.qaBand) && (
            <WorkbenchLink
              href={`/?screen=journey&record=${encodeURIComponent(scene.recordId)}&focus=stage3`}
              title="Inspect Stage 3 Quality Appraisal proof in Record Journey"
              className="px-1.5 py-0.5 rounded border border-default bg-subtle text-primary font-medium hover:border-[var(--accent-primary)] transition-colors"
              data-testid="anatomy-qa-score-pill"
            >
              QA: {typeof scene.qaTotal === 'number' ? `${scene.qaTotal}/8` : '—'}{scene.qaBand ? ` · ${formatVisualLabel(scene.qaBand)}` : ''}
            </WorkbenchLink>
          )}
          {ctx && (
            <span className={`px-1.5 py-0.5 rounded border ${ctx.coreTriadR ? 'border-[var(--status-include-border)] bg-[var(--status-include-bg)] text-[var(--status-include-text)]' : 'border-default bg-canvas text-secondary'}`}>
              Core triad R: {ctx.coreTriadR ? 'Yes' : 'No'}
            </span>
          )}
          {ctx?.accuracyOffTargetAfterOptimisation && (
            <span className="px-1.5 py-0.5 rounded border border-[var(--status-review-border)] bg-[var(--status-review-bg)] text-[var(--status-review-text)]">
              Accuracy off-target after opt
            </span>
          )}
        </div>
      </div>

      <EvidenceDetailCard scene={scene} selectedTarget={selectedTarget} onFocusIn3D={onFocusIn3D} />

      {zoneGroups.map((zg) => {
        const badges = scene.badges.filter((b) => b.zone === zg.id);
        if (badges.length === 0) return null;
        return (
          <div key={zg.id} className="space-y-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-secondary">{zg.title}</h3>
            <div className="flex flex-wrap gap-1.5">
              {badges.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onSelect({ kind: 'badge', id: b.id })}
                  className={`px-2 py-1 rounded border text-xs cursor-pointer ${
                    b.status === 'N' ? 'border-dashed border-default text-secondary bg-canvas' : 'border-default bg-subtle text-primary'
                  }`}
                >
                  <span>{formatVisualLabel(b.field)}: </span>
                  <span className="font-medium" data-identifier>{formatBadgeValue(b.field, b.value, b.status)}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}

      {ctx && (ctx.optimisation.length > 0 || ctx.resourceBudgets.length > 0 || ctx.barriers.length > 0 || ctx.footprintItems.length > 0) && (
        <div className="space-y-2 border-t border-default pt-3 text-xs">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-secondary">Optimisation, budgets &amp; barriers</h3>
          {ctx.optimisation.length > 0 && (
            <div className="text-secondary">Optimisation: <span className="text-primary">{ctx.optimisation.map((o) => formatVisualLabel(o)).join(', ')}</span></div>
          )}
          {ctx.resourceBudgets.length > 0 && (
            <div className="text-secondary">Budgets: <span className="text-primary">{ctx.resourceBudgets.map((b) => `${b.resource} ${b.limitValue} ${b.unit}`.trim()).join('; ')}</span></div>
          )}
          {ctx.footprintItems.length > 0 && (
            <div className="text-secondary">Footprint: <span className="text-primary">{ctx.footprintItems.map((f) => `${formatVisualLabel(f.kind)}${f.value ? ` ${f.value} ${f.unit}` : ''}${f.deviceRef && f.deviceRef !== 'NR' ? ` (${f.deviceRef})` : ''}`).join('; ')}</span></div>
          )}
          {ctx.barriers.length > 0 && (
            <div className="text-secondary">Barriers: <span className="text-primary">{ctx.barriers.map((b) => formatBarrierLabel(b.code)).join(', ')}</span></div>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-secondary">Ideal body parts</h3>
        <ul className="divide-y divide-[var(--border-default)] border border-default rounded text-xs">
          {scene.completeness.map((c) => (
            <li key={c.part} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
              <span className="text-primary">{formatPartLabel(c.part)}</span>
              <span className={c.status === 'R' ? 'text-[var(--status-include-text)] font-medium' : 'text-secondary'}>{c.statusText}</span>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
