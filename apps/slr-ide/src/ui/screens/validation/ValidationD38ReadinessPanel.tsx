'use client';

import React from 'react';
import type { IndependentCorePoolReadiness } from '@/domain/validation/types';
import { StatusBadge } from '@/ui/primitives/StatusBadge';

export function ValidationD38ReadinessPanel({
  readiness,
}: {
  readonly readiness: IndependentCorePoolReadiness | null | undefined;
}): React.ReactElement | null {
  if (!readiness) return null;

  const badgeStatus = readiness.hasAwaitingWork
    ? 'needs_review'
    : readiness.isReadyToFreeze
      ? 'include'
      : 'exclude';
  const badgeLabel = readiness.hasAwaitingWork
    ? `Screening incomplete (${readiness.totalAwaitingCount} awaiting)`
    : readiness.isReadyToFreeze
      ? 'Ready to freeze and draw'
      : 'Pool empty';

  return (
    <div
      className="p-3 rounded border border-default bg-subtle space-y-2 text-xs"
      data-testid="d38-readiness-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-primary">
          Other-methods (D38) pool readiness
        </span>
        <StatusBadge status={badgeStatus} label={badgeLabel} />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <div className="p-2 rounded border border-default bg-surface" data-testid="d38-readiness-eligible">
          <div className="text-muted">Eligible D38 pool</div>
          <div className="font-mono font-semibold text-primary text-sm">{readiness.eligiblePoolCount}</div>
        </div>
        <div className="p-2 rounded border border-default bg-surface" data-testid="d38-readiness-awaiting-s1">
          <div className="text-muted">Awaiting Stage 1</div>
          <div className="font-mono font-semibold text-primary text-sm">{readiness.awaitingStage1Count}</div>
        </div>
        <div className="p-2 rounded border border-default bg-surface" data-testid="d38-readiness-awaiting-retrieval">
          <div className="text-muted">Awaiting retrieval</div>
          <div className="font-mono font-semibold text-primary text-sm">{readiness.awaitingRetrievalCount}</div>
        </div>
        <div className="p-2 rounded border border-default bg-surface" data-testid="d38-readiness-awaiting-s2">
          <div className="text-muted">Awaiting Stage 2</div>
          <div className="font-mono font-semibold text-primary text-sm">{readiness.awaitingStage2Count}</div>
        </div>
        <div className="p-2 rounded border border-default bg-surface" data-testid="d38-readiness-not-assessed-s2">
          <div className="text-muted">Stage 2 not assessed</div>
          <div className="font-mono font-semibold text-primary text-sm">{readiness.notAssessedStage2Count}</div>
        </div>
        <div className="p-2 rounded border border-default bg-surface" data-testid="d38-readiness-no-pdf">
          <div className="text-muted">Includes without eligible PDF</div>
          <div className="font-mono font-semibold text-primary text-sm">{readiness.includesWithoutEligiblePdfCount}</div>
        </div>
        <div className="p-2 rounded border border-default bg-surface" data-testid="d38-readiness-no-ai">
          <div className="text-muted">Includes without AI Stage 4</div>
          <div className="font-mono font-semibold text-primary text-sm">{readiness.includesWithoutAiStage4Count}</div>
        </div>
        <div className="p-2 rounded border border-default bg-surface">
          <div className="text-muted">Total canonical arm records</div>
          <div className="font-mono font-semibold text-primary text-sm">{readiness.totalOtherMethodsCanonical}</div>
        </div>
      </div>

      <div className="text-muted">
        Excluded from other-methods includes: {readiness.excludedExposedBeforeCutoffCount} pre-cutoff AI exposed,{' '}
        {readiness.excludedSupersededMemberCount} superseded sample members,{' '}
        {readiness.excludedPilotCount} pilot,{' '}
        {readiness.excludedOutOfScopeIdCount} out-of-scope IDs.
      </div>
    </div>
  );
}
