import { describe, expect, it } from 'vitest';
import type { Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { computeIndependentCoreAgreement, type IndependentCorePairInput } from '../independent-core-check';
import {
  generateIndependentCoreDetailCsv,
  generateIndependentCoreSummaryCsv,
} from '../independent-core-export';
import type { IndependentCoreRosterEntry } from '../independent-core-replacement';

function emptyPayload(): Stage4Payload {
  return {
    evidence: [],
    fields: {
      hardware_units: { status: 'NR', items: [] },
      runtime_measurements: { status: 'NR', items: [] },
    },
  };
}

function makePair(recordId: string): IndependentCorePairInput {
  return {
    recordId,
    recordTitle: `Title ${recordId}`,
    humanCodingId: `h-${recordId}`,
    humanCreatedAt: '2026-11-29T10:00:00.000Z',
    humanStatus: 'VALID',
    humanPayload: emptyPayload(),
    aiCodingId: `a-${recordId}`,
    aiCreatedAt: '2026-11-29T09:00:00.000Z',
    aiPayload: emptyPayload(),
  };
}

describe('independent-core-export CSV generation', () => {
  const codebook: CodebookDef = { version: '2.3.0', fields: [] };

  it('covers unlocked summary/detail without roster and with default undefined meta', () => {
    const pairs = [makePair('rec-00000001')];
    const report = computeIndependentCoreAgreement(codebook, pairs, 1);

    const summary = generateIndependentCoreSummaryCsv('seed-1', report);
    expect(summary).toContain('seed-1,,ACTIVE');
    expect(summary).toContain('rmn_overall');
    expect(summary).not.toContain('sample_order');

    const detail = generateIndependentCoreDetailCsv('seed-1', codebook, pairs);
    expect(detail).toContain('rec-00000001');
    expect(detail).toContain('ORIGINAL,ACTIVE');

    const detailLockedNoRoster = generateIndependentCoreDetailCsv('seed-1', codebook, pairs, [], { blindLocked: true });
    expect(detailLockedNoRoster.trim().split('\n')).toHaveLength(1);
  });

  it('covers roster entries for WITHDRAWN_INELIGIBLE, unlocked pair, and PENDING_PAIRING with nullable fields', () => {
    const pair = makePair('rec-active-01');
    const report = computeIndependentCoreAgreement(codebook, [pair], 3);
    const roster: IndependentCoreRosterEntry[] = [
      {
        sampleOrder: 1,
        recordId: 'rec-withdrawn-01',
        shortId: 'w01',
        title: 'Withdrawn Study',
        drawRole: 'ORIGINAL',
        drawStatus: 'WITHDRAWN_INELIGIBLE',
        replacesSampleOrder: null,
        replacesRecordId: null,
        populationSource: null,
        reason: null,
        drawnAt: '2026-11-28T09:00:00.000Z',
        withdrawnAt: null,
      },
      {
        sampleOrder: 2,
        recordId: 'rec-active-01',
        shortId: 'a01',
        title: 'Active Replacement Study',
        drawRole: 'REPLACEMENT',
        drawStatus: 'ACTIVE',
        replacesSampleOrder: 1,
        replacesRecordId: 'rec-withdrawn-01',
        populationSource: 'STORED',
        reason: 'Replaced withdrawn study',
        drawnAt: '2026-11-29T09:00:00.000Z',
        withdrawnAt: '2026-11-29T09:30:00.000Z',
      },
      {
        sampleOrder: 3,
        recordId: 'rec-pending-01',
        shortId: 'p01',
        title: 'Pending Study',
        drawRole: 'ORIGINAL',
        drawStatus: 'ACTIVE',
        replacesSampleOrder: null,
        replacesRecordId: null,
        populationSource: null,
        reason: null,
        drawnAt: '2026-11-29T09:00:00.000Z',
        withdrawnAt: null,
      },
    ];

    const summary = generateIndependentCoreSummaryCsv('seed-d38', report, roster, {
      sampleId: 'samp-d38',
      sampleStatus: 'ACTIVE',
      poolScope: 'OTHER_METHODS_ONLY',
      poolFrozenAt: '2026-11-29T08:00:00.000Z',
    });
    expect(summary).toContain('replacement for #1');
    expect(summary).toContain('WITHDRAWN_INELIGIBLE');

    const detail = generateIndependentCoreDetailCsv('seed-d38', codebook, [pair], roster, {
      sampleId: 'samp-d38',
      sampleStatus: 'ACTIVE',
      poolScope: 'OTHER_METHODS_ONLY',
      poolFrozenAt: '2026-11-29T08:00:00.000Z',
    });
    expect(detail).toContain('SAMPLE_WITHDRAWAL');
    expect(detail).toContain('replacement for #1');
    expect(detail).toContain('PENDING_PAIRING');
    expect(detail).toContain('rec-active-01');
  });
});
