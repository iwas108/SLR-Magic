import React from 'react';
import { ShieldCheck } from 'lucide-react';

export function ReviewTopBar({
  session,
  isV2,
  stageMeta,
  saveStatus,
  currentIndex,
  totalPapers,
  theme,
  onThemeChange,
  onNavigateDashboard,
  onOpenCookbook,
  onOpenNavigator,
}) {
  return (
    <nav className="bg-card border-b border-border py-2 px-4 sm:px-6 shrink-0">
      <div className="max-w-[1800px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className="text-sm font-bold tracking-tight text-primary cursor-pointer shrink-0"
            onClick={onNavigateDashboard}
          >
            SLR Magic Inter-Rater
          </span>
          <div className="min-w-0">
            <h2 className="text-[13px] font-semibold text-foreground truncate max-w-[360px]" title={session.projectName}>
              {session.projectName}
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{isV2 ? stageMeta.label : session.poolType}</span>
              {isV2 && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold">
                  <ShieldCheck className="w-3 h-3" />
                  Track A Blinded · Slot: {session.metadata.reviewerSlotId} · Zero AI Outputs
                </span>
              )}
              {session.metadata?.hasEmbeddedPdfs && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-semibold">
                  Internal (Embedded PDFs — Strip Before Publishing)
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-medium px-2 py-1 bg-secondary rounded-md border border-border">
            {saveStatus === 'saving' ? 'Saving...' : saveStatus === 'error' ? 'Save Error' : 'Autosaved'}
          </span>
          <button
            type="button"
            onClick={onOpenCookbook}
            className="px-2.5 py-1 bg-primary/10 text-primary font-semibold rounded-md text-xs cursor-pointer hover:bg-primary/15"
          >
            Protocol Cookbook
          </button>
          <button
            type="button"
            onClick={onOpenNavigator}
            title="Open Paper Navigator"
            className="px-2.5 py-1 bg-secondary hover:bg-secondary/80 rounded-md text-xs font-semibold border border-border cursor-pointer"
          >
            Paper {currentIndex + 1} of {totalPapers}
          </button>
          <select
            value={theme}
            onChange={(e) => onThemeChange(e.target.value)}
            className="bg-background border border-border rounded-md px-2 py-1 text-xs font-medium cursor-pointer"
          >
            <option value="light">Light</option>
            <option value="dark">Dark</option>
            <option value="system">System</option>
          </select>
        </div>
      </div>
    </nav>
  );
}
