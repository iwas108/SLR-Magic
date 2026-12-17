'use client';

import React from 'react';
import type { RetrievalProgressReport } from '@/domain/fulltext/retrieval-progress';
import { Card, CardTitle } from '@/ui/components/Card';
import { formatEnumLabel } from '@/ui/lib/enum-labels';

export function RetrievalProgressBreakdowns({
  report,
}: {
  readonly report: RetrievalProgressReport;
}): React.ReactElement {
  const pct = report.reportsSought > 0
    ? Math.round((report.retrievedCount / report.reportsSought) * 100)
    : 0;

  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Card className="p-4">
          <div className="text-xs text-muted">Reports sought</div>
          <div className="text-xl font-bold mt-1">{report.reportsSought}</div>
          <div className="text-[11px] text-secondary mt-1">Stage 1 inclusions</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted">Retrieved</div>
          <div className="text-xl font-bold text-[var(--status-include-text)] mt-1">{report.retrievedCount}</div>
          <div className="text-[11px] text-secondary mt-1">{report.retrievedChecksPassedCount} checks passed</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted">Still to retrieve</div>
          <div className="text-xl font-bold text-[var(--status-review-text)] mt-1">{report.stillToRetrieveCount}</div>
          <div className="text-[11px] text-secondary mt-1">Remaining target</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted">Not retrievable</div>
          <div className="text-xl font-bold text-muted-foreground mt-1">{report.notRetrievedCount}</div>
          <div className="text-[11px] text-secondary truncate mt-1">
            {Object.entries(report.notRetrievedByReason).map(([r, c]) => `${formatEnumLabel(r)}: ${c}`).join(', ') || 'None'}
          </div>
        </Card>
        <Card className={`p-4 ${report.fileMissingOnDiskCount > 0 ? 'border-destructive/40 bg-destructive/5' : ''}`}>
          <div className="text-xs text-muted">File missing on disk</div>
          <div className={`text-xl font-bold mt-1 ${report.fileMissingOnDiskCount > 0 ? 'text-destructive' : ''}`}>
            {report.fileMissingOnDiskCount}
          </div>
          <div className="text-[11px] text-secondary mt-1">File row exists, PDF gone</div>
        </Card>
      </div>

      <Card className="p-4">
        <div className="flex items-center justify-between text-xs font-medium mb-1.5">
          <span>Retrieval Progress ({pct}%)</span>
          <span>{report.retrievedCount} / {report.reportsSought} retrieved</span>
        </div>
        <div className="w-full bg-muted rounded-full h-2.5 overflow-hidden">
          <div className="bg-emerald-500 h-2.5 rounded-full transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-3 text-xs pt-3 border-t">
          <div>
            <span className="text-muted">7-day retrieval pace: </span>
            <span className="font-semibold">{report.retrievedLast7Days} papers ({report.dailyPace7d}/day)</span>
          </div>
          <div>
            <span className="text-muted">Estimated finish date: </span>
            <span className="font-semibold">{report.estimatedFinishDate ?? 'Pace too low or complete'}</span>
          </div>
          <div>
            <span className="text-muted">Stage 2 readiness: </span>
            <span className="font-semibold text-[var(--status-include-text)]">{report.readyForStage2Count} papers ready</span>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-4">
          <CardTitle className="text-xs font-semibold mb-2">By Unpaywall Status</CardTitle>
          <div className="flex flex-col gap-1.5 text-xs">
            <div className="flex justify-between py-1 border-b"><span className="text-muted">OA with PDF URL</span><span className="font-semibold text-[var(--status-include-text)]">{report.byUnpaywallStatus.oaPdf}</span></div>
            <div className="flex justify-between py-1 border-b"><span className="text-muted">OA landing page only</span><span className="font-semibold text-[var(--status-review-text)]">{report.byUnpaywallStatus.oaLandingOnly}</span></div>
            <div className="flex justify-between py-1 border-b"><span className="text-muted">Closed access</span><span className="font-semibold text-secondary">{report.byUnpaywallStatus.closed}</span></div>
            <div className="flex justify-between py-1"><span className="text-muted">Not checked yet</span><span className="font-semibold">{report.byUnpaywallStatus.notChecked}</span></div>
          </div>
        </Card>

        <Card className="p-4">
          <CardTitle className="text-xs font-semibold mb-2">By Publisher (DOI Prefix)</CardTitle>
          <div className="flex flex-col gap-1 text-xs max-h-48 overflow-y-auto">
            {report.byPublisher.length === 0 ? (
              <span className="text-muted text-[11px]">No remaining papers.</span>
            ) : report.byPublisher.map((p) => (
              <div key={p.publisher} className="flex justify-between py-0.5"><span className="truncate pr-2">{p.publisher}</span><span className="font-mono text-secondary">{p.count}</span></div>
            ))}
          </div>
        </Card>

        <Card className="p-4">
          <CardTitle className="text-xs font-semibold mb-2">By Publication Year</CardTitle>
          <div className="flex flex-col gap-1 text-xs max-h-48 overflow-y-auto">
            {report.byYear.length === 0 ? (
              <span className="text-muted text-[11px]">No remaining papers.</span>
            ) : report.byYear.map((y) => (
              <div key={y.year} className="flex justify-between py-0.5"><span>{y.year}</span><span className="font-mono text-secondary">{y.count}</span></div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}
