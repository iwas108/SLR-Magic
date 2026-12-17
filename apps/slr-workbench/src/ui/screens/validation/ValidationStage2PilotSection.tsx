'use client';

import React, { useState } from 'react';
import type { UiStage2PilotEligibility } from '../../validation-types';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { StatusBadge } from '@/ui/primitives/StatusBadge';

export function ValidationStage2PilotSection(props: {
  readonly eligibility: UiStage2PilotEligibility | null | undefined;
  readonly busy: boolean;
  readonly onDrawPilot: (params: { seed?: string; overrideReason?: string }) => Promise<void>;
}): React.ReactElement {
  const [seed, setSeed] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [showMissing, setShowMissing] = useState(false);

  const el = props.eligibility;
  if (!el) return <></>;

  const needsOverride = el.includedWithPdfCount < 42;
  const canSubmit = (el.canDrawWithoutOverride || (needsOverride && overrideReason.trim().length > 0)) && !props.busy;

  return (
    <div className="border border-default rounded p-3 bg-surface flex flex-col gap-2.5 text-xs">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-primary">Stage 2 Pilot (82 records)</h3>
        <div className="flex items-center gap-2">
          {el.isDrawn && el.seed && (
            <span className="text-xs text-muted font-mono select-all" data-identifier="pilot-seed">
              Seed: <span className="text-primary font-medium">{el.seed}</span>
            </span>
          )}
          {el.isDrawn ? (
            <StatusBadge status="include" label="Pilot Drawn" />
          ) : (
            <StatusBadge status="neutral" label="Not Drawn" />
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 bg-subtle/40 p-2 rounded border border-default/50">
        <div>
          <span className="text-muted block">Reference Includes:</span>
          <span className={`font-semibold ${el.includedWithPdfCount < 42 ? 'text-status-review-text' : 'text-primary'}`}>
            {el.includedWithPdfCount} / {el.includedTotalCount || 42} with PDF
          </span>
        </div>
        <div>
          <span className="text-muted block">Reference Exclusions:</span>
          <span className="font-semibold text-primary">
            {el.excludedWithPdfCount} / {el.excludedTotalCount} with PDF
          </span>
        </div>
      </div>

      {el.missingIncludes.length > 0 && (
        <div className="flex flex-col gap-1 border border-amber-500/30 bg-amber-500/5 p-2 rounded">
          <div className="flex items-center justify-between">
            <span className="text-amber-700 dark:text-amber-300 font-medium">
              {el.missingIncludes.length} includes missing eligible PDF
            </span>
            <button
              type="button"
              onClick={() => setShowMissing(!showMissing)}
              className="text-xs underline text-secondary hover:text-primary cursor-pointer"
            >
              {showMissing ? 'Hide list' : 'View missing'}
            </button>
          </div>
          {showMissing && (
            <ul className="max-h-24 overflow-y-auto divide-y divide-default/30 font-mono text-xs text-muted">
              {el.missingIncludes.map((m) => (
                <li key={m.id} className="py-0.5 truncate" title={`${m.title} (${m.doi ?? 'no doi'})`}>
                  {m.id}: {m.title}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {el.exclusionStrata.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="font-medium text-muted">Exclusion strata (v1 code &rarr; with PDF / available):</span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 font-mono text-xs">
            {el.exclusionStrata.map((st) => (
              <div key={st.code} className="bg-subtle/30 px-1.5 py-0.5 rounded border border-default/40 flex justify-between">
                <span>{st.code}:</span>
                <span className="font-semibold text-primary">
                  {st.drawnCount !== undefined ? `${st.drawnCount} drawn / ` : ''}{st.withPdfCount}/{st.availableCount}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {el.isDrawn && el.strata && (
        <div className="flex flex-col gap-1 bg-subtle/20 p-2 rounded border border-default/40">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-primary">Drawn Pilot Strata:</span>
            {el.seed && (
              <span className="text-xs text-muted font-mono select-all">
                Seed: <span className="text-primary font-medium">{el.seed}</span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {el.strata.map((s) => (
              <span key={s.arm} className="bg-surface px-1.5 py-0.5 rounded border border-default">
                <strong>{s.arm}</strong>: {s.selectedCount} drawn (pop {s.populationCount})
              </span>
            ))}
          </div>
          {el.overrideReason && (
            <div className="mt-1 text-xs text-muted italic">
              Override reason: &ldquo;{el.overrideReason}&rdquo;
            </div>
          )}
        </div>
      )}

      {!el.isDrawn && (
        <div className="flex flex-col gap-2 pt-1 border-t border-default">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-0.5">
              <span className="text-muted">Seed</span>
              <Input
                type="text"
                placeholder="stage2-pilot-seed"
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                className="h-7 text-xs bg-surface"
              />
            </label>
            {needsOverride && (
              <label className="flex flex-col gap-0.5">
                <span className="text-muted text-amber-700 dark:text-amber-300 font-medium">Typed override reason</span>
                <Input
                  type="text"
                  placeholder="Reason for <42 includes..."
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  className="h-7 text-xs bg-surface border-amber-500/50"
                />
              </label>
            )}
          </div>
          <Button
            size="sm"
            disabled={!canSubmit}
            onClick={() => void props.onDrawPilot({ seed: seed || undefined, overrideReason: overrideReason || undefined })}
            className="w-full text-xs font-semibold h-7"
          >
            Draw Stage 2 Pilot
          </Button>
        </div>
      )}
    </div>
  );
}
