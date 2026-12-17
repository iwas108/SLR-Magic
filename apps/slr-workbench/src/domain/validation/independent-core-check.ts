import { deriveCodingVariables } from '../coding/derive';
import { isEdgeDtCodebook } from '../coding/generic-consistency-dsl';
import { RUNTIME_DIMENSIONS_V2, V2_DEFAULT_TIER_ORDER } from '../coding/derive-v2-constants';
import { isStage4FieldItemList, type Stage4Payload } from '../coding/types';
import type { CodebookDef } from '../coding/validate';
import { computeCategoricalKappa, getSingleChoiceCode, round4 } from './coding-item-comparison';
import type {
  ExclusionCandidateRecord,
  IndependentCoreAgreementReport,
  IndependentCoreCheckState,
  IndependentCoreDisagreement,
  IndependentCoreExcludedRecord,
  IndependentCoreMemberStatus,
  IndependentCoreMetricRow,
} from './types';

export type {
  ExclusionCandidateRecord,
  IndependentCoreAgreementReport,
  IndependentCoreCheckState,
  IndependentCoreDisagreement,
  IndependentCoreExcludedRecord,
  IndependentCoreMemberStatus,
  IndependentCoreMetricRow,
};

export const INDEPENDENT_CORE_FIELD_IDS = [
  'hardware_units',
  'runtime_measurements',
  'topology',
  'test_setting',
  'physical_twin_type',
] as const;

export const INDEPENDENT_CORE_SINGLE_CHOICE_FIELDS = [
  'topology',
  'test_setting',
  'physical_twin_type',
] as const;

export function resolveCoreFieldIds(codebook: CodebookDef): readonly string[] {
  if (isEdgeDtCodebook(codebook)) return INDEPENDENT_CORE_FIELD_IDS;
  const required = (codebook.fields ?? []).filter((f) => !f.optional).map((f) => f.id);
  const chosen = required.length > 0 ? required : (codebook.fields ?? []).map((f) => f.id);
  return chosen.slice(0, 5);
}

export const INDEPENDENT_CORE_SINGLE_CHOICE_LABELS: Readonly<Record<string, string>> = {
  topology: 'Topology',
  test_setting: 'Test setting',
  physical_twin_type: 'Physical twin type',
};

export interface ExclusionQueryMatchResult {
  readonly matched: ReadonlyArray<{ readonly query: string; readonly record: ExclusionCandidateRecord }>;
  readonly alreadyInPilot: ReadonlyArray<{ readonly query: string; readonly record: ExclusionCandidateRecord }>;
  readonly unmatchedQueries: readonly string[];
  readonly ambiguousQueries: ReadonlyArray<{
    readonly query: string;
    readonly matches: readonly ExclusionCandidateRecord[];
  }>;
}

export type IndependentCoreMetricCategory =
  | 'RMN_OVERALL'
  | 'RMN_DIMENSION'
  | 'SINGLE_CHOICE'
  | 'HARDWARE_HOST';

export interface IndependentCorePairInput {
  readonly recordId: string;
  readonly recordTitle: string;
  readonly humanCodingId: string;
  readonly humanCreatedAt: string;
  readonly humanStatus: string;
  readonly humanPayload: Stage4Payload;
  readonly aiCodingId: string;
  readonly aiCreatedAt: string;
  readonly aiPayload: Stage4Payload;
}

function findByIdToken(
  candidates: readonly ExclusionCandidateRecord[],
  rawQuery: string
): readonly ExclusionCandidateRecord[] | null {
  const parenMatch = /\(([A-Z0-9]{6,})\)/i.exec(rawQuery);
  const directMatch = !parenMatch ? /\b([A-Z0-9]{8,})\b/.exec(rawQuery) : null;
  const token = (parenMatch?.[1] ?? directMatch?.[1] ?? '').toUpperCase();
  if (!token) return null;
  return candidates.filter(
    (c) => c.id.toUpperCase() === token || c.id.toUpperCase().endsWith(token)
  );
}

function findQueryHits(
  pool: readonly ExclusionCandidateRecord[],
  query: string
): readonly ExclusionCandidateRecord[] {
  const idHits = findByIdToken(pool, query);
  if (idHits && idHits.length > 0) return idHits;
  const tokens = query.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 0);
  if (tokens.length === 0) return [];
  return pool.filter((c) => {
    const hay = `${c.id} ${c.shortId} ${c.authors} ${c.title} ${c.venue} ${c.doi ?? ''} ${c.year ?? ''}`.toLowerCase();
    return tokens.every((t) => hay.includes(t));
  });
}

export function matchExclusionQueries(
  candidates: readonly ExclusionCandidateRecord[],
  queries: readonly string[],
  pilotExcluded: readonly ExclusionCandidateRecord[] = []
): ExclusionQueryMatchResult {
  const matched: Array<{ query: string; record: ExclusionCandidateRecord }> = [];
  const alreadyInPilot: Array<{ query: string; record: ExclusionCandidateRecord }> = [];
  const unmatchedQueries: string[] = [];
  const ambiguousQueries: Array<{ query: string; matches: readonly ExclusionCandidateRecord[] }> = [];

  for (const raw of queries) {
    const query = raw.trim();
    if (!query) continue;

    const hits = findQueryHits(candidates, query);
    if (hits.length === 1 && hits[0]) {
      matched.push({ query, record: hits[0] });
    } else if (hits.length === 0) {
      const pilotHits = findQueryHits(pilotExcluded, query);
      if (pilotHits.length > 0) {
        for (const p of pilotHits) alreadyInPilot.push({ query, record: p });
      } else {
        unmatchedQueries.push(query);
      }
    } else {
      ambiguousQueries.push({ query, matches: hits });
    }
  }

  return { matched, alreadyInPilot, unmatchedQueries, ambiguousQueries };
}

export function extractTwinHostTierRoleSignature(payload: Stage4Payload): string {
  const hw = payload.fields?.['hardware_units'];
  if (!hw || !isStage4FieldItemList(hw) || hw.status !== 'CODED') return 'NONE';
  const entries = new Set<string>();
  for (const it of hw.items) {
    const role = String(it.role ?? '').trim().toUpperCase();
    if (role !== 'TWIN_HOST') continue;
    const tier = String(it.tier ?? '').trim().toUpperCase() || 'NR';
    entries.add(`${tier}:${role}`);
  }
  if (entries.size === 0) return 'NONE';
  return Array.from(entries)
    .sort((a, b) => {
      const tierA = a.split(':')[0] ?? '';
      const tierB = b.split(':')[0] ?? '';
      const idxA = V2_DEFAULT_TIER_ORDER.indexOf(tierA);
      const idxB = V2_DEFAULT_TIER_ORDER.indexOf(tierB);
      if (idxA !== -1 && idxB !== -1 && idxA !== idxB) return idxA - idxB;
      if (idxA !== -1 && idxB === -1) return -1;
      if (idxA === -1 && idxB !== -1) return 1;
      return a.localeCompare(b);
    })
    .join('; ');
}

function buildMetricRow(params: {
  metricId: string;
  metricLabel: string;
  category: IndependentCoreMetricCategory;
  pairs: ReadonlyArray<{ readonly a: string; readonly b: string }>;
}): IndependentCoreMetricRow {
  const n = params.pairs.length;
  let agreedCount = 0;
  for (const p of params.pairs) {
    if (p.a === p.b) agreedCount += 1;
  }
  const disagreementsCount = n - agreedCount;
  const agreementRate = n > 0 ? round4(agreedCount / n) : 1;
  const cohensKappa = n > 0 ? computeCategoricalKappa(params.pairs) : null;
  return {
    metricId: params.metricId,
    metricLabel: params.metricLabel,
    category: params.category,
    n,
    agreedCount,
    agreementRate,
    cohensKappa,
    disagreementsCount,
    status: disagreementsCount === 0 ? 'VERIFIED' : 'NEEDS_REVIEW',
  };
}

interface ExtractedCoreValues {
  readonly recordId: string;
  readonly recordTitle: string;
  readonly rmn: Readonly<Record<string, string>>;
  readonly singleChoice: Readonly<Record<string, string>>;
  readonly lowestEdgeTwinTier: string;
  readonly twinHostTierRole: string;
}

export function extractCoreValues(
  pair: IndependentCorePairInput,
  codebook: CodebookDef
): { readonly ai: ExtractedCoreValues; readonly human: ExtractedCoreValues } {
  const aiDerived = deriveCodingVariables(pair.aiPayload, codebook);
  const huDerived = deriveCodingVariables(pair.humanPayload, codebook);
  const mapSide = (
    payload: Stage4Payload,
    derived: ReturnType<typeof deriveCodingVariables>
  ): ExtractedCoreValues => {
    const rmn: Record<string, string> = {};
    for (const dim of RUNTIME_DIMENSIONS_V2) {
      rmn[dim] = String(derived[`status_${dim}`] ?? 'N');
    }
    const singleChoice: Record<string, string> = {};
    for (const fid of INDEPENDENT_CORE_SINGLE_CHOICE_FIELDS) {
      singleChoice[fid] = getSingleChoiceCode(payload, fid);
    }
    return {
      recordId: pair.recordId,
      recordTitle: pair.recordTitle,
      rmn,
      singleChoice,
      lowestEdgeTwinTier: String(derived.lowest_edge_twin_tier ?? derived.lowest_twin_tier ?? 'NR'),
      twinHostTierRole: extractTwinHostTierRoleSignature(payload),
    };
  };
  return { ai: mapSide(pair.aiPayload, aiDerived), human: mapSide(pair.humanPayload, huDerived) };
}

export function computeIndependentCoreAgreement(
  codebook: CodebookDef,
  pairs: readonly IndependentCorePairInput[],
  totalSamplePapers: number
): IndependentCoreAgreementReport {
  const pendingBlindPapers = Math.max(0, totalSamplePapers - pairs.length);
  const extracted = pairs.map((p) => extractCoreValues(p, codebook));
  const metrics: IndependentCoreMetricRow[] = [];
  const disagreements: IndependentCoreDisagreement[] = [];

  const recordMetric = (
    metricId: string,
    metricLabel: string,
    category: IndependentCoreMetricCategory,
    getter: (vals: ExtractedCoreValues) => string
  ) => {
    const pairVals = extracted.map((e) => {
      const a = getter(e.ai);
      const b = getter(e.human);
      if (a !== b) {
        disagreements.push({
          recordId: e.ai.recordId,
          shortId: e.ai.recordId.slice(-8),
          recordTitle: e.ai.recordTitle,
          metricId,
          metricLabel,
          humanValue: b,
          aiValue: a,
        });
      }
      return { a, b };
    });
    metrics.push(buildMetricRow({ metricId, metricLabel, category, pairs: pairVals }));
  };

  const pooledRmnPairs: Array<{ a: string; b: string }> = [];
  for (const e of extracted) {
    for (const dim of RUNTIME_DIMENSIONS_V2) {
      pooledRmnPairs.push({ a: e.ai.rmn[dim] ?? 'N', b: e.human.rmn[dim] ?? 'N' });
    }
  }
  metrics.push(
    buildMetricRow({
      metricId: 'rmn_overall',
      metricLabel: `R/M/N across all ${RUNTIME_DIMENSIONS_V2.length} dimensions (${RUNTIME_DIMENSIONS_V2.length} x ${pairs.length})`,
      category: 'RMN_OVERALL',
      pairs: pooledRmnPairs,
    })
  );

  for (const dim of RUNTIME_DIMENSIONS_V2) {
    recordMetric(`status_${dim}`, `R/M/N: ${dim}`, 'RMN_DIMENSION', (v) => v.rmn[dim] ?? 'N');
  }
  for (const fid of INDEPENDENT_CORE_SINGLE_CHOICE_FIELDS) {
    const label = INDEPENDENT_CORE_SINGLE_CHOICE_LABELS[fid] ?? fid;
    recordMetric(fid, label, 'SINGLE_CHOICE', (v) => v.singleChoice[fid] ?? 'NR');
  }
  recordMetric('lowest_edge_twin_tier', 'Twin host lowest edge tier (derived)', 'HARDWARE_HOST', (v) => v.lowestEdgeTwinTier);
  recordMetric('twin_host_tier_role', 'Hardware units: TWIN_HOST tier + role', 'HARDWARE_HOST', (v) => v.twinHostTierRole);

  return { totalSamplePapers, pairedPapers: pairs.length, pendingBlindPapers, metrics, disagreements };
}
