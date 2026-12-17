'use client';

import React from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import type { DedupeDecision } from '@/domain/identification/types';

export interface DuplicatesAuditTableProps {
  readonly decisions: readonly DedupeDecision[];
  readonly busy: boolean;
  readonly onSplitPair: (recordAId: string, recordBId: string) => void;
}

export function DuplicatesAuditTable({
  decisions,
  busy,
  onSplitPair,
}: DuplicatesAuditTableProps): React.ReactElement {
  const latestActionByPair = new Map<string, DedupeDecision['action']>();
  for (const d of decisions) {
    const key = d.recordAId < d.recordBId ? `${d.recordAId}::${d.recordBId}` : `${d.recordBId}::${d.recordAId}`;
    latestActionByPair.set(key, d.action);
  }

  return (
    <div className="h-full flex flex-col p-4">
      <h2 className="text-sm font-semibold mb-2">
        Deduplication Decision Audit Trail ({decisions.length})
      </h2>
      <div className="flex-1 min-h-0 border border-default rounded bg-surface overflow-y-auto">
        <table className="w-full text-xs text-left border-collapse">
          <thead className="sticky top-0 bg-subtle border-b border-default select-none">
            <tr>
              <th className="p-2.5 font-semibold text-muted">Action</th>
              <th className="p-2.5 font-semibold text-muted">Record A ← B</th>
              <th className="p-2.5 font-semibold text-muted">Reason</th>
              <th className="p-2.5 font-semibold text-muted text-right">Reverse</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-default">
            {decisions.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-6 text-center text-muted">
                  No human deduplication decisions recorded yet.
                </td>
              </tr>
            ) : (
              decisions.map((d) => {
                const pairKey = d.recordAId < d.recordBId ? `${d.recordAId}::${d.recordBId}` : `${d.recordBId}::${d.recordAId}`;
                const latestAction = latestActionByPair.get(pairKey);
                const isMerge = d.action === 'MERGE_B_INTO_A' || d.action === 'MERGE_A_INTO_B';
                const canSplit = isMerge && (latestAction === 'MERGE_B_INTO_A' || latestAction === 'MERGE_A_INTO_B');
                return (
                <tr key={d.id} className="hover:bg-subtle/50">
                  <td className="p-2.5">
                    <StatusBadge
                      status={
                        isMerge
                          ? 'include'
                          : d.action === 'SPLIT'
                            ? 'needs_review'
                            : 'neutral'
                      }
                      label={formatEnumLabel(d.action)}
                    />
                  </td>
                  <td className="p-2.5">
                    <code className="font-mono" data-identifier="true">
                      {d.recordAId.slice(-8)}
                    </code>{' '}
                    {d.action === 'MERGE_A_INTO_B' ? '→' : '←'}{' '}
                    <code className="font-mono" data-identifier="true">
                      {d.recordBId.slice(-8)}
                    </code>{' '}
                    ({Math.round(d.similarityScore * 100)} %)
                  </td>
                  <td className="p-2.5 text-primary">{d.reason}</td>
                  <td className="p-2.5 text-right">
                    {canSplit && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => onSplitPair(d.recordAId, d.recordBId)}
                        className="text-xs h-7"
                      >
                        <ArrowRightLeft className="h-3 w-3 mr-1" />
                        Split Pair
                      </Button>
                    )}
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
