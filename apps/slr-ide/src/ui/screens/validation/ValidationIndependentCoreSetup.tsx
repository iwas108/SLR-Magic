'use client';

import React, { useMemo, useState } from 'react';
import {
  matchExclusionQueries,
  type ExclusionCandidateRecord,
  type IndependentCoreCheckState,
} from '@/domain/validation/independent-core-check';
import { D38_EXCLUDED_RECORD_ID_SUFFIXES, matchesExcludedIdSuffix } from '@/domain/validation/independent-core-pool';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { ValidationD38ReadinessPanel } from './ValidationD38ReadinessPanel';

export function ValidationIndependentCoreSetup(props: {
  readonly check: IndependentCoreCheckState;
  readonly seed: string;
  readonly targetSize: number;
  readonly exclusionsText: string;
  readonly isRedraw: boolean;
  readonly busy: boolean;
  readonly hasOnDrawSample: boolean;
  readonly onSeedChange: (val: string) => void;
  readonly onTargetSizeChange: (val: number) => void;
  readonly onExclusionsTextChange: (val: string) => void;
  readonly onCancelRedraw: () => void;
  readonly onConfirmDraw: (confirmIncompletePool?: boolean) => void;
}): React.ReactElement {
  const [confirmIncompletePool, setConfirmIncompletePool] = useState(false);
  const parsedQueries = useMemo(
    () => props.exclusionsText.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0),
    [props.exclusionsText]
  );
  const pilotCandidates = useMemo<ExclusionCandidateRecord[]>(
    () => props.check.pilotExcludedRecords.map((r) => ({
      id: r.recordId, shortId: r.shortId, title: r.title, authors: r.authors, year: r.year, venue: '',
    })),
    [props.check.pilotExcludedRecords]
  );
  const rawMatch = useMemo(
    () => matchExclusionQueries(props.check.eligibleCandidates, parsedQueries, pilotCandidates),
    [props.check.eligibleCandidates, parsedQueries, pilotCandidates]
  );

  const isD38Mode =
    !props.check.sample &&
    (Boolean(props.check.preDrawBlindLockActive) ||
      (props.check.supersededSamples?.length ?? 0) > 0 ||
      props.check.poolScope === 'OTHER_METHODS_ONLY');

  const unmatchedQueries = useMemo(
    () => rawMatch.unmatchedQueries.filter((q) => !(isD38Mode && matchesExcludedIdSuffix(q, D38_EXCLUDED_RECORD_ID_SUFFIXES))),
    [rawMatch.unmatchedQueries, isD38Mode]
  );

  const replaceQueryLine = (oldQuery: string, replacementId: string) => {
    const updated = props.exclusionsText.split(/\r?\n/).map((l) => (l.trim() === oldQuery ? replacementId : l)).join('\n');
    props.onExclusionsTextChange(updated);
  };

  const hasMatchErrors = unmatchedQueries.length > 0 || rawMatch.ambiguousQueries.length > 0;
  const hasAwaitingWork = Boolean(isD38Mode && props.check.readiness?.hasAwaitingWork);
  const availableAfterExclusions = props.check.eligibleCandidates.length - rawMatch.matched.length;
  const tooSmallForTarget = availableAfterExclusions < props.targetSize;
  const drawDisabled =
    props.busy ||
    !props.hasOnDrawSample ||
    hasMatchErrors ||
    tooSmallForTarget ||
    (hasAwaitingWork && !confirmIncompletePool);

  return (
    <section aria-label="Independent core-field check" className="border border-default rounded p-4 bg-surface flex flex-col gap-3 shadow-xs">
      <div className="border-b border-default pb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-primary">Independent core-field check</h2>
          <p className="text-xs text-muted">
            Seeded blind check of core fields only (runtime measurements for R/M/N, topology, test setting, physical twin type, and twin host tier/role). Excluded from pilot, exports, R/M/N synthesis, and PRISMA.
          </p>
        </div>
        {props.isRedraw && (
          <Button size="sm" variant="outline" onClick={props.onCancelRedraw} className="text-xs shrink-0">
            Cancel
          </Button>
        )}
      </div>

      {isD38Mode && <ValidationD38ReadinessPanel readiness={props.check.readiness} />}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <label className="flex flex-col gap-1">
          <span className="font-medium text-primary">Seed</span>
          <Input value={props.seed} onChange={(e) => props.onSeedChange(e.target.value)} className="h-8 text-xs font-mono" data-testid="independent-core-seed-input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium text-primary">Sample size (n)</span>
          <Input type="number" min={1} max={30} value={props.targetSize} onChange={(e) => props.onTargetSizeChange(Number(e.target.value) || 5)} className="h-8 text-xs font-mono" data-testid="independent-core-size-input" />
        </label>
        <div className="flex flex-col justify-end text-muted">
          <span>Pilot papers auto-excluded: <strong className="text-primary">{props.check.pilotExcludedCount}</strong></span>
          {isD38Mode ? (
            <span data-testid="d38-pool-count">
              D38 eligible pool (other-methods arm): <strong className="text-primary">{props.check.eligibleCandidates.length}</strong>
            </span>
          ) : (
            <span>Eligible non-pilot pool: <strong className="text-primary">{props.check.eligibleCandidates.length}</strong></span>
          )}
        </div>
      </div>

      <label className="flex flex-col gap-1 text-xs">
        <span className="font-medium text-primary">Additional papers to exclude (one per line: ID suffix, DOI, or author/title/year)</span>
        <textarea
          rows={5}
          value={props.exclusionsText}
          onChange={(e) => props.onExclusionsTextChange(e.target.value)}
          placeholder="One per line: record ID suffix, DOI, author + year, or title keywords"
          className="w-full rounded border border-default bg-surface p-2 text-xs font-mono text-primary focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60"
        />
      </label>

      {parsedQueries.length > 0 && (
        <div className="p-3 rounded border border-default bg-subtle space-y-1.5 text-xs">
          <div className="font-semibold text-primary">
            Exclusion lookup preview ({rawMatch.matched.length} matched, {rawMatch.alreadyInPilot.length} in pilot, {unmatchedQueries.length} unmatched, {rawMatch.ambiguousQueries.length} ambiguous)
          </div>
          {rawMatch.matched.map((m) => (
            <div key={`${m.query}-${m.record.id}`} className="text-secondary font-mono">
              ✓ {m.query} &rarr; {m.record.shortId} · {m.record.authors || 'Unknown'} ({m.record.year ?? 'n.d.'}) — {m.record.title}
            </div>
          ))}
          {rawMatch.alreadyInPilot.map((m) => (
            <div key={`pilot-${m.query}-${m.record.id}`} className="text-muted font-mono">
              ✓ {m.query} &rarr; {m.record.shortId} (already auto-excluded in pilot sample: {m.record.title})
            </div>
          ))}
          {unmatchedQueries.map((q) => (
            <div key={q} className="text-status-review-fg font-mono">✗ No match for &quot;{q}&quot;</div>
          ))}
          {rawMatch.ambiguousQueries.map((a) => (
            <div key={a.query} className="space-y-1 pt-1">
              <div className="text-status-review-fg font-mono">! Ambiguous &quot;{a.query}&quot; ({a.matches.length} matches) — pick one:</div>
              {a.matches.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 pl-3 font-mono text-secondary">
                  <span className="min-w-0">
                    {m.shortId} · {m.authors || 'Unknown'} ({m.year ?? 'n.d.'}) {m.venue ? `· ${m.venue} ` : ''}— {m.title}
                  </span>
                  <Button type="button" size="sm" variant="outline" onClick={() => replaceQueryLine(a.query, m.shortId)} className="h-6 px-2 text-xs shrink-0">
                    Use {m.shortId}
                  </Button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {hasAwaitingWork && (
        <label className="p-2.5 rounded border border-status-review-border bg-subtle flex items-start gap-2 text-xs text-status-review-fg cursor-pointer">
          <input
            type="checkbox"
            checked={confirmIncompletePool}
            onChange={(e) => setConfirmIncompletePool(e.target.checked)}
            className="mt-0.5 cursor-pointer"
            data-testid="d38-confirm-incomplete-pool-checkbox"
          />
          <span>
            Confirm freezing an incomplete other-methods pool ({props.check.readiness?.totalAwaitingCount ?? 0} record(s) still awaiting screening or retrieval). Drawing freezes the current eligible list for D38 reproducibility.
          </span>
        </label>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          disabled={drawDisabled}
          onClick={() => props.onConfirmDraw(confirmIncompletePool)}
          className="text-xs cursor-pointer"
          data-testid="draw-independent-core-btn"
        >
          {props.isRedraw ? 'Confirm redraw sample' : 'Draw independent core sample'}
        </Button>
        {tooSmallForTarget && (
          <span className="text-xs text-status-review-fg" data-testid="d38-pool-too-small-notice">
            Need at least {props.targetSize} eligible paper(s) in pool ({availableAfterExclusions} available).
          </span>
        )}
      </div>
    </section>
  );
}
