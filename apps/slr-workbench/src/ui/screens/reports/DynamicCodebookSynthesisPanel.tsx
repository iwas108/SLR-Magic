'use client';

import React, { useEffect, useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';

interface DynamicFieldTag {
  readonly token: string;
  readonly uniquePaperCount: number;
  readonly uniquePaperPrevalencePct: number;
  readonly tagShareCount: number;
  readonly tagSharePct: number;
}

interface DynamicFieldSummary {
  readonly fieldKey: string;
  readonly section: string;
  readonly question: string;
  readonly fieldType: string;
  readonly totalCodedPapers: number;
  readonly totalTagInstances: number;
  readonly tags: ReadonlyArray<DynamicFieldTag>;
}

interface CodebookMetricsPayload {
  readonly codebookId: string | null;
  readonly totalCodedStudies: number;
  readonly isLegacyRmn: boolean;
  readonly fields: ReadonlyArray<DynamicFieldSummary>;
  readonly template2dSvg: string | null;
}

export function DynamicCodebookSynthesisPanel({
  projectId,
}: {
  readonly projectId: string;
}): React.ReactElement {
  const [data, setData] = useState<CodebookMetricsPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetch(`/api/projects/${encodeURIComponent(projectId)}/visual/codebook-metrics`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json: CodebookMetricsPayload | null) => {
        if (active && json) setData(json);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [projectId]);

  if (loading) {
    return (
      <div className={`${themeTokens.classes.surfaceCard} text-xs text-[var(--text-secondary)]`}>
        Loading dynamic codebook synthesis...
      </div>
    );
  }

  if (!data || !data.codebookId) {
    return (
      <div className={`${themeTokens.classes.surfaceCard} text-xs text-[var(--text-secondary)]`}>
        Initialize a protocol codebook to view dynamic field prevalence and Hare-Hamilton tag distribution.
      </div>
    );
  }

  return (
    <section className={`${themeTokens.classes.surfaceCard} space-y-4 text-xs`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] pb-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Dynamic Codebook Synthesis
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Live prevalence across {data.totalCodedStudies} coded studies — distinguishing Unique Paper Prevalence (%) from Hare-Hamilton Tag Share (%).
          </p>
        </div>
        <span className="font-mono text-xs text-[var(--text-secondary)]">
          {data.fields.length} fields
        </span>
      </div>

      {data.template2dSvg && (
        <div
          className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 overflow-x-auto"
          dangerouslySetInnerHTML={{ __html: data.template2dSvg }}
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {data.fields.map((field) => (
          <div
            key={field.fieldKey}
            className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-semibold text-[var(--text-primary)]">{field.fieldKey}</span>
              <span className="text-xs text-[var(--text-secondary)]">{field.section}</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">{field.question}</p>
            {field.tags.length === 0 ? (
              <p className="text-xs italic text-[var(--text-secondary)]">No coded occurrences yet.</p>
            ) : (
              <div className="space-y-1.5 pt-1">
                {field.tags.slice(0, 5).map((tag) => (
                  <div key={tag.token} className="space-y-0.5">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-[var(--text-primary)]">{tag.token}</span>
                      <span className="font-mono text-[var(--text-secondary)]">
                        {tag.uniquePaperPrevalencePct.toFixed(1)}% papers · {tag.tagSharePct.toFixed(1)}% share
                      </span>
                    </div>
                    <div className="h-1.5 rounded bg-[var(--bg-base)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--primary)]"
                        style={{ width: `${Math.min(100, Math.max(4, tag.uniquePaperPrevalencePct))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
