import type {
  MethodsLogIndependentCoreAudit,
  MethodsLogIndependentCoreSampleAudit,
} from '../reporting/validation-results-independent-core';
import { RUNTIME_DIMENSIONS_V2 } from '../coding/derive-v2-constants';
import { escapeCsv } from '../coding/exports-columns';
import type { CodebookDef } from '../coding/validate';
import {
  extractCoreValues,
  INDEPENDENT_CORE_SINGLE_CHOICE_LABELS,
  type IndependentCoreAgreementReport,
  type IndependentCorePairInput,
} from './independent-core-check';
import type { IndependentCoreRosterEntry } from './independent-core-replacement';

export type { MethodsLogIndependentCoreAudit, MethodsLogIndependentCoreSampleAudit };

export interface IndependentCoreExportMeta {
  readonly sampleId?: string;
  readonly sampleStatus?: 'ACTIVE' | 'SUPERSEDED';
  readonly supersededDecision?: string | null;
  readonly supersededAt?: string | null;
  readonly supersededReason?: string | null;
  readonly poolScope?: string | null;
  readonly poolFrozenAt?: string | null;
  readonly blindLocked?: boolean;
}

function formatReplacementFor(entry: IndependentCoreRosterEntry | undefined): string {
  if (!entry || entry.replacesSampleOrder === null) return '';
  return `replacement for #${entry.replacesSampleOrder}`;
}

function metaValues(meta: IndependentCoreExportMeta | undefined): readonly string[] {
  return [
    meta?.sampleId ?? '',
    meta?.sampleStatus ?? 'ACTIVE',
    meta?.supersededDecision ?? '',
    meta?.supersededAt ?? '',
    meta?.supersededReason ?? '',
    meta?.poolScope ?? '',
    meta?.poolFrozenAt ?? '',
  ];
}

export function generateIndependentCoreSummaryCsv(
  seed: string,
  report: IndependentCoreAgreementReport,
  roster: readonly IndependentCoreRosterEntry[] = [],
  meta?: IndependentCoreExportMeta
): string {
  const metaHeaders = ['sample_id', 'sample_status', 'superseded_decision', 'superseded_at', 'superseded_reason', 'pool_scope', 'pool_frozen_at'];
  const mVals = metaValues(meta);
  const lines = [
    ['seed', ...metaHeaders, 'metric_id', 'metric_label', 'category', 'n', 'agreed_count', 'agreement_pct', 'cohens_kappa', 'disagreements_count', 'status'].join(','),
  ];
  if (meta?.blindLocked) {
    lines.push([
      seed, ...mVals, 'BLIND_LOCKED', 'Agreement hidden until all blind codings are saved',
      'BLIND_LOCKED', '0', '0', 'n/a', 'n/a', '0', 'BLIND_LOCKED',
    ].map(escapeCsv).join(','));
  } else {
    for (const m of report.metrics) {
      lines.push([
        seed, ...mVals, m.metricId, m.metricLabel, m.category, String(m.n), String(m.agreedCount),
        `${(m.agreementRate * 100).toFixed(1)}%`, m.cohensKappa !== null ? m.cohensKappa.toFixed(4) : 'n/a',
        String(m.disagreementsCount), m.status,
      ].map(escapeCsv).join(','));
    }
  }
  if (roster.length > 0) {
    lines.push('');
    lines.push([
      'seed', ...metaHeaders, 'sample_order', 'record_id', 'short_id', 'record_title', 'draw_role',
      'draw_status', 'replacement_for', 'replaces_record_id', 'population_source',
      'reason', 'drawn_at', 'withdrawn_at',
    ].join(','));
    for (const entry of roster) {
      lines.push([
        seed,
        ...mVals,
        String(entry.sampleOrder),
        entry.recordId,
        entry.shortId,
        entry.title,
        entry.drawRole,
        entry.drawStatus,
        formatReplacementFor(entry),
        entry.replacesRecordId ?? '',
        entry.populationSource ?? '',
        entry.reason ?? '',
        entry.drawnAt,
        entry.withdrawnAt ?? '',
      ].map(escapeCsv).join(','));
    }
  }
  return `${lines.join('\n')}\n`;
}

function appendPairMetricRows(
  lines: string[],
  seed: string,
  codebook: CodebookDef,
  pair: IndependentCorePairInput,
  entry: IndependentCoreRosterEntry | undefined,
  meta?: IndependentCoreExportMeta
): void {
  const { ai, human } = extractCoreValues(pair, codebook);
  const repFor = formatReplacementFor(entry);
  const mVals = metaValues(meta);
  const push = (metricId: string, metricLabel: string, hVal: string, aVal: string) => {
    lines.push([
      seed,
      ...mVals,
      entry ? String(entry.sampleOrder) : '',
      entry?.drawRole ?? 'ORIGINAL',
      entry?.drawStatus ?? 'ACTIVE',
      repFor,
      entry?.replacesRecordId ?? '',
      entry?.populationSource ?? '',
      entry?.reason ?? '',
      entry?.drawnAt ?? '',
      entry?.withdrawnAt ?? '',
      pair.recordId,
      pair.recordId.slice(-8),
      pair.recordTitle,
      pair.humanCodingId,
      pair.aiCodingId,
      metricId,
      metricLabel,
      hVal,
      aVal,
      hVal === aVal ? 'yes' : 'no',
    ].map(escapeCsv).join(','));
  };
  for (const dim of RUNTIME_DIMENSIONS_V2) {
    push(`status_${dim}`, `R/M/N: ${dim}`, human.rmn[dim] ?? 'N', ai.rmn[dim] ?? 'N');
  }
  for (const [fid, label] of Object.entries(INDEPENDENT_CORE_SINGLE_CHOICE_LABELS)) {
    push(fid, label, human.singleChoice[fid] ?? 'NR', ai.singleChoice[fid] ?? 'NR');
  }
  push('lowest_edge_twin_tier', 'Twin host lowest edge tier (derived)', human.lowestEdgeTwinTier, ai.lowestEdgeTwinTier);
  push('twin_host_tier_role', 'Hardware units: TWIN_HOST tier + role', human.twinHostTierRole, ai.twinHostTierRole);
}

export function generateIndependentCoreDetailCsv(
  seed: string,
  codebook: CodebookDef,
  pairs: readonly IndependentCorePairInput[],
  roster: readonly IndependentCoreRosterEntry[] = [],
  meta?: IndependentCoreExportMeta
): string {
  const metaHeaders = ['sample_id', 'sample_status', 'superseded_decision', 'superseded_at', 'superseded_reason', 'pool_scope', 'pool_frozen_at'];
  const mVals = metaValues(meta);
  const lines = [
    [
      'seed', ...metaHeaders, 'sample_order', 'draw_role', 'draw_status', 'replacement_for', 'replaces_record_id',
      'population_source', 'status_reason', 'drawn_at', 'withdrawn_at', 'record_id', 'short_id',
      'record_title', 'human_coding_id', 'ai_coding_id', 'metric_id', 'metric_label',
      'human_value', 'ai_value', 'agree',
    ].join(','),
  ];
  const pairByRecordId = new Map(pairs.map((p) => [p.recordId, p]));
  if (roster.length === 0) {
    if (!meta?.blindLocked) {
      for (const pair of pairs) {
        appendPairMetricRows(lines, seed, codebook, pair, undefined, meta);
      }
    }
    return `${lines.join('\n')}\n`;
  }

  for (const entry of roster) {
    const pair = pairByRecordId.get(entry.recordId);
    if (entry.drawStatus === 'WITHDRAWN_INELIGIBLE') {
      lines.push([
        seed, ...mVals, String(entry.sampleOrder), entry.drawRole, entry.drawStatus,
        formatReplacementFor(entry), entry.replacesRecordId ?? '', entry.populationSource ?? '',
        entry.reason ?? '', entry.drawnAt, entry.withdrawnAt ?? '',
        entry.recordId, entry.shortId, entry.title,
        '', '', 'SAMPLE_WITHDRAWAL', 'Withdrawn (ineligible)', '', '', 'n/a',
      ].map(escapeCsv).join(','));
      continue;
    }
    if (meta?.blindLocked) {
      lines.push([
        seed, ...mVals, String(entry.sampleOrder), entry.drawRole, entry.drawStatus,
        formatReplacementFor(entry), entry.replacesRecordId ?? '', entry.populationSource ?? '',
        entry.reason ?? '', entry.drawnAt, '',
        entry.recordId, entry.shortId, entry.title,
        '', '', 'BLIND_LOCKED', 'Pending completion of all blind codings', '', '', 'n/a',
      ].map(escapeCsv).join(','));
      continue;
    }
    if (pair) {
      appendPairMetricRows(lines, seed, codebook, pair, entry, meta);
      continue;
    }
    lines.push([
      seed, ...mVals, String(entry.sampleOrder), entry.drawRole, entry.drawStatus,
      formatReplacementFor(entry), entry.replacesRecordId ?? '', entry.populationSource ?? '',
      entry.reason ?? '', entry.drawnAt, '',
      entry.recordId, entry.shortId, entry.title,
      '', '', 'PENDING_PAIRING', 'Pending blind coding or AI extraction', '', '', 'n/a',
    ].map(escapeCsv).join(','));
  }
  return `${lines.join('\n')}\n`;
}
