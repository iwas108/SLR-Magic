import { describe, expect, it } from 'vitest';
import { findBlindOverwrittenFullReviews } from '../coding/restore-blind-overwrites';
import {
  isBlindCoreCodingRole,
  normalizeCodingRole,
  type CodingRecordEntity,
  type CodingRecordStatus,
  type CodingRole,
} from '../coding/types';

function mkRow(params: {
  id: string;
  recordId: string;
  coderType?: 'AI' | 'HUMAN';
  status: CodingRecordStatus;
  codingRole?: CodingRole | null;
  supersededBy?: string | null;
  createdAt: string;
}): CodingRecordEntity {
  return {
    id: params.id,
    projectId: 'p1',
    recordId: params.recordId,
    protocolVersionId: 'pv1',
    coderType: params.coderType ?? 'HUMAN',
    coderId: 'researcher',
    codebookVersion: '2.3.0',
    codebookSha256: 'sha',
    promptTemplateId: 'stage4',
    promptHash: 'ph',
    llmAuditLogId: null,
    payload: { evidence: [], fields: {} },
    validation: { status: params.status, flags: [], unverifiedQuotes: [] },
    derived: {
      status_LATENCY: 'N', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
      status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N',
      lowest_twin_tier: 'NR', agri_label: 'NR', hil_flag: false,
    },
    status: params.status,
    codingRole: params.codingRole ?? null,
    supersededBy: params.supersededBy ?? null,
    createdAt: params.createdAt,
  };
}

describe('restore-blind-overwrites domain logic', () => {
  it('detects direct, chained, and tie-broken blind-overwritten full human reviews across arbitrary records', () => {
    const titles = new Map([
      ['rec-b', 'Direct VALID'],
      ['rec-a', 'Chained VALID_WITH_FLAGS'],
    ]);

    const rows: CodingRecordEntity[] = [
      mkRow({ id: 'ai-ignore', recordId: 'rec-b', coderType: 'AI', status: 'VALID', supersededBy: null, createdAt: '2026-11-25T00:00:00Z' }),
      mkRow({ id: 'full-b1', recordId: 'rec-b', status: 'VALID', codingRole: null, supersededBy: 'blind-b1', createdAt: '2026-11-26T01:00:00Z' }),
      mkRow({ id: 'blind-b1', recordId: 'rec-b', status: 'INCOMPLETE', codingRole: 'BLIND_CORE_CHECK', supersededBy: 'blind-b2', createdAt: '2026-11-27T01:00:00Z' }),
      mkRow({ id: 'blind-b2', recordId: 'rec-b', status: 'INCOMPLETE', codingRole: 'BLIND_CORE_CHECK', supersededBy: 'full-inc-later', createdAt: '2026-11-27T02:00:00Z' }),
      mkRow({ id: 'full-inc-later', recordId: 'rec-b', status: 'INCOMPLETE', codingRole: 'FULL_REVIEW', supersededBy: null, createdAt: '2026-11-27T03:00:00Z' }),

      mkRow({ id: 'full-a-old', recordId: 'rec-a', status: 'VALID', supersededBy: 'full-a-mid', createdAt: '2026-11-26T01:00:00Z' }),
      mkRow({ id: 'full-a-mid', recordId: 'rec-a', status: 'VALID_WITH_FLAGS', codingRole: 'FULL_REVIEW', supersededBy: 'draft-a', createdAt: '2026-11-26T02:00:00Z' }),
      mkRow({ id: 'draft-a', recordId: 'rec-a', status: 'INCOMPLETE', codingRole: 'FULL_REVIEW', supersededBy: 'blind-a', createdAt: '2026-11-26T03:00:00Z' }),
      mkRow({ id: 'blind-a', recordId: 'rec-a', status: 'INCOMPLETE', codingRole: 'BLIND_CORE_CHECK', supersededBy: null, createdAt: '2026-11-27T01:00:00Z' }),

      mkRow({ id: 'full-active', recordId: 'rec-active', status: 'VALID', codingRole: 'FULL_REVIEW', supersededBy: null, createdAt: '2026-11-28T00:00:00Z' }),
      mkRow({ id: 'full-old-act', recordId: 'rec-active', status: 'VALID', supersededBy: 'blind-act', createdAt: '2026-11-26T00:00:00Z' }),
      mkRow({ id: 'blind-act', recordId: 'rec-active', status: 'INCOMPLETE', codingRole: 'BLIND_CORE_CHECK', supersededBy: null, createdAt: '2026-11-27T00:00:00Z' }),
    ];

    const res = findBlindOverwrittenFullReviews(rows, titles);
    expect(res.map((c) => c.recordId)).toEqual(['rec-a', 'rec-b']);
    expect(res[0]).toMatchObject({
      recordId: 'rec-a',
      title: 'Chained VALID_WITH_FLAGS',
      fullCodingId: 'full-a-mid',
      blindCodingId: 'blind-a',
      chainLength: 2,
    });
    expect(res[1]).toMatchObject({
      recordId: 'rec-b',
      title: 'Direct VALID',
      fullCodingId: 'full-b1',
      blindCodingId: 'blind-b2',
      chainLength: 2,
    });
  });

  it('handles cycles, missing targets, tie-breaking, and role helpers', () => {
    expect(isBlindCoreCodingRole('BLIND_CORE_CHECK')).toBe(true);
    expect(isBlindCoreCodingRole('FULL_REVIEW')).toBe(false);
    expect(normalizeCodingRole('BLIND_CORE_CHECK')).toBe('BLIND_CORE_CHECK');
    expect(normalizeCodingRole(null)).toBe('FULL_REVIEW');

    const edgeRows: CodingRecordEntity[] = [
      mkRow({ id: 'cyc-1', recordId: 'rec-cyc', status: 'VALID', supersededBy: 'cyc-2', createdAt: '2026-11-26T00:00:00Z' }),
      mkRow({ id: 'cyc-2', recordId: 'rec-cyc', status: 'INCOMPLETE', supersededBy: 'cyc-1', createdAt: '2026-11-26T01:00:00Z' }),
      mkRow({ id: 'term-1', recordId: 'rec-term', status: 'VALID', supersededBy: 'term-2', createdAt: '2026-11-26T00:00:00Z' }),
      mkRow({ id: 'term-2', recordId: 'rec-term', status: 'INCOMPLETE', supersededBy: null, createdAt: '2026-11-26T01:00:00Z' }),
      mkRow({ id: 'miss-1', recordId: 'rec-miss', status: 'VALID', supersededBy: 'no-such-id', createdAt: '2026-11-26T00:00:00Z' }),
      mkRow({ id: 'bcyc-f', recordId: 'rec-bcyc', status: 'VALID', supersededBy: 'bcyc-1', createdAt: '2026-11-26T00:00:00Z' }),
      mkRow({ id: 'bcyc-1', recordId: 'rec-bcyc', status: 'INCOMPLETE', codingRole: 'BLIND_CORE_CHECK', supersededBy: 'bcyc-2', createdAt: '2026-11-27T00:00:00Z' }),
      mkRow({ id: 'bcyc-2', recordId: 'rec-bcyc', status: 'INCOMPLETE', codingRole: 'BLIND_CORE_CHECK', supersededBy: 'bcyc-1', createdAt: '2026-11-27T01:00:00Z' }),

      mkRow({ id: 't-c', recordId: 'rec-tie', status: 'VALID', supersededBy: 't-blind', createdAt: '2026-11-26T00:00:00Z' }),
      mkRow({ id: 't-a', recordId: 'rec-tie', status: 'VALID', supersededBy: 't-blind', createdAt: '2026-11-26T00:00:00Z' }),
      mkRow({ id: 't-d', recordId: 'rec-tie', status: 'VALID', supersededBy: 't-blind', createdAt: '2026-11-26T00:00:00Z' }),
      mkRow({ id: 't-e', recordId: 'rec-tie', status: 'VALID', supersededBy: 't-blind', createdAt: '2026-11-26T01:00:00Z' }),
      mkRow({ id: 't-b', recordId: 'rec-tie', status: 'VALID', supersededBy: 't-blind', createdAt: '2026-11-26T00:00:00Z' }),
      mkRow({ id: 't-blind', recordId: 'rec-tie', status: 'INCOMPLETE', codingRole: 'BLIND_CORE_CHECK', supersededBy: null, createdAt: '2026-11-27T00:00:00Z' }),
    ];

    const res = findBlindOverwrittenFullReviews(edgeRows, new Map());
    expect(res.map((r) => ({ id: r.recordId, title: r.title, full: r.fullCodingId, blind: r.blindCodingId }))).toEqual([
      { id: 'rec-bcyc', title: 'rec-bcyc', full: 'bcyc-f', blind: 'bcyc-2' },
      { id: 'rec-tie', title: 'rec-tie', full: 't-e', blind: 't-blind' },
    ]);
  });
});
