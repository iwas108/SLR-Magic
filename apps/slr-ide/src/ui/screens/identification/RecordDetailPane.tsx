'use client';

import React from 'react';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { Button } from '@/ui/components/Button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/ui/components/Tooltip';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import { useWorkbenchMode, WorkbenchLink } from '@/ui/lib/workbench-mode';
import { DoiAssistant } from '@/ui/components/DoiAssistant';
import type { RecordDetailUiDto } from '@/ui/types';

export interface RecordDetailPaneProps {
  readonly projectId?: string | null;
  readonly detail: RecordDetailUiDto | null;
  readonly busy: boolean;
  readonly onToggleBenchmarkTag: (recordId: string) => Promise<void>;
  readonly onDoiUpdated?: (newDoi: string | null) => void;
}

export function RecordDetailPane({
  projectId,
  detail,
  busy,
  onToggleBenchmarkTag,
  onDoiUpdated,
}: RecordDetailPaneProps): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  if (!detail) {
    return (
      <div className="p-6 text-sm text-muted">
        {busy
          ? 'Loading record details...'
          : 'Select a record from the table on the left to inspect its full bibliographic metadata, source row provenance, and reference decisions.'}
      </div>
    );
  }

  const { record, provenance, tags, referenceDecisions, sourceTrace } = detail;
  const isBenchmark = tags.includes('benchmark');

  return (
    <div
      tabIndex={0}
      data-testid="record-detail-pane"
      aria-label="Record provenance and metadata inspector"
      className="p-5 flex flex-col gap-4 text-sm overflow-y-auto h-full focus:outline-none focus:ring-1 focus:ring-accent"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-default pb-3">
        <div className="flex flex-col gap-1 min-w-[220px] flex-1">
          <h3 className="font-semibold text-base text-primary break-words">{record.title}</h3>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{record.authors || 'Unknown authors'}</span>
            <span>•</span>
            <span>{record.year ?? 'No year'}</span>
            {record.venue && (
              <>
                <span>•</span>
                <span>{record.venue}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button asChild size="sm" variant="outline" className="text-xs">
            <WorkbenchLink href={`/?screen=journey&recordId=${record.id}`}>
              Inspect full journey
            </WorkbenchLink>
          </Button>
          <Button asChild size="sm" variant="outline" className="text-xs">
            <WorkbenchLink href={`/?screen=review&record=${record.id}`}>
              Open in Review
            </WorkbenchLink>
          </Button>
          {!isReadOnly && (isBenchmark ? (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onToggleBenchmarkTag(record.id)}
                    aria-label="Remove benchmark tag"
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-accent text-accent-contrast hover:opacity-90 transition-opacity cursor-pointer shadow-xs shrink-0 disabled:opacity-50"
                  >
                    <span>Benchmark</span>
                    <span>✓</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">Remove benchmark tag</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void onToggleBenchmarkTag(record.id)}
              className="text-xs shrink-0 rounded-full"
            >
              + Tag as Benchmark
            </Button>
          ))}
        </div>
      </div>

      {isReadOnly ? (
        <div className="rounded border border-default bg-subtle px-3 py-2 text-xs text-muted flex flex-col gap-1">
          {record.doi && (
            <div>
              DOI: <span className="font-mono text-primary">{record.doi}</span>
            </div>
          )}
          <div>
            Bibliographic abstract and full-text PDF omitted from shareable read-only archive (copyright compliance).
          </div>
        </div>
      ) : (
        <DoiAssistant
          projectId={projectId ?? null}
          recordId={record.id}
          title={record.title}
          doi={record.doi}
          onDoiUpdated={onDoiUpdated}
          endpoint="records"
        />
      )}

      <div className="grid grid-cols-2 gap-3 text-xs">
        <div>
          <span className="text-muted">Record ID: </span>
          <span className="font-mono text-primary">{record.id}</span>
        </div>
        {record.primaryStudyRecordId && (
          <div>
            <span className="text-muted">Primary Study: </span>
            <span className="font-mono text-primary">{record.primaryStudyRecordId}</span>
          </div>
        )}
        <div>
          <span className="text-muted">DOI: </span>
          <span className="font-mono text-primary">{record.doi ?? '—'}</span>
        </div>
        <div>
          <span className="text-muted">Found in DBs: </span>
          <span className="text-primary">
            {provenance.foundInDbs.join(', ') || '—'}
          </span>
        </div>
        <div>
          <span className="text-muted">Search Arms: </span>
          <span className="text-primary">
            {provenance.searchArms.join(', ') || '—'}
          </span>
        </div>
        <div>
          <span className="text-muted">Document Type: </span>
          <span className="text-primary">{record.documentType || '—'}</span>
        </div>
        <div>
          <span className="text-muted">Citations: </span>
          <span className="text-primary">{record.citationCount ?? '—'}</span>
        </div>
      </div>

      {(record.authorKeywords || record.indexTerms) && (
        <div className="text-xs flex flex-col gap-1">
          {record.authorKeywords && (
            <div>
              <span className="text-muted">Author Keywords: </span>
              <span className="text-primary">{record.authorKeywords}</span>
            </div>
          )}
          {record.indexTerms && (
            <div>
              <span className="text-muted">Index Terms: </span>
              <span className="text-primary">{record.indexTerms}</span>
            </div>
          )}
        </div>
      )}

      <div>
        <div className="text-xs font-semibold uppercase tracking-wider text-muted mb-1">
          Abstract
        </div>
        <p className="text-xs leading-relaxed text-secondary whitespace-pre-wrap">
          {record.abstract || 'No abstract recorded.'}
        </p>
      </div>

      {referenceDecisions.length > 0 && (
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">
            Reference Decisions ({referenceDecisions.length})
          </div>
          <div className="flex flex-col gap-2">
            {referenceDecisions.map((ref) => (
              <div
                key={ref.id}
                className="p-2.5 rounded bg-subtle border border-default flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-primary">
                    {ref.sourceLabel}
                  </span>
                  <span className="text-muted">
                    ({formatEnumLabel(ref.stage)})
                  </span>
                  <StatusBadge
                    status={ref.decision === 'INCLUDE' || ref.decision === 'PASS' ? 'include' : 'exclude'}
                    label={
                      ref.exclusionCode
                        ? `${formatEnumLabel(ref.decision)} (${ref.exclusionCode})`
                        : formatEnumLabel(ref.decision)
                    }
                  />
                </div>
                <span className="text-muted">
                  {ref.notes}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">
          Import Provenance Trace ({sourceTrace.length} source row(s))
        </div>
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-default text-left text-muted">
              <th className="py-1 pr-2">Source DB / Arm</th>
              <th className="py-1 pr-2">File &amp; Row</th>
              <th className="py-1 pr-2">Status</th>
              <th className="py-1">Matched By</th>
            </tr>
          </thead>
          <tbody>
            {sourceTrace.map(({ recordSource, sourceRow, batch, search }) => (
              <tr
                key={recordSource.id}
                className="border-b border-default"
              >
                <td className="py-1.5 pr-2 font-medium text-primary">
                  {search ? `${search.sourceDb} (${search.searchArm})` : '—'}
                </td>
                <td className="py-1.5 pr-2 font-mono text-secondary">
                  {batch?.fileName ?? '—'} #{sourceRow?.rowIndex ?? '?'}
                </td>
                <td className="py-1.5 pr-2 text-secondary">
                  {formatEnumLabel(recordSource.status)}
                </td>
                <td className="py-1.5 text-secondary">
                  {recordSource.status === 'PRIMARY' || !recordSource.matchedBy
                    ? '—'
                    : formatEnumLabel(recordSource.matchedBy)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
