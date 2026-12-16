import { describe, expect, it, vi } from 'vitest';
import type { Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';

vi.mock('../independent-core-check', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../independent-core-check')>();
  return {
    ...actual,
    extractCoreValues: vi.fn(actual.extractCoreValues),
  };
});

import * as coreCheck from '../independent-core-check';
import { generateIndependentCoreDetailCsv } from '../independent-core-export';

function emptyPayload(): Stage4Payload {
  return {
    evidence: [],
    fields: {
      hardware_units: { status: 'NR', items: [] },
      runtime_measurements: { status: 'NR', items: [] },
    },
  };
}

describe('independent-core-export fallback branches', () => {
  it('covers missing rmn and singleChoice keys in extracted core values', () => {
    const codebook: CodebookDef = { version: '2.3.0', fields: [] };
    vi.mocked(coreCheck.extractCoreValues).mockReturnValueOnce({
      ai: {
        recordId: 'r1',
        recordTitle: 'Title r1',
        rmn: {},
        singleChoice: {},
        lowestEdgeTwinTier: 'NR',
        twinHostTierRole: 'NONE',
      },
      human: {
        recordId: 'r1',
        recordTitle: 'Title r1',
        rmn: {},
        singleChoice: {},
        lowestEdgeTwinTier: 'NR',
        twinHostTierRole: 'NONE',
      },
    });

    const csv = generateIndependentCoreDetailCsv('seed-fallback', codebook, [
      {
        recordId: 'r1',
        recordTitle: 'Title r1',
        humanCodingId: 'h1',
        humanCreatedAt: '2026-11-29T10:00:00.000Z',
        humanStatus: 'VALID',
        humanPayload: emptyPayload(),
        aiCodingId: 'a1',
        aiCreatedAt: '2026-11-29T09:00:00.000Z',
        aiPayload: emptyPayload(),
      },
    ]);
    expect(csv).toContain('status_LATENCY');
    expect(csv).toContain(',N,N,yes');
    expect(csv).toContain(',NR,NR,yes');
  });
});
