import { describe, expect, it } from 'vitest';
import {
  computeLinearWeightedKappa,
  computeStage3ItemAgreement,
  computeStage3BandAgreement,
  generateStage3AgreementCsv,
  STAGE3_ITEM_KEYS,
  type Stage3ItemAgreementItem,
  type Stage3StudyScores,
} from '../stage3-agreement';

describe('stage3-agreement domain module', () => {
  it('computes linear weighted kappa with edge cases and degenerate handling', () => {
    // 1. Empty pairs
    const emptyRes = computeLinearWeightedKappa([]);
    expect(emptyRes).toEqual({ n: 0, percentAgreement: 0, kappa: 'NA' });

    // 2. n < 2
    const singleRes = computeLinearWeightedKappa([{ scoreA: 1.0, scoreB: 0.5 }]);
    expect(singleRes).toEqual({ n: 1, percentAgreement: 0, kappa: 'NA' });

    // 3. Degenerate: single category used across all ratings
    const singleCatRes = computeLinearWeightedKappa([
      { scoreA: 1.0, scoreB: 1.0 },
      { scoreA: 1.0, scoreB: 1.0 },
      { scoreA: 1.0, scoreB: 1.0 },
    ]);
    expect(singleCatRes).toEqual({ n: 3, percentAgreement: 100, kappa: 'NA' });

    // 4. Normal ratings with different scores
    const normalPairs = [
      { scoreA: 1.0, scoreB: 1.0 },
      { scoreA: 1.0, scoreB: 0.5 },
      { scoreA: 0.5, scoreB: 0.5 },
      { scoreA: 0.0, scoreB: 0.0 },
      { scoreA: 0.5, scoreB: 0.0 },
    ];
    const normalRes = computeLinearWeightedKappa(normalPairs);
    expect(normalRes.n).toBe(5);
    expect(normalRes.percentAgreement).toBe(60);
    expect(typeof normalRes.kappa).toBe('number');
    expect(normalRes.kappa).toBeGreaterThan(0);

    // 5. Complete disagreement
    const disagreePairs = [
      { scoreA: 1.0, scoreB: 0.0 },
      { scoreA: 0.0, scoreB: 1.0 },
    ];
    const disagreeRes = computeLinearWeightedKappa(disagreePairs);
    expect(disagreeRes.percentAgreement).toBe(0);
    expect(typeof disagreeRes.kappa).toBe('number');
    expect(disagreeRes.kappa).toBeLessThanOrEqual(0);
  });

  it('computes Stage 3 item agreement for all QA1-QA8 keys', () => {
    const studies: Stage3StudyScores[] = [
      {
        recordId: 'r1',
        humanScores: {
          QA1: 1.0,
          QA2: 0.5,
          QA3: 0.0,
          QA4: 1.0,
          QA5: 0.5,
          QA6: 1.0,
          QA7: 0.5,
          QA8: 1.0,
        },
        modelScores: {
          QA1: 1.0,
          QA2: 0.5,
          QA3: 0.5,
          QA4: 1.0,
          QA5: 0.0,
          QA6: 1.0,
          QA7: 0.5,
          QA8: 0.5,
        },
      },
      {
        recordId: 'r2',
        humanScores: {
          QA1: 0.5,
          QA2: 1.0,
          QA3: 0.5,
          QA4: 0.5,
          QA5: 1.0,
          QA6: 0.5,
          QA7: 1.0,
          QA8: 0.0,
        },
        modelScores: {
          QA1: 0.5,
          QA2: 1.0,
          QA3: 0.5,
          QA4: 0.5,
          QA5: 1.0,
          QA6: 0.0,
          QA7: 1.0,
          QA8: 0.0,
        },
      },
    ];

    const itemAgreements = computeStage3ItemAgreement(studies);
    expect(itemAgreements).toHaveLength(STAGE3_ITEM_KEYS.length);
    for (const itm of itemAgreements) {
      expect(STAGE3_ITEM_KEYS).toContain(itm.item);
      expect(itm.n).toBe(2);
    }
  });

  it('computes QA band agreement and handles edge cases', () => {
    // 1. Empty pairs
    expect(computeStage3BandAgreement([])).toEqual({ n: 0, percentAgreement: 0, kappa: 'NA' });

    // 2. n < 2
    expect(computeStage3BandAgreement([{ humanBand: 'HIGH', modelBand: 'MODERATE' }])).toEqual({
      n: 1,
      percentAgreement: 0,
      kappa: 'NA',
    });

    // 3. Degenerate: only one band used
    expect(
      computeStage3BandAgreement([
        { humanBand: 'HIGH', modelBand: 'HIGH' },
        { humanBand: 'HIGH', modelBand: 'HIGH' },
      ])
    ).toEqual({ n: 2, percentAgreement: 100, kappa: 'NA' });

    // 4. Normal mixed bands
    const res = computeStage3BandAgreement([
      { humanBand: 'HIGH', modelBand: 'HIGH' },
      { humanBand: 'MODERATE', modelBand: 'MODERATE' },
      { humanBand: 'LOW', modelBand: 'LOW' },
      { humanBand: 'HIGH', modelBand: 'MODERATE' },
    ]);
    expect(res.n).toBe(4);
    expect(res.percentAgreement).toBe(75);
    expect(typeof res.kappa).toBe('number');
  });

  it('generates Stage 3 agreement CSV with and without details/band', () => {
    const items: Stage3ItemAgreementItem[] = [
      { item: 'QA1', n: 10, percentAgreement: 90.0, weightedKappa: 0.8123 },
      { item: 'QA2', n: 10, percentAgreement: 80.0, weightedKappa: 'NA' },
    ];
    const bandItem = { n: 10, percentAgreement: 85.0, kappa: 0.75 as const };

    const csvWithoutDetails = generateStage3AgreementCsv(items, bandItem);
    expect(csvWithoutDetails).toContain('item,n,percent_agreement,weighted_kappa');
    expect(csvWithoutDetails).toContain('QA1,10,90,0.8123');
    expect(csvWithoutDetails).toContain('QA2,10,80,NA');
    expect(csvWithoutDetails).toContain('QA_BAND,10,85,0.75');

    const csvWithDetails = generateStage3AgreementCsv(items, undefined, [
      { recordId: 'rec1', item: 'QA1', humanScore: 1.0, modelScore: 1.0 },
      { recordId: 'rec1', item: 'QA_BAND', humanScore: 'HIGH', modelScore: 'HIGH' },
    ]);
    expect(csvWithDetails).toContain('record_id,item,human_score,model_score');
    expect(csvWithDetails).toContain('rec1,QA1,1,1');
    expect(csvWithDetails).toContain('rec1,QA_BAND,HIGH,HIGH');
  });

  it('supports dynamic allowedCategories, degenerate zero-span categories, and custom itemKeys', () => {
    const scaled = computeLinearWeightedKappa(
      [
        { scoreA: 0, scoreB: 0 },
        { scoreA: 2, scoreB: 2 },
        { scoreA: 1, scoreB: 2 },
      ],
      [0, 1, 2]
    );
    expect(typeof scaled.kappa).toBe('number');

    const zeroSpan = computeLinearWeightedKappa(
      [
        { scoreA: 1, scoreB: 1 },
        { scoreA: 1, scoreB: 0 },
      ],
      [1]
    );
    expect(zeroSpan.n).toBe(2);

    const customItems = computeStage3ItemAgreement(
      [{ recordId: 'r1', humanScores: { MMAT1: 2 }, modelScores: { MMAT1: 1 } }],
      ['MMAT1'],
      { MMAT1: [0, 1, 2] }
    );
    expect(customItems).toEqual([{ item: 'MMAT1', n: 1, percentAgreement: 0, weightedKappa: 'NA' }]);
  });
});
