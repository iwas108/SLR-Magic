import { describe, expect, it } from 'vitest';
import {
  hasSeedDoi,
  resolveSeedChaseState,
  selectSeedsForBulkChase,
  sortAvailableBatchesForBulkLink,
  suggestDirectionForBatch,
} from '../snowballing/bulk-chase';
import type { SnowballAvailableBatchDto, SnowballBulkChaseRef } from '../snowballing/types';

describe('domain/snowballing/bulk-chase (M5.42)', () => {
  it('suggests BACKWARD, FORWARD, or null from searchArm and fileName', () => {
    expect(
      suggestDirectionForBatch({ searchArm: 'BACKWARD_CITATION', fileName: 'other.csv' })
    ).toBe('BACKWARD');
    expect(
      suggestDirectionForBatch({ searchArm: 'OTHER', fileName: 'snowball_backward_2026-11-27_import.csv' })
    ).toBe('BACKWARD');
    expect(
      suggestDirectionForBatch({ searchArm: 'FORWARD_CITATION', fileName: 'other.csv' })
    ).toBe('FORWARD');
    expect(
      suggestDirectionForBatch({ searchArm: 'OTHER', fileName: 'snowball_forward_2026-11-27_import.csv' })
    ).toBe('FORWARD');
    expect(
      suggestDirectionForBatch({ searchArm: 'S1', fileName: 'scopus.csv' })
    ).toBeNull();
  });

  it('checks seed DOI presence cleanly', () => {
    expect(hasSeedDoi('10.1109/TEST.2026.1')).toBe(true);
    expect(hasSeedDoi('   ')).toBe(false);
    expect(hasSeedDoi(null)).toBe(false);
    expect(hasSeedDoi(undefined)).toBe(false);
  });

  it('selects all eligible seeds with DOI and excludes non-DOI seeds', () => {
    const res = selectSeedsForBulkChase({
      eligibleSeeds: [
        { recordId: '01SEED00000000000000000001', doi: '10.1000/a' },
        { recordId: '01SEED000000000000WNVT0BWP', doi: null },
        { recordId: '01SEED00000000000000000002', doi: '10.1000/b' },
      ],
      seedSelectionMode: 'ALL_WITH_DOI',
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.selectedSeedIds).toEqual([
        '01SEED00000000000000000001',
        '01SEED00000000000000000002',
      ]);
      expect(res.value.excludedNoDoiSeedIds).toEqual(['01SEED000000000000WNVT0BWP']);
    }

    const noneRes = selectSeedsForBulkChase({
      eligibleSeeds: [{ recordId: '01SEED000000000000WNVT0BWP', doi: '' }],
      seedSelectionMode: 'ALL_WITH_DOI',
    });
    expect(noneRes.ok).toBe(false);
  });

  it('validates explicit seed selection and rejects non-DOI or unknown seeds', () => {
    const eligibleSeeds = [
      { recordId: '01SEED00000000000000000001', doi: '10.1000/a' },
      { recordId: '01SEED000000000000WNVT0BWP', doi: null },
    ];

    const empty = selectSeedsForBulkChase({
      eligibleSeeds,
      seedSelectionMode: 'EXPLICIT_IDS',
      requestedSeedIds: [],
    });
    expect(empty.ok).toBe(false);

    const missingParam = selectSeedsForBulkChase({
      eligibleSeeds,
      seedSelectionMode: 'EXPLICIT_IDS',
    });
    expect(missingParam.ok).toBe(false);

    const unknown = selectSeedsForBulkChase({
      eligibleSeeds,
      seedSelectionMode: 'EXPLICIT_IDS',
      requestedSeedIds: ['unknown-seed'],
    });
    expect(unknown.ok).toBe(false);

    const noDoi = selectSeedsForBulkChase({
      eligibleSeeds,
      seedSelectionMode: 'EXPLICIT_IDS',
      requestedSeedIds: ['01SEED000000000000WNVT0BWP'],
    });
    expect(noDoi.ok).toBe(false);
    if (!noDoi.ok) {
      expect(noDoi.error).toContain('WNVT0BWP');
    }

    const valid = selectSeedsForBulkChase({
      eligibleSeeds,
      seedSelectionMode: 'EXPLICIT_IDS',
      requestedSeedIds: ['01SEED00000000000000000001', '01SEED00000000000000000001'],
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.selectedSeedIds).toEqual(['01SEED00000000000000000001']);
      expect(valid.value.excludedNoDoiSeedIds).toEqual(['01SEED000000000000WNVT0BWP']);
    }
  });

  it('resolves seed chase state from per-seed links and bulk chases', () => {
    const bulkB: SnowballBulkChaseRef = {
      id: 'bc1',
      iterationNumber: 1,
      direction: 'BACKWARD',
      batchId: 'batch-b',
      batchFileName: 'snowball_backward_2026-11-27_import.csv',
      chasedDate: '2026-11-27',
      notes: '',
      createdAt: '2026-11-27T12:00:00Z',
    };
    const bulkF: SnowballBulkChaseRef = {
      id: 'bc2',
      iterationNumber: 1,
      direction: 'FORWARD',
      batchId: 'batch-f',
      batchFileName: 'snowball_forward_2026-11-27_import.csv',
      chasedDate: '2026-11-27',
      notes: '',
      createdAt: '2026-11-27T12:00:00Z',
    };

    expect(
      resolveSeedChaseState({
        linkBackwardDate: null,
        linkForwardDate: null,
        bulkBackward: null,
        bulkForward: null,
      })
    ).toEqual({
      backwardImportDate: null,
      forwardImportDate: null,
      isChased: false,
    });

    expect(
      resolveSeedChaseState({
        linkBackwardDate: '2026-11-20',
        linkForwardDate: null,
        bulkBackward: bulkB,
        bulkForward: bulkF,
      })
    ).toEqual({
      backwardImportDate: '2026-11-27',
      forwardImportDate: '2026-11-27',
      isChased: true,
    });

    expect(
      resolveSeedChaseState({
        linkBackwardDate: '2026-11-29',
        linkForwardDate: '2026-11-28',
        bulkBackward: bulkB,
        bulkForward: bulkF,
      })
    ).toEqual({
      backwardImportDate: '2026-11-29',
      forwardImportDate: '2026-11-28',
      isChased: true,
    });
  });

  it('sorts citation-chasing batches before database batches, newest first', () => {
    const makeBatch = (
      id: string,
      prismaColumn: string,
      suggestedDirection: 'BACKWARD' | 'FORWARD' | null,
      createdAt: string
    ): SnowballAvailableBatchDto => ({
      batchId: id,
      searchId: `s-${id}`,
      fileName: `${id}.csv`,
      sourceDb: prismaColumn === 'OTHER_METHODS' ? 'Citation chasing' : 'Scopus',
      searchArm: 'OTHER',
      prismaColumn,
      searchDate: '2026-11-27',
      rowsInFile: 10,
      rowsInserted: 5,
      rowsDupExisting: 5,
      createdAt,
      suggestedDirection,
    });

    const sorted = sortAvailableBatchesForBulkLink([
      makeBatch('db-new', 'DATABASES', null, '2026-11-27T15:00:00Z'),
      makeBatch('cc-old', 'OTHER_METHODS', 'BACKWARD', '2026-11-27T10:00:00Z'),
      makeBatch('cc-new', 'OTHER_METHODS', null, '2026-11-27T14:00:00Z'),
    ]);
    expect(sorted.map((b) => b.batchId)).toEqual(['cc-new', 'cc-old', 'db-new']);
  });
});
