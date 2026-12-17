import { describe, expect, it } from 'vitest';
import {
  serializeJourneyFilteredJson,
  serializeJourneyRecordsCsv,
  serializeJourneySourceRowsCsv,
} from '../journey/journey-export';
import { computeJourneyProtocolDiff } from '../journey/protocol-diff';
import type { JourneyRecordRowDto, JourneySourceRowDto } from '../journey/types';

function makeRecordRow(overrides: Partial<JourneyRecordRowDto> & { recordId: string }): JourneyRecordRowDto {
  return {
    shortId: overrides.recordId.toUpperCase(),
    title: `Title, "Quoted" ${overrides.recordId}`,
    authors: 'Alpha, A.',
    year: 2026,
    doi: '10.1000/test',
    arm: 'DATABASES',
    sourceDb: 'Scopus',
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    isBenchmark: false,
    terminalBucket: 's4_coded',
    terminalLabel: 'Stage 4 coded',
    primaryReason: null,
    decisionActor: 'AI_ONLY',
    qaBand: 'HIGH',
    qaTotal: 7,
    codingStatus: 'CODED',
    rCount: 4,
    buckets: ['db_identified', 'total_included', 's4_coded'],
    steps: [{ stage: 'IN', status: 'PASSED', summary: 'Scopus' }],
    ...overrides,
  };
}

describe('journey/protocol-diff & journey-export', () => {
  it('detects unchanged, inclusion flips, bucket/reason/actor/QA/coding shifts, and missing snapshot rows', () => {
    const base: JourneyRecordRowDto[] = [
      makeRecordRow({ recordId: 'same' }),
      makeRecordRow({ recordId: 'dupe', canonicalIntoId: 'same' }),
      makeRecordRow({
        recordId: 'flipped-out',
        terminalBucket: 'total_included',
        buckets: ['total_included'],
        qaTotal: 6,
      }),
      makeRecordRow({
        recordId: 'qa-actor-shift',
        decisionActor: 'AI_ONLY',
        qaBand: 'MODERATE',
        qaTotal: 5,
        codingStatus: 'PENDING',
      }),
    ];

    const compare: JourneyRecordRowDto[] = [
      makeRecordRow({ recordId: 'same' }),
      makeRecordRow({
        recordId: 'flipped-out',
        terminalBucket: 'db_excluded_s2',
        terminalLabel: 'Stage 2 excluded',
        primaryReason: 'EC-5',
        buckets: ['db_excluded_s2'],
        qaBand: null,
        qaTotal: null,
        codingStatus: 'NA',
      }),
      makeRecordRow({
        recordId: 'qa-actor-shift',
        decisionActor: 'HUMAN_OVERRIDDEN',
        qaBand: 'HIGH',
        qaTotal: 7,
        codingStatus: 'CODED',
      }),
      makeRecordRow({
        recordId: 'only-in-compare',
        terminalBucket: 'total_included',
        buckets: ['total_included'],
      }),
    ];

    const diff = computeJourneyProtocolDiff(base, compare, {
      baseProtocolLabel: 'v1.0.0',
      compareProtocolLabel: 'v1.1.0',
    });

    expect(diff.summary).toEqual({
      totalCompared: 4,
      totalChanged: 3,
      unchangedCount: 1,
      newlyIncluded: 1,
      newlyExcluded: 1,
      actorChanged: 2,
      qaChanged: 3,
      codingChanged: 3,
    });
    const flipped = diff.changedRows.find((r) => r.recordId === 'flipped-out')!;
    expect(flipped.shifts).toContain('INCLUSION_FLIP');
    expect(flipped.shifts).toContain('BUCKET_CHANGE');
    expect(flipped.shifts).toContain('REASON_CHANGE');
    const added = diff.changedRows.find((r) => r.recordId === 'only-in-compare')!;
    expect(added.baseTerminalLabel).toBe('Not in snapshot');
    const removedOnly = computeJourneyProtocolDiff([makeRecordRow({ recordId: 'gone' })], [], {
      baseProtocolLabel: 'v1.0.0',
      compareProtocolLabel: 'v1.1.0',
    });
    expect(removedOnly.changedRows[0]!.compareTerminalLabel).toBe('Not in snapshot');
  });

  it('serializes filtered record rows and source rows to RFC 4180 CSV & D38-safe JSON', () => {
    const recRows = [
      makeRecordRow({ recordId: 'r1' }),
      makeRecordRow({
        recordId: 'r2',
        year: null,
        doi: null,
        primaryReason: 'EC-1',
        qaBand: null,
        qaTotal: null,
        codingStatus: 'WITHHELD_D38',
        rCount: 99,
      }),
      makeRecordRow({
        recordId: 'r3',
        qaTotal: undefined,
        codingStatus: 'PENDING',
        rCount: null,
      }),
    ];
    const csv = serializeJourneyRecordsCsv(recRows);
    expect(csv).toContain('"Title, ""Quoted"" r1"');
    expect(csv).toContain('WITHHELD_D38,,IN:PASSED');
    expect(csv).not.toContain(',99,');

    const srcRows: JourneySourceRowDto[] = [
      {
        sourceRowId: 'sr-1',
        batchId: 'b-1',
        batchFileName: 'scopus.csv',
        batchFileSha256: 'abc',
        searchId: 's-1',
        sourceDb: 'Scopus',
        searchArm: 'S1',
        prismaColumn: 'DATABASES',
        rowIndex: 1,
        rawTitle: 'Raw "Edge" Twin',
        rawDoi: null,
        rawAuthors: 'Alpha',
        rawYear: null,
        status: 'REMOVED_AUTOMATION',
        matchedBy: null,
        recordId: null,
        canonicalRecordId: null,
      },
    ];
    const srcCsv = serializeJourneySourceRowsCsv(srcRows);
    expect(srcCsv).toContain('"Raw ""Edge"" Twin"');
    expect(srcCsv).toContain('REMOVED_AUTOMATION');

    const json = JSON.parse(
      serializeJourneyFilteredJson({ scope: 'canonical', arm: 'ALL', bucket: 'ALL', total: 2 }, recRows)
    ) as { items: Array<{ recordId: string; rCount: number | null }> };
    expect(json.items[1]!.rCount).toBeNull();

    const srcJson = JSON.parse(
      serializeJourneyFilteredJson({ scope: 'sources', arm: 'ALL', bucket: 'ALL', total: 1 }, srcRows)
    ) as { items: Array<{ sourceRowId: string }> };
    expect(srcJson.items[0]!.sourceRowId).toBe('sr-1');
  });
});
