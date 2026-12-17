'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { deriveHighlightedJourneyGraph, getSankeyNodeBreakdown } from '@/domain/journey/path-highlight';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import { ENUM_DISPLAY_LABELS, formatEnumLabel } from '@/ui/lib/enum-labels';
import {
  JOURNEY_BUCKET_LABELS,
  type JourneyBucketId,
  type JourneyFlowGraph,
  type JourneyFlowNode,
  type JourneyRecordRowDto,
} from './journey-types';

interface JourneySankeyDiagramProps {
  readonly flow: JourneyFlowGraph | null;
  readonly activeBucket: JourneyBucketId;
  readonly highlightedRow?: JourneyRecordRowDto | null;
  readonly collapsed: boolean;
  readonly onToggleCollapse: () => void;
  readonly onSelectBucket: (bucket: JourneyBucketId) => void;
  readonly onSelectBreakdownFilter?: (patch: { readonly bucket: JourneyBucketId; readonly exclusionCode?: string; readonly qaBand?: string }) => void;
}

const COL_WIDTH = 148;
const NODE_WIDTH = 134;
const NODE_HEIGHT = 48;

const SHORT_SANKEY_LABELS: Partial<Record<JourneyBucketId, string>> = {
  db_identified: 'DB identified',
  db_removed_pre: 'Pre-screen removed',
  db_screened: 'Stage 1 screened',
  db_excluded_s1: 'Stage 1 excluded',
  db_sought: 'Full texts sought',
  db_not_retrieved: 'Not retrieved',
  db_assessed: 'Stage 2 assessed',
  db_excluded_s2: 'Stage 2 excluded',
  db_included: 'Included (DB)',
  other_identified: 'Other methods',
  other_sought: 'Other sought',
  other_assessed: 'Other Stage 2',
  other_included: 'Included (Other)',
  total_included: 'Total included',
  s3_appraised: 'Stage 3 QA',
  s4_coded: 'Stage 4 coded',
  s4_withheld: 'Withheld (D38)',
  s4_pending: 'Pending Stage 4',
};

function toneColors(tone: JourneyFlowNode['tone'], active: boolean): { fill: string; stroke: string } {
  if (active) return { fill: 'var(--bg-subtle)', stroke: 'var(--accent-primary)' };
  switch (tone) {
    case 'include':
      return { fill: 'var(--status-include-bg)', stroke: 'var(--status-include-border)' };
    case 'exclude':
      return { fill: 'var(--status-exclude-bg)', stroke: 'var(--status-exclude-border)' };
    case 'review':
      return { fill: 'var(--status-review-bg)', stroke: 'var(--status-review-border)' };
    default:
      return { fill: 'var(--bg-subtle)', stroke: 'var(--border-strong)' };
  }
}

export function JourneySankeyDiagram({
  flow,
  activeBucket,
  highlightedRow = null,
  collapsed,
  onToggleCollapse,
  onSelectBucket,
  onSelectBreakdownFilter,
}: JourneySankeyDiagramProps): React.ReactElement {
  const [hoveredNodeId, setHoveredNodeId] = useState<JourneyBucketId | null>(null);
  const highlight = useMemo(() => deriveHighlightedJourneyGraph(highlightedRow, flow), [highlightedRow, flow]);
  const breakdownNodeId = hoveredNodeId ?? (activeBucket !== 'ALL' ? activeBucket : null);
  const breakdownItems = useMemo(() => (breakdownNodeId ? getSankeyNodeBreakdown(breakdownNodeId, flow) : []), [breakdownNodeId, flow]);
  const layout = useMemo(() => {
    if (!flow) return null;
    const byCol = new Map<number, JourneyFlowNode[]>();
    for (const node of flow.nodes) {
      const list = byCol.get(node.column) ?? [];
      list.push(node);
      byCol.set(node.column, list);
    }
    const maxRows = Math.max(1, ...Array.from(byCol.values()).map((a) => a.length));
    const height = Math.max(176, maxRows * 68 + 24);
    const maxCol = Math.max(0, ...flow.nodes.map((n) => n.column));
    const width = (maxCol + 1) * COL_WIDTH + 24;

    const pos = new Map<JourneyBucketId, { x: number; y: number }>();
    for (const [col, list] of byCol.entries()) {
      const gap = (height - list.length * NODE_HEIGHT) / (list.length + 1);
      list.forEach((node, idx) => {
        pos.set(node.id, {
          x: 12 + col * COL_WIDTH,
          y: gap + idx * (NODE_HEIGHT + gap),
        });
      });
    }
    return { width, height, pos };
  }, [flow]);

  const isConsistent = flow?.reconciliationStatus === 'Consistent';

  return (
    <section className="rounded-lg border border-default bg-surface px-3 py-2 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-primary">Pipeline Flow (PRISMA-Reconciled)</span>
          {flow && (
            <>
              <Badge variant={isConsistent ? 'include' : 'review'} className="text-xs">
                {isConsistent ? 'PRISMA Consistent' : flow.reconciliationStatus}
              </Badge>
              <span aria-hidden="true" className="h-3.5 w-px bg-border-default" />
              <span className="text-muted tabular-nums">
                Ingested: <strong className="text-primary">{flow.totalIngested.toLocaleString()}</strong>
              </span>
              <span aria-hidden="true" className="h-3.5 w-px bg-border-default" />
              <span className="text-muted tabular-nums">
                Import dupes: <strong className="text-primary">{flow.importDuplicatesRemoved.toLocaleString()}</strong>
              </span>
              <span aria-hidden="true" className="h-3.5 w-px bg-border-default" />
              <span className="text-muted tabular-nums">
                Pre-screen excluded:{' '}
                <strong className="text-primary">
                  {(flow.preImportAutomationRemoved + flow.preImportOtherRemoved).toLocaleString()}
                </strong>
              </span>
              {flow.postImportMergedCount > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectBucket('post_import_merged')}
                  className="px-2 py-0.5 rounded border border-default bg-subtle text-xs text-primary hover:border-[var(--accent-primary)] tabular-nums cursor-pointer transition-colors"
                >
                  Post-import merged: {flow.postImportMergedCount}
                </button>
              )}
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {activeBucket !== 'ALL' && (
            <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => onSelectBucket('ALL')}>
              Clear bucket filter
            </Button>
          )}
          <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs gap-1.5" onClick={onToggleCollapse}>
            {collapsed ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{collapsed ? 'Show flow diagram' : 'Collapse diagram'}</span>
          </Button>
        </div>
      </div>

      {!collapsed && flow && layout && (
        <div className="overflow-x-auto pb-1">
          <svg
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="w-full min-w-[960px] h-48 select-none"
            role="group"
            aria-label="Record journey pipeline flow"
          >
            {flow.links.map((lk) => {
              const p1 = layout.pos.get(lk.from);
              const p2 = layout.pos.get(lk.to);
              if (!p1 || !p2 || lk.count <= 0) return null;
              const x1 = p1.x + NODE_WIDTH;
              const y1 = p1.y + NODE_HEIGHT / 2;
              const x2 = p2.x;
              const y2 = p2.y + NODE_HEIGHT / 2;
              const mx = (x1 + x2) / 2;
              const hasHl = highlight.activeLinks.size > 0;
              const isLkHl = hasHl && highlight.activeLinks.has(lk.id);
              const strokeWidth = Math.max(1.5, Math.min(10, Math.log10(lk.count + 1) * 3)) + (isLkHl ? 1.5 : 0);
              const strokeOpacity = hasHl ? (isLkHl ? 0.95 : 0.22) : 0.55;
              const stroke = isLkHl
                ? 'var(--accent-primary)'
                : lk.tone === 'include'
                  ? 'var(--status-include-border)'
                  : lk.tone === 'exclude'
                    ? 'var(--status-exclude-border)'
                    : lk.tone === 'review'
                      ? 'var(--status-review-border)'
                      : 'var(--border-strong)';
              return (
                <path
                  key={lk.id}
                  d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={stroke}
                  strokeOpacity={strokeOpacity}
                  strokeWidth={strokeWidth}
                >
                  <title>{`${JOURNEY_BUCKET_LABELS[lk.from] ?? lk.from} → ${JOURNEY_BUCKET_LABELS[lk.to] ?? lk.to}: ${lk.count.toLocaleString()}`}</title>
                </path>
              );
            })}

            {flow.nodes.map((node) => {
              const p = layout.pos.get(node.id);
              if (!p) return null;
              const isActive = activeBucket === node.id;
              const isNodeHl = highlight.activeNodes.has(node.id);
              const colors = toneColors(node.tone, isActive || isNodeHl);
              return (
                <g
                  key={node.id}
                  data-node-id={node.id}
                  transform={`translate(${p.x}, ${p.y})`}
                  onClick={() => onSelectBucket(node.id)}
                  onMouseEnter={() => setHoveredNodeId(node.id)}
                  onMouseLeave={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
                  onFocus={() => setHoveredNodeId(node.id)}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectBucket(node.id);
                    }
                  }}
                >
                  <title>{`${node.label}: ${node.count.toLocaleString()} (click to filter)`}</title>
                  <rect
                    width={NODE_WIDTH}
                    height={NODE_HEIGHT}
                    rx={8}
                    fill={colors.fill}
                    stroke={colors.stroke}
                    strokeWidth={isActive || isNodeHl ? 2 : 1.2}
                  />
                  <rect width={3} height={NODE_HEIGHT} rx={2} fill={colors.stroke} />
                  <text
                    x={10}
                    y={18}
                    fontSize={10}
                    fill="currentColor"
                    className="text-muted"
                  >
                    {SHORT_SANKEY_LABELS[node.id] ?? node.label.slice(0, 21)}
                  </text>
                  <text
                    x={10}
                    y={37}
                    fontSize={14}
                    fontWeight={700}
                    fill="currentColor"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                    className="text-primary"
                  >
                    {node.count.toLocaleString()}
                  </text>
                </g>
              );
            })}
          </svg>
          {breakdownNodeId && breakdownItems.length > 0 && (
            <div
              data-testid="sankey-breakdown-tooltip"
              className="mt-1.5 rounded-md border border-default bg-subtle px-2.5 py-1.5 flex flex-wrap items-center gap-1.5 text-xs"
            >
              <span className="font-semibold text-primary">
                {JOURNEY_BUCKET_LABELS[breakdownNodeId] ?? breakdownNodeId}:
              </span>
              {breakdownItems.map((item) => {
                const display = ENUM_DISPLAY_LABELS[item.label] ? formatEnumLabel(item.label) : item.label;
                const clickable = Boolean(onSelectBreakdownFilter && (item.exclusionCode || item.qaBand));
                return clickable ? (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() =>
                      onSelectBreakdownFilter?.({
                        bucket: breakdownNodeId,
                        exclusionCode: item.exclusionCode,
                        qaBand: item.qaBand,
                      })
                    }
                    className="px-1.5 py-0.5 rounded border border-default bg-surface text-primary hover:border-[var(--accent-primary)] cursor-pointer"
                  >
                    {display}: <strong>{item.count.toLocaleString()}</strong>
                  </button>
                ) : (
                  <span key={item.key} className="px-1.5 py-0.5 rounded border border-default bg-surface text-secondary">
                    {display}: <strong className="text-primary">{item.count.toLocaleString()}</strong>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
