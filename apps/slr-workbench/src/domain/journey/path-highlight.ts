import type { JourneyBucketId, JourneyFlowGraph, JourneyRecordRowDto } from './types';

export interface JourneyGraphHighlight {
  readonly activeNodes: ReadonlySet<JourneyBucketId>;
  readonly activeLinks: ReadonlySet<string>;
}

export interface SankeyBreakdownItem {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly exclusionCode?: string;
  readonly qaBand?: 'HIGH' | 'MODERATE' | 'LOW';
}

export function deriveHighlightedJourneyGraph(
  row: JourneyRecordRowDto | null,
  flow: JourneyFlowGraph | null
): JourneyGraphHighlight {
  if (!row || !flow) {
    return { activeNodes: new Set(), activeLinks: new Set() };
  }
  const presentNodes = new Set(flow.nodes.map((n) => n.id));
  const activeNodes = new Set<JourneyBucketId>();
  for (const b of row.buckets) {
    if (presentNodes.has(b)) activeNodes.add(b);
  }
  if (presentNodes.has(row.terminalBucket)) {
    activeNodes.add(row.terminalBucket);
  }

  const activeLinks = new Set<string>();
  for (const lk of flow.links) {
    if (activeNodes.has(lk.from) && activeNodes.has(lk.to)) {
      activeLinks.add(lk.id);
    }
  }
  return { activeNodes, activeLinks };
}

export function getSankeyNodeBreakdown(
  nodeId: JourneyBucketId,
  flow: JourneyFlowGraph | null
): readonly SankeyBreakdownItem[] {
  if (!flow) return [];
  const m = flow.prismaMetrics;

  if (nodeId === 'db_identified') {
    return (m.databaseBreakdown ?? []).map((b) => ({
      key: `db:${b.name}`,
      label: b.name,
      count: b.count,
    }));
  }
  if (nodeId === 'db_removed_pre') {
    const items: SankeyBreakdownItem[] = [];
    if (m.databaseDuplicatesRemoved > 0) {
      items.push({ key: 'pre:dupes', label: 'Import duplicates', count: m.databaseDuplicatesRemoved });
    }
    const auto = m.databaseAutomationRemoved ?? 0; // invariant-ok: optional PRISMA field
    if (auto > 0) items.push({ key: 'pre:auto', label: 'Automation removed', count: auto });
    const other = m.databaseOtherRemoved ?? 0; // invariant-ok: optional PRISMA field
    if (other > 0) items.push({ key: 'pre:other', label: 'Other pre-screen', count: other });
    return items;
  }
  if (nodeId === 'db_excluded_s1') {
    return m.stage1ExclusionReasons.map((r) => ({
      key: `s1:${r.code}`,
      label: `${r.code} · ${r.label}`,
      count: r.count,
      exclusionCode: r.code,
    }));
  }
  if (nodeId === 'db_not_retrieved') {
    return m.fulltextNotRetrievedReasons.map((r) => ({
      key: `nr:${r.reason}`,
      label: r.reason,
      count: r.count,
    }));
  }
  if (nodeId === 'db_excluded_s2') {
    return m.stage2ExclusionReasons.map((r) => ({
      key: `s2:${r.code}`,
      label: `${r.code} · ${r.label}`,
      count: r.count,
      exclusionCode: r.code,
    }));
  }
  if (nodeId === 'other_identified') {
    return (m.otherMethodsBreakdown ?? []).map((b) => ({
      key: `om:${b.name}`,
      label: b.name,
      count: b.count,
    }));
  }
  if (nodeId === 's3_appraised') {
    const out: SankeyBreakdownItem[] = [];
    if (m.qaBandCounts.high > 0) out.push({ key: 'qa:HIGH', label: 'QA: High', count: m.qaBandCounts.high, qaBand: 'HIGH' });
    if (m.qaBandCounts.moderate > 0) out.push({ key: 'qa:MODERATE', label: 'QA: Moderate', count: m.qaBandCounts.moderate, qaBand: 'MODERATE' });
    if (m.qaBandCounts.low > 0) out.push({ key: 'qa:LOW', label: 'QA: Low', count: m.qaBandCounts.low, qaBand: 'LOW' });
    return out;
  }
  return [];
}
