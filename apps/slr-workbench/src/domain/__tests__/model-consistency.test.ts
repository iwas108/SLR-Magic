import { describe, expect, it } from 'vitest';
import {
  assertSamePeerClass,
  computeFleissKappa,
  computeKrippendorffAlphaNominal,
  computeModelConsistencyReport,
} from '../validation/model-consistency';

describe('model-consistency', () => {
  it('validates same peer class constraints strictly', () => {
    expect(assertSamePeerClass([{ id: 'm1', peerClass: 'local-30b' }]).ok).toBe(false);
    expect(
      assertSamePeerClass([
        { id: 'm1', peerClass: 'local-30b' },
        { id: 'm1', peerClass: 'local-30b' },
      ]).ok
    ).toBe(false);
    expect(
      assertSamePeerClass([
        { id: 'm1', peerClass: '' },
        { id: 'm2', peerClass: 'local-30b' },
      ]).ok
    ).toBe(false);
    expect(
      assertSamePeerClass([
        { id: 'm1', peerClass: 'local-30b' },
        { id: 'm2', peerClass: 'frontier-cloud' },
      ]).ok
    ).toBe(false);

    const okRes = assertSamePeerClass([
      { id: 'qwen', peerClass: 'Local-30B ' },
      { id: 'gemma', peerClass: 'local-30b' },
    ]);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) expect(okRes.value).toBe('local-30b');
  });

  it('computes Fleiss kappa and nominal Krippendorff alpha accurately (including missing ratings)', () => {
    expect(computeFleissKappa([])).toBeNull();
    expect(computeFleissKappa([['INCLUDE']])).toBeNull();
    expect(computeFleissKappa([['INCLUDE', 'INCLUDE'], ['INCLUDE']])).toBeNull();
    // Constant category across all subjects -> p_e = 1 -> null
    expect(
      computeFleissKappa([
        ['INCLUDE', 'INCLUDE', 'INCLUDE'],
        ['INCLUDE', 'INCLUDE', 'INCLUDE'],
      ])
    ).toBeNull();

    // Perfect split agreement across 2 subjects -> kappa = 1.0
    expect(
      computeFleissKappa([
        ['INCLUDE', 'INCLUDE', 'INCLUDE'],
        ['EXCLUDE', 'EXCLUDE', 'EXCLUDE'],
      ])
    ).toBe(1);

    // Partial agreement: P_bar = (1 + 1/3)/2 = 2/3, p_I = 5/6, p_E = 1/6, P_e = 26/36 = 13/18
    // kappa = (12/18 - 13/18) / (5/18) = -0.2
    expect(
      computeFleissKappa([
        ['INCLUDE', 'INCLUDE', 'INCLUDE'],
        ['INCLUDE', 'INCLUDE', 'EXCLUDE'],
      ])
    ).toBe(-0.2);

    expect(computeKrippendorffAlphaNominal([['INCLUDE', null]])).toBeNull();
    expect(
      computeKrippendorffAlphaNominal([
        ['INCLUDE', 'INCLUDE'],
        ['INCLUDE', 'INCLUDE'],
      ])
    ).toBeNull();

    const alphaWithMissing = computeKrippendorffAlphaNominal([
      ['INCLUDE', 'INCLUDE', null],
      ['EXCLUDE', 'EXCLUDE', 'EXCLUDE'],
      ['INCLUDE', 'EXCLUDE', 'INCLUDE'],
    ]);
    expect(alphaWithMissing).not.toBeNull();
    expect(alphaWithMissing!).toBeGreaterThan(0);
    expect(alphaWithMissing!).toBeLessThan(1);
  });

  it('computes full pairwise agreement, unanimous/disagreement lists, and quote-grounding scoreboard', () => {
    const report = computeModelConsistencyReport({
      modelProfileIds: ['qwen', 'gemma', 'llama'],
      proposals: [
        { paperId: 'p1', modelProfileId: 'qwen', decision: 'INCLUDE', schemaValid: true, groundingStatus: 'VERIFIED', verifiedQuoteCount: 2, totalQuoteCount: 2, costUsd: 0, durationMs: 100 },
        { paperId: 'p1', modelProfileId: 'gemma', decision: 'INCLUDE', schemaValid: true, groundingStatus: 'VERIFIED', verifiedQuoteCount: 2, totalQuoteCount: 2, costUsd: 0, durationMs: 200 },
        { paperId: 'p1', modelProfileId: 'llama', decision: 'INCLUDE', schemaValid: true, groundingStatus: 'PARTIAL', verifiedQuoteCount: 1, totalQuoteCount: 2, costUsd: 0, durationMs: 300 },
        { paperId: 'p2', modelProfileId: 'qwen', decision: 'EXCLUDE', schemaValid: true, groundingStatus: 'VERIFIED', verifiedQuoteCount: 1, totalQuoteCount: 1, costUsd: 0, durationMs: 100 },
        { paperId: 'p2', modelProfileId: 'gemma', decision: 'INCLUDE', schemaValid: true, groundingStatus: 'UNVERIFIED', verifiedQuoteCount: 0, totalQuoteCount: 1, costUsd: 0, durationMs: 200 },
        { paperId: 'p2', modelProfileId: 'llama', decision: 'EXCLUDE', schemaValid: true, groundingStatus: 'VERIFIED', verifiedQuoteCount: 1, totalQuoteCount: 1, costUsd: 0, durationMs: 300 },
      ],
    });

    expect(report.evaluatedPaperCount).toBe(2);
    expect(report.unanimousPaperIds).toEqual(['p1']);
    expect(report.disagreementPaperIds).toEqual(['p2']);
    expect(report.percentAgreement).toBe(0.5);
    expect(report.pairwiseAgreement).toHaveLength(3);
    expect(report.overallQuoteGroundingRate).toBe(roundRatio(7, 9));
    expect(report.quoteGroundingScoreboard[0]?.groundingRate).toBe(1);
  });
});

function roundRatio(num: number, den: number): number {
  return Math.round((num / den) * 10000) / 10000;
}
