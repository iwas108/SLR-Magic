import React from 'react';
import { ConsensusFieldEditors } from './ConsensusFieldEditors';

export function ConsensusAdjudicationCard({ stage, protocol, row, resolution, onUpdateResolution }) {
  const isDisagreement = row.status === 'DISAGREEMENT';

  return (
    <div
      className={`p-3.5 rounded-lg border space-y-2.5 ${
        isDisagreement
          ? 'border-amber-300 dark:border-amber-800/60 bg-amber-50/20 dark:bg-amber-950/10'
          : 'border-border bg-muted/20'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-primary">{row.paperId}</span>
            <span
              className={`px-2 py-0.5 rounded text-xs font-semibold ${
                row.status === 'UNANIMOUS'
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
              }`}
            >
              {row.status}
            </span>
          </div>
          <h4 className="text-[13px] font-semibold text-foreground mt-1">{row.title}</h4>
          {row.fieldDiscrepancies.length > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
              Field diffs: {row.fieldDiscrepancies.join(' • ')}
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {row.reviewerEntries.map((entry) => (
          <div key={entry.reviewerId} className="p-4 rounded-lg bg-background border border-border text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-semibold">{entry.reviewerId}</span>
              <div className="flex items-center gap-1.5">
                <span
                  className={`px-2 py-0.5 rounded text-xs font-semibold ${
                    entry.decision === 'INCLUDE'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : entry.decision === 'EXCLUDE'
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                        : 'bg-secondary text-muted-foreground'
                  }`}
                >
                  {entry.decision || 'PENDING'}
                </span>
                {entry.decision && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateResolution(
                        row.paperId,
                        {
                          decision: entry.decision,
                          rationale:
                            entry.rationale ||
                            `Adopted ${entry.reviewerId} decision (${entry.decision})`,
                          extracted: { ...entry.extracted },
                          quality: { ...entry.quality },
                          verifiedQuotes: [...entry.verifiedQuotes],
                        },
                        row
                      )
                    }
                    className="px-2 py-0.5 bg-secondary hover:bg-secondary/80 rounded text-xs font-medium cursor-pointer"
                  >
                    Adopt
                  </button>
                )}
              </div>
            </div>
            <p className="text-muted-foreground">{entry.rationale || 'No rationale recorded.'}</p>
          </div>
        ))}
      </div>

      {(stage === 3 || stage === 4) && (
        <ConsensusFieldEditors
          stage={stage}
          protocol={protocol}
          row={row}
          resolution={resolution}
          onUpdateResolution={onUpdateResolution}
        />
      )}

      <div className="p-4 rounded-lg bg-background border border-border grid grid-cols-1 md:grid-cols-3 gap-2.5 items-start">
        <div>
          <label className="block text-xs font-semibold uppercase text-muted-foreground mb-1">
            Consensus Decision
          </label>
          <div className="flex gap-1.5">
            {['INCLUDE', 'EXCLUDE'].map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onUpdateResolution(row.paperId, { decision: opt }, row)}
                className={`flex-1 py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                  resolution.decision === opt
                    ? opt === 'INCLUDE'
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-rose-600 border-rose-600 text-white'
                    : 'bg-muted/40 border-border text-foreground'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
        <div className="md:col-span-2">
          <label className="block text-xs font-semibold uppercase text-muted-foreground mb-1">
            Adjudication Rationale {isDisagreement && <span className="text-rose-500">*</span>}
          </label>
          <input
            type="text"
            value={resolution.rationale || ''}
            onChange={(e) => onUpdateResolution(row.paperId, { rationale: e.target.value }, row)}
            placeholder="Record consensus tie-breaker rationale..."
            className="w-full px-2.5 py-1 border border-border bg-muted/20 rounded-md text-xs outline-none"
          />
        </div>
      </div>
    </div>
  );
}
