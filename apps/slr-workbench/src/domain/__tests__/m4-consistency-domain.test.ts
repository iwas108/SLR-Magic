import { describe, expect, it } from 'vitest';
import {
  dedupeEdgeCases,
  formatEdgeCaseSeverityLabel,
  formatEdgeCaseSourceLabel,
  validateEdgeCaseEntry,
} from '@/domain/consistency/edge-case-library';
import {
  buildTfIdfVectors,
  cosineSimilarityDense,
  cosineSimilaritySparse,
  findBoundaryTraps,
  formatTrapKindLabel,
  tokenizeForTfIdf,
} from '@/domain/consistency/trap-finder';
import {
  scoreInterModelMatrix,
  scoreIntraModelStability,
} from '@/domain/consistency/consistency-bench';
import {
  DEFAULT_ROLLING_QC_CONFIG,
  drawDeterministicRollingQcSample,
  evaluateRollingQcBatch,
  evaluateRollingQcTrend,
  formatRollingQcAlertLabel,
  normalizeRollingQcConfig,
  type RollingQcBatch,
  type RollingQcItem,
} from '@/domain/consistency/rolling-qc-policy';

describe('M4 domain — edge cases, trap finder, consistency bench & rolling QC', () => {
  it('validates, formats, and deduplicates edge cases with severity upgrades', () => {
    for (const s of ['MANUAL_PIN', 'PROMPT_LAB_FAILURE', 'CONSISTENCY_DISAGREEMENT', 'HUMAN_AI_CONFLICT', 'TRAP_FINDER'] as const) {
      expect(formatEdgeCaseSourceLabel(s).length).toBeGreaterThan(3);
    }
    for (const sev of ['HIGH', 'MEDIUM', 'LOW'] as const) {
      expect(formatEdgeCaseSeverityLabel(sev).length).toBeGreaterThan(2);
    }
    expect(validateEdgeCaseEntry(null, 'p1', 'e1', '2026-01-01').ok).toBe(false);
    expect(validateEdgeCaseEntry([], 'p1', 'e1', '2026-01-01').ok).toBe(false);
    expect(validateEdgeCaseEntry({ projectId: 'p2', title: 'T' }, 'p1', 'e1', '2026-01-01').ok).toBe(false);
    expect(validateEdgeCaseEntry({ title: '' }, 'p1', 'e1', '2026-01-01').ok).toBe(false);
    expect(validateEdgeCaseEntry({ title: 'T', expectedDecision: 'BAD' }, 'p1', 'e1', '2026-01-01').ok).toBe(false);

    const e1 = validateEdgeCaseEntry({
      recordId: 'r1', title: 'Boundary Study', abstract: '', stage: 'STAGE_1',
      source: 'MANUAL_PIN', severity: 'LOW', tags: ['a'], expectedDecision: null,
    }, 'p1', 'e1', '2026-01-01');
    const e2 = validateEdgeCaseEntry({
      recordId: 'r1', title: 'Boundary Study', abstract: 'Clinical cohort', stage: 'STAGE_1',
      source: 'TRAP_FINDER', severity: 'HIGH', tags: ['b', ''], expectedDecision: 'INCLUDE',
    }, 'p1', 'e2', '2026-01-01');
    const e3 = validateEdgeCaseEntry({
      title: 'Title Only', stage: 'BAD_STAGE', source: 'BAD_SOURCE', severity: 'BAD_SEV', expectedDecision: 'EXCLUDE',
    }, 'p1', 'e3', '2026-01-01');
    const e4 = validateEdgeCaseEntry({
      recordId: 'r1', title: 'Boundary Study', abstract: '', stage: 'STAGE_1',
      source: 'MANUAL_PIN', severity: 'LOW', tags: ['c'], reason: '', pinnedAt: '',
    }, 'p1', 'e4', '');
    const e5 = validateEdgeCaseEntry({
      id: ' ', recordId: ' ', title: 'With Spaces', abstract: 'Abs', tags: 'not-array',
    }, 'p1', 'e5', '2026-01-01');
    expect(e1.ok && e2.ok && e3.ok && e4.ok && e5.ok).toBe(true);
    if (e1.ok && e2.ok && e3.ok && e4.ok) {
      const res = dedupeEdgeCases([e1.value], [e2.value, e3.value, e4.value]);
      expect(res.addedCount).toBe(1);
      expect(res.merged).toHaveLength(2);
      expect(res.merged[0]?.severity).toBe('HIGH');
      expect(res.merged[0]?.tags).toEqual(['a', 'b', 'c']);
      const keepHigh = dedupeEdgeCases([e2.value], [e1.value]);
      expect(keepHigh.merged[0]?.severity).toBe('HIGH');
    }
  });

  it('finds near-miss and ambiguous boundary traps via TF-IDF and hybrid embeddings', () => {
    expect(formatTrapKindLabel('NEAR_MISS_FN')).toContain('false negative');
    expect(formatTrapKindLabel('NEAR_MISS_FP')).toContain('false positive');
    expect(formatTrapKindLabel('AMBIGUOUS_BOUNDARY')).toContain('Ambiguous');
    expect(tokenizeForTfIdf('The biomarker study and 42')).toEqual(['biomarker']);
    expect(cosineSimilarityDense([], [1])).toBe(0);
    expect(cosineSimilarityDense([0, 0], [0, 0])).toBe(0);

    const vecs = buildTfIdfVectors([
      { id: '1', text: 'biomarker clinical trial cardiac' },
      { id: '2', text: 'mouse preclinical animal cardiac' },
    ]);
    expect(cosineSimilaritySparse(vecs.get('1')!, vecs.get('2')!)).toBeGreaterThan(0);
    expect(cosineSimilaritySparse(new Map(), vecs.get('1')!)).toBe(0);

    const positives = [{ id: 'p1', title: 'Clinical biomarker trial', abstract: 'Prospective human biomarker cohort' }];
    const negatives = [{ id: 'n1', title: 'Murine animal study', abstract: 'Preclinical mouse editorial' }];
    const candidates = [
      { id: 'c1', title: 'Human biomarker cardiac study', abstract: 'Prospective trial', currentLabel: 'EXCLUDE' as const },
      { id: 'c2', title: 'Mouse preclinical biomarker', abstract: 'Animal cardiac', currentLabel: 'INCLUDE' as const },
      { id: 'c3', title: 'Cardiac biomarker animal vs human', abstract: 'Prospective mouse', currentLabel: null },
    ];
    expect(findBoundaryTraps({ positives: [], negatives: [], candidates })).toEqual([]);
    expect(findBoundaryTraps({ positives, negatives: [], candidates: [{ id: 'u1', title: 'Unrelated astrophysics', abstract: 'Galaxy', currentLabel: null }] })).toEqual([]);
    expect(findBoundaryTraps({ positives, negatives: [], candidates: [{ id: 'u2', title: 'Biomarker cohort', abstract: 'Prospective', currentLabel: null }], limit: 1 })).toHaveLength(1);
    const tfidfTraps = findBoundaryTraps({ positives, negatives, candidates, limit: 10 });
    expect(tfidfTraps.map((t) => t.trapKind)).toEqual(expect.arrayContaining(['NEAR_MISS_FN', 'NEAR_MISS_FP', 'AMBIGUOUS_BOUNDARY']));
    expect(tfidfTraps.every((t) => t.scoringMode === 'TF_IDF')).toBe(true);

    const dense = new Map<string, readonly number[]>([
      ['p1', [1, 0]], ['n1', [0, 1]], ['c1', [0.9, 0.1]], ['c2', [0.1, 0.9]], ['c3', [0.7, 0.7]],
    ]);
    const hybrid = findBoundaryTraps({ positives, negatives, candidates, denseVectorsById: dense });
    expect(hybrid.every((t) => t.scoringMode === 'HYBRID_EMBEDDING')).toBe(true);
    const hybridPosOnly = findBoundaryTraps({ positives, negatives: [], candidates, denseVectorsById: new Map([['p1', [1, 0]], ['c1', [0.9, 0.1]]]) });
    expect(hybridPosOnly.some((t) => t.scoringMode === 'HYBRID_EMBEDDING')).toBe(true);
    const badDense = findBoundaryTraps({ positives, negatives: [], candidates, denseVectorsById: new Map([['p1', [1, 0]], ['c1', [1]]]) });
    expect(badDense.length).toBeGreaterThan(0);
    const emptyDense = findBoundaryTraps({ positives, negatives: [], candidates, denseVectorsById: new Map([['p1', []], ['c1', []]]) });
    expect(emptyDense.length).toBeGreaterThan(0);
    const negHybrid = findBoundaryTraps({ positives: [], negatives, candidates, denseVectorsById: new Map([['n1', [0, 1]], ['c2', [0.1, 0.9]]]) });
    expect(negHybrid.some((t) => t.scoringMode === 'HYBRID_EMBEDDING')).toBe(true);
  });

  it('scores intra-model R-run stability and inter-model K-model matrices', () => {
    const intra = scoreIntraModelStability({
      modelProfileId: 'm1', modelLabel: 'Alpha', repeatCount: 3, temperatureUsed: 0.2,
      items: [
        { itemId: '1', title: 'Stable Paper', expectedDecision: 'INCLUDE', votes: ['INCLUDE', 'INCLUDE', 'INCLUDE'], totalCostUsd: 0, totalDurationMs: 30 },
        { itemId: '2', title: 'Flipping Paper', expectedDecision: 'INCLUDE', votes: ['INCLUDE', 'EXCLUDE', 'UNPARSEABLE'], totalCostUsd: 0.01, totalDurationMs: 40 },
        { itemId: '3', title: 'Single Vote', votes: ['UNPARSEABLE'], totalCostUsd: 0, totalDurationMs: 5 },
        { itemId: '4', title: 'Empty Votes', votes: [], totalCostUsd: 0, totalDurationMs: 0 },
      ],
    });
    expect(intra.exactStabilityRate).toBe(0.5);
    expect(intra.unstableItemIds).toEqual(['2', '3']);
    expect(scoreIntraModelStability({ modelProfileId: 'm1', modelLabel: 'A', repeatCount: 2, temperatureUsed: 0, items: [] }).exactStabilityRate).toBe(0);

    const inter = scoreInterModelMatrix({
      profiles: [
        { id: 'm1', label: 'Alpha', provider: 'OLLAMA', peerClass: 'local-7b' },
        { id: 'm2', label: 'Beta', provider: 'LOCAL_OPENAI', peerClass: 'local-7b' },
      ],
      items: [
        {
          itemId: '1', title: 'Clear Include', expectedDecision: 'INCLUDE',
          votesByModel: { m1: { decision: 'INCLUDE', costUsd: 0, durationMs: 10 }, m2: { decision: 'INCLUDE', costUsd: 0, durationMs: 12 } },
        },
        {
          itemId: '2', title: 'Disagree', expectedDecision: 'EXCLUDE',
          votesByModel: { m1: { decision: 'INCLUDE', costUsd: 0, durationMs: 10 }, m2: { decision: 'EXCLUDE', costUsd: 0, durationMs: 12 } },
        },
        {
          itemId: '3', title: 'Missing Vote', expectedDecision: null,
          votesByModel: { m1: { decision: 'UNPARSEABLE', costUsd: 0, durationMs: 5 } },
        },
      ],
    });
    expect(inter.samePeerClassEligible).toBe(true);
    expect(inter.disagreementItemIds).toEqual(['2', '3']);
    expect(inter.pairwiseMatrix[0]?.disagreementCount).toBe(1);
    expect(inter.modelScoreboard[1]?.f1VsGroundTruth).toBe(1);
    const interEmpty = scoreInterModelMatrix({
      profiles: [
        { id: 'm1', label: 'A', provider: 'OLLAMA', peerClass: 'small' },
        { id: 'm2', label: 'B', provider: 'OPENAI', peerClass: 'frontier' },
      ],
      items: [],
    });
    expect(interEmpty.samePeerClassEligible).toBe(false);
    expect(interEmpty.unanimousAgreementRate).toBe(0);
  });

  it('validates Rolling QC config, draws deterministic samples, and flags drift alerts', () => {
    expect(normalizeRollingQcConfig(null).ok).toBe(true);
    expect(normalizeRollingQcConfig([]).ok).toBe(false);
    expect(normalizeRollingQcConfig({ sampleRatePct: 20, minBatchSize: 3, minAgreementThreshold: 0.8, maxFalseNegativeRate: 0.1 }).ok).toBe(true);
    expect(normalizeRollingQcConfig({ sampleRatePct: 0 }).ok).toBe(false);
    expect(normalizeRollingQcConfig({ minAgreementThreshold: 2 }).ok).toBe(false);
    for (const st of ['PENDING', 'HEALTHY', 'WARNING', 'DRIFT_ALERT'] as const) {
      expect(formatRollingQcAlertLabel(st).length).toBeGreaterThan(3);
    }

    const pool = ['a', 'b', 'c', 'd', 'e'];
    expect(drawDeterministicRollingQcSample([], 2, 's')).toEqual([]);
    expect(drawDeterministicRollingQcSample(pool, 2, '')).toHaveLength(2);
    expect(drawDeterministicRollingQcSample(pool, 3, 'seed-1')).toEqual(
      drawDeterministicRollingQcSample(pool, 3, 'seed-1')
    );

    const onlyExclude: RollingQcItem[] = [
      { recordId: 'e1', title: 'Ex', abstract: '', aiDecision: 'EXCLUDE', humanDecision: 'EXCLUDE' },
    ];
    expect(evaluateRollingQcBatch(onlyExclude, DEFAULT_ROLLING_QC_CONFIG).fnRate).toBe(0);

    const baseItems: RollingQcItem[] = [
      { recordId: '1', title: 'P1', abstract: '', aiDecision: 'INCLUDE', humanDecision: null },
      { recordId: '2', title: 'P2', abstract: '', aiDecision: 'EXCLUDE', humanDecision: null },
    ];
    expect(evaluateRollingQcBatch(baseItems, DEFAULT_ROLLING_QC_CONFIG).alertStatus).toBe('PENDING');

    const healthy: RollingQcItem[] = [
      { recordId: '1', title: 'P1', abstract: '', aiDecision: 'INCLUDE', humanDecision: 'INCLUDE' },
      { recordId: '2', title: 'P2', abstract: '', aiDecision: 'EXCLUDE', humanDecision: 'EXCLUDE' },
    ];
    expect(evaluateRollingQcBatch(healthy, DEFAULT_ROLLING_QC_CONFIG).alertStatus).toBe('HEALTHY');

    const warn: RollingQcItem[] = [
      ...healthy,
      { recordId: '3', title: 'P3', abstract: '', aiDecision: 'INCLUDE', humanDecision: 'EXCLUDE' },
    ];
    expect(evaluateRollingQcBatch(warn, { ...DEFAULT_ROLLING_QC_CONFIG, minAgreementThreshold: 0.65 }).alertStatus).toBe('WARNING');

    const drift: RollingQcItem[] = [
      { recordId: '1', title: 'P1', abstract: '', aiDecision: 'EXCLUDE', humanDecision: 'INCLUDE' },
      { recordId: '2', title: 'P2', abstract: '', aiDecision: 'EXCLUDE', humanDecision: 'EXCLUDE' },
    ];
    const driftSummary = evaluateRollingQcBatch(drift, DEFAULT_ROLLING_QC_CONFIG);
    expect(driftSummary.alertStatus).toBe('DRIFT_ALERT');

    const batch: RollingQcBatch = {
      id: 'b1', projectId: 'p1', stage: 'STAGE_1', seed: 's1', status: 'COMPLETED',
      createdAt: '2026-01-01', items: drift, summary: driftSummary,
    };
    const trend = evaluateRollingQcTrend([batch], DEFAULT_ROLLING_QC_CONFIG);
    expect(trend.driftDetected).toBe(true);

    const earlyItems: RollingQcItem[] = [
      { recordId: '1', title: 'P1', abstract: '', aiDecision: 'EXCLUDE', humanDecision: 'INCLUDE' },
      { recordId: '2', title: 'P2', abstract: '', aiDecision: 'INCLUDE', humanDecision: null },
      { recordId: '3', title: 'P3', abstract: '', aiDecision: 'INCLUDE', humanDecision: null },
      { recordId: '4', title: 'P4', abstract: '', aiDecision: 'INCLUDE', humanDecision: null },
      { recordId: '5', title: 'P5', abstract: '', aiDecision: 'INCLUDE', humanDecision: null },
    ];
    const earlySummary = evaluateRollingQcBatch(earlyItems, { ...DEFAULT_ROLLING_QC_CONFIG, minBatchSize: 5 });
    expect(earlySummary.alertStatus).toBe('WARNING');
    expect(earlySummary.alertMessage).toContain('Early warning');
  });
});
