import React from 'react';
import { resolveStageQaRubric } from '../../lib/slrReviewV2';

function formatFieldValue(val) {
  if (val === undefined || val === null || val === '') return '—';
  if (Array.isArray(val)) return val.join(', ');
  if (typeof val === 'object') return 'value' in val ? `${val.value ?? ''} ${val.unit ?? ''}`.trim() : JSON.stringify(val);
  return String(val);
}

export function ConsensusFieldEditors({ stage, protocol, row, resolution, onUpdateResolution }) {
  if (stage === 3) {
    const rubric = resolveStageQaRubric(protocol);
    const quality = resolution.quality || {};
    return (
      <div className="p-3 rounded-lg bg-background border border-border space-y-2">
        <div className="text-xs font-semibold uppercase text-muted-foreground">Stage 3 QA Score Consensus</div>
        <div className="space-y-1.5">
          {rubric.map((item) => {
            const opts = Array.isArray(item.options) && item.options.length > 0 ? item.options.map(String) : ['1', '0.5', '0'];
            const currentVal = quality[item.code]?.value ?? quality[item.code];
            return (
              <div key={item.code} className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-border/50 pb-1.5 last:border-0">
                <div className="min-w-0">
                  <span className="font-mono font-semibold mr-1.5">{item.code}</span>
                  <span className="text-muted-foreground">
                    ({row.reviewerEntries.map((e) => `${e.reviewerId}: ${e.quality?.[item.code]?.value ?? e.quality?.[item.code] ?? '—'}`).join(' | ')})
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {opts.map((opt) => {
                    const active = currentVal !== undefined && currentVal !== null && Number(currentVal) === Number(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => onUpdateResolution(row.paperId, { quality: { ...quality, [item.code]: Number(opt) } }, row)}
                        className={`px-2 py-0.5 rounded border text-xs font-semibold cursor-pointer ${active ? 'bg-primary border-primary text-primary-foreground' : 'bg-muted/40 border-border text-foreground'}`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (stage === 4) {
    const fields = protocol?.codebook?.fields || [];
    const extracted = resolution.extracted || {};
    if (fields.length === 0) return null;
    return (
      <div className="p-3 rounded-lg bg-background border border-border space-y-2">
        <div className="text-xs font-semibold uppercase text-muted-foreground">Stage 4 Codebook Field Comparison</div>
        <div className="space-y-1.5">
          {fields.map((f) => (
            <div key={f.key} className="grid grid-cols-1 md:grid-cols-3 gap-2 items-center text-xs border-b border-border/50 pb-1.5 last:border-0">
              <div className="font-semibold text-foreground">{f.label}</div>
              <div className="text-muted-foreground font-mono truncate">
                {row.reviewerEntries.map((e) => `${e.reviewerId}: ${formatFieldValue(e.extracted?.[f.key])}`).join(' | ')}
              </div>
              <input
                type="text"
                value={formatFieldValue(extracted[f.key]) === '—' ? '' : formatFieldValue(extracted[f.key])}
                onChange={(e) => onUpdateResolution(row.paperId, { extracted: { ...extracted, [f.key]: e.target.value } }, row)}
                placeholder={`Consensus ${f.key}...`}
                className="px-2 py-1 border border-border bg-muted/20 rounded text-xs font-mono outline-none"
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return null;
}
