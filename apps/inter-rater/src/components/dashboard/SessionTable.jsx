import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { getStageMeta } from '../../lib/slrReviewV2';

export function SessionTable({
  paginatedSessions,
  totalItems,
  totalPages,
  safePage,
  pageSize,
  onPageSizeChange,
  onPageChange,
  onSort,
  onResume,
  onExport,
  onUpdateClick,
  onDelete,
}) {
  return (
    <div className="bg-card border border-border rounded-lg overflow-hidden mb-5">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-muted/40 text-muted-foreground text-xs uppercase font-semibold border-b border-border">
              <th className="px-4 py-3 cursor-pointer" onClick={() => onSort('projectName')}>
                Project &amp; Bundle
              </th>
              <th className="px-4 py-3 cursor-pointer" onClick={() => onSort('poolType')}>
                Stage / Slot
              </th>
              <th className="px-4 py-3 cursor-pointer" onClick={() => onSort('totalPapers')}>
                Papers
              </th>
              <th className="px-4 py-3 cursor-pointer" onClick={() => onSort('progress')}>
                Progress
              </th>
              <th className="px-4 py-3 cursor-pointer" onClick={() => onSort('lastModified')}>
                Last Modified
              </th>
              <th className="px-4 py-3 text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-[13px]">
            {paginatedSessions.length === 0 ? (
              <tr>
                <td colSpan="6" className="px-4 py-10 text-center text-muted-foreground text-xs">
                  No matching review sessions found. Import a <code className="font-mono">.slr-review</code> bundle to begin.
                </td>
              </tr>
            ) : (
              paginatedSessions.map((session) => {
                const completionRate =
                  session.totalPapers > 0
                    ? Math.round((session.completedPapers / session.totalPapers) * 100)
                    : 0;
                const isDone = session.completedPapers === session.totalPapers && session.totalPapers > 0;
                const isV2 = session.metadata?.format === 'slr-review';
                const stageMeta = isV2 ? getStageMeta(session.metadata?.stage) : null;

                return (
                  <tr key={session.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-foreground truncate max-w-xs" title={session.projectName}>
                        {session.projectName}
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5 font-mono truncate max-w-xs">
                        {session.filename}
                      </div>
                    </td>
                    <td className="px-4 py-3 space-y-1">
                      <span className="inline-block px-2 py-0.5 text-xs font-semibold rounded border bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-950/45 dark:border-blue-900/60 dark:text-blue-300">
                        {isV2 ? stageMeta.shortLabel : session.poolType}
                      </span>
                      {isV2 && (
                        <div className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
                          <span>{session.metadata.reviewerSlotId}</span>
                          {session.metadata.sha256Verified && (
                            <ShieldCheck className="w-3 h-3 text-emerald-500" title="SHA-256 Verified" />
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium text-xs">{session.totalPapers} papers</td>
                    <td className="px-4 py-3 w-44">
                      <div className="flex items-center gap-2.5">
                        <div className="w-20 bg-secondary h-1.5 rounded-full overflow-hidden shrink-0">
                          <div
                            className={`h-full rounded-full ${isDone ? 'bg-emerald-500' : 'bg-primary'}`}
                            style={{ width: `${completionRate}%` }}
                          />
                        </div>
                        <span className={`text-xs font-semibold ${isDone ? 'text-emerald-600' : 'text-primary'}`}>
                          {completionRate}%
                        </span>
                      </div>
                      <span className="text-xs text-muted-foreground mt-0.5 block">
                        {session.completedPapers} / {session.totalPapers} completed
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {new Date(session.lastModified).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          className="px-2.5 py-1 bg-primary hover:opacity-90 text-primary-foreground rounded-md text-xs font-medium cursor-pointer"
                          onClick={() => onResume(session.id)}
                        >
                          {isDone ? 'Review' : 'Resume'}
                        </button>
                        <button
                          type="button"
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-medium cursor-pointer"
                          onClick={() => onExport(session.id)}
                        >
                          Export
                        </button>
                        <button
                          type="button"
                          className="px-2 py-1 bg-secondary hover:bg-secondary/80 border border-border rounded-md text-xs font-medium cursor-pointer"
                          onClick={() => onUpdateClick(session.id)}
                        >
                          Update
                        </button>
                        <button
                          type="button"
                          className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-900/40 rounded-md text-xs font-medium cursor-pointer"
                          onClick={() => onDelete(session.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {totalItems > 0 && (
        <div className="bg-muted/30 px-4 py-3 border-t border-border flex flex-col sm:flex-row justify-between items-center gap-3 text-xs font-medium text-muted-foreground">
          <div className="flex items-center gap-3">
            <span>
              Showing {Math.min(totalItems, (safePage - 1) * pageSize + 1)} to{' '}
              {Math.min(totalItems, safePage * pageSize)} of {totalItems} sessions
            </span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="bg-background border border-border rounded-md px-2 py-1 text-xs cursor-pointer"
            >
              {[5, 10, 20, 50].map((sz) => (
                <option key={sz} value={sz}>
                  {sz} rows
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="px-2.5 py-1 border border-border bg-background rounded-md disabled:opacity-40 cursor-pointer"
              onClick={() => onPageChange(Math.max(1, safePage - 1))}
              disabled={safePage === 1}
            >
              Previous
            </button>
            <span className="px-2">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              className="px-2.5 py-1 border border-border bg-background rounded-md disabled:opacity-40 cursor-pointer"
              onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
              disabled={safePage === totalPages}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
