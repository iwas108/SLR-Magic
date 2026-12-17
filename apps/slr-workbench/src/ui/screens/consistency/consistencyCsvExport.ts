import type { ConsistencyBenchRun } from '@/domain/consistency/consistency-bench';
import type { EdgeCaseEntry } from '@/domain/consistency/edge-case-library';
import type { RollingQcBatch } from '@/domain/consistency/rolling-qc-policy';

function csvCell(val: unknown): string {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadConsistencyJson(filename: string, data: unknown): void {
  triggerDownload(filename, JSON.stringify(data, null, 2), 'application/json;charset=utf-8');
}

export function exportEdgeCasesCsv(edgeCases: readonly EdgeCaseEntry[]): void {
  const header = ['id', 'stage', 'title', 'source', 'severity', 'expected_decision', 'reason', 'pinned_at'];
  const rows = edgeCases.map((e) => [e.id, e.stage, e.title, e.source, e.severity, e.expectedDecision ?? '', e.reason, e.pinnedAt]);
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
  triggerDownload('edge-cases.csv', csv, 'text/csv;charset=utf-8');
}

export function exportIntraRunCsv(run: Extract<ConsistencyBenchRun, { kind: 'INTRA_STABILITY' }>): void {
  const header = ['item_id', 'title', 'votes', 'majority_decision', 'flip_count', 'agreement_ratio', 'is_unstable'];
  const rows = run.intraReport.items.map((it) => [it.itemId, it.title, it.votes.join(' / '), it.majorityDecision, it.flipCount, it.agreementRatio, it.isUnstable]);
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
  triggerDownload(`intra-stability-${run.id}.csv`, csv, 'text/csv;charset=utf-8');
}

export function exportInterRunCsv(run: Extract<ConsistencyBenchRun, { kind: 'INTER_MATRIX' }>): void {
  const modelIds = run.interReport.modelProfileIds;
  const header = ['item_id', 'title', 'expected_decision', 'is_unanimous', 'majority_decision', ...modelIds.map((m) => `model_${m}`)];
  const rows = run.interReport.items.map((it) => [
    it.itemId, it.title, it.expectedDecision ?? '', it.isUnanimous, it.majorityDecision,
    ...modelIds.map((m) => it.decisionsByModel[m] ?? ''),
  ]);
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
  triggerDownload(`inter-matrix-${run.id}.csv`, csv, 'text/csv;charset=utf-8');
}

export function exportRollingQcBatchCsv(batch: RollingQcBatch): void {
  const header = ['record_id', 'title', 'stage', 'ai_decision', 'human_decision', 'human_rationale', 'reviewed_at'];
  const rows = batch.items.map((it) => [it.recordId, it.title, batch.stage, it.aiDecision, it.humanDecision ?? '', it.humanRationale ?? '', it.reviewedAt ?? '']);
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
  triggerDownload(`rolling-qc-${batch.seed}.csv`, csv, 'text/csv;charset=utf-8');
}
