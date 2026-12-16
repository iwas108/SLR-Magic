'use client';

import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { IndependentCoreCheckState } from '@/domain/validation/independent-core-check';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { formatEnumLabel } from '@/ui/lib/enum-labels';

export function ValidationIndependentCoreSampleList({
  check,
}: {
  readonly check: IndependentCoreCheckState;
}): React.ReactElement {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
      <div className="p-3 rounded border border-default bg-subtle space-y-1.5">
        <div className="font-semibold text-primary">
          Drawn sample ({check.activeCount} active
          {check.withdrawnCount > 0 ? ` · ${check.withdrawnCount} withdrawn` : ''})
        </div>
        {check.members.map((m) => {
          const isWithdrawn = m.drawStatus === 'WITHDRAWN_INELIGIBLE';
          return (
            <div
              key={`${m.sampleOrder}-${m.recordId}`}
              className="flex flex-col gap-1 py-1.5 border-b border-default/50 last:border-b-0"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono text-muted mr-1.5">
                    #{m.sampleOrder} ({m.shortId})
                  </span>
                  <span className={isWithdrawn ? 'text-muted line-through' : 'text-primary'}>
                    {m.title}
                  </span>
                  {m.replacesSampleOrder !== null && (
                    <span
                      className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-surface border border-default text-secondary"
                      data-testid={`replacement-label-${m.recordId}`}
                    >
                      replacement for #{m.replacesSampleOrder}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {isWithdrawn ? (
                    <StatusBadge
                      status="exclude"
                      label={formatEnumLabel('WITHDRAWN_INELIGIBLE')}
                    />
                  ) : (
                    <>
                      {!m.isCurrentStage2Include && (
                        <StatusBadge status="needs_review" label="Ineligible (Stage 2)" />
                      )}
                      <StatusBadge
                        status={m.hasBlindHumanCoding ? 'include' : 'needs_review'}
                        label={m.hasBlindHumanCoding ? 'Blind coded' : 'Pending'}
                      />
                      <a
                        href={`/?screen=coding&filter=INDEPENDENT_CORE&record=${m.recordId}`}
                        className="inline-flex items-center gap-1 text-accent hover:underline font-medium"
                      >
                        Code blind <ExternalLink className="h-3 w-3" />
                      </a>
                    </>
                  )}
                </div>
              </div>
              {isWithdrawn && (
                <div className="text-xs text-muted pl-4">
                  {m.withdrawnReason ?? 'No longer a current Stage 2 include'}
                  {m.withdrawnAt ? ` · ${m.withdrawnAt.slice(0, 19).replace('T', ' ')}` : ''}
                </div>
              )}
              {!isWithdrawn && (m.replacementReason || m.replacementPopulationSource) && (
                <div className="text-xs text-muted pl-4">
                  {m.replacementReason ? `Reason: ${m.replacementReason}` : ''}
                  {m.replacementReason && m.replacementPopulationSource ? ' · ' : ''}
                  {m.replacementPopulationSource && (
                    <span data-testid={`replacement-source-${m.recordId}`}>
                      Pool: {formatEnumLabel(m.replacementPopulationSource)}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="p-3 rounded border border-default bg-subtle space-y-1.5">
        <div className="font-semibold text-primary">
          Excluded records ({check.pilotExcludedCount} pilot + {check.manualExcludedRecords.length} manual)
        </div>
        {check.manualExcludedRecords.map((ex) => (
          <div key={ex.recordId} className="font-mono text-secondary">
            {ex.shortId} · {ex.authors || 'Unknown'} ({ex.year ?? 'n.d.'}) — {ex.title}
          </div>
        ))}
        {check.pilotExcludedCount > 0 && (
          <div className="text-muted pt-1">
            Pilot IDs excluded: {check.pilotExcludedRecords.map((r) => r.shortId).join(', ')}
          </div>
        )}
      </div>
    </div>
  );
}
