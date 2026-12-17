import { describe, expect, it } from 'vitest';
import {
  computeSnowballPrismaMetrics,
  evaluateSnowballBatch,
  isEligibleSeedRecord,
  matchCitationToRecord,
} from '../snowballing/snowball-engine';
import {
  isSnowballDirection,
  SNOWBALL_DIRECTIONS,
  type SnowballParsedCitation,
} from '../snowballing/types';

describe('domain/snowballing/types', () => {
  it('validates snowball directions', () => {
    expect(SNOWBALL_DIRECTIONS).toEqual(['BACKWARD', 'FORWARD']);
    expect(isSnowballDirection('BACKWARD')).toBe(true);
    expect(isSnowballDirection('FORWARD')).toBe(true);
    expect(isSnowballDirection('INVALID')).toBe(false);
    expect(isSnowballDirection(null)).toBe(false);
    expect(isSnowballDirection(123)).toBe(false);
  });
});

describe('domain/snowballing/snowball-engine', () => {
  it('checks seed eligibility accurately', () => {
    // Only records with human-confirmed Stage 2 inclusion are eligible seeds
    expect(isEligibleSeedRecord({ id: 'r1', humanStage2Decision: 'INCLUDE' })).toBe(true);
    expect(isEligibleSeedRecord({ id: 'r2', isHumanStage2Confirmed: true })).toBe(true);
    expect(isEligibleSeedRecord({ id: 'r3', stage2Decision: 'INCLUDE', isHumanConfirmed: true })).toBe(true);

    // Benchmarks alone, model decisions alone, or non-Stage-2 decisions are NOT eligible
    expect(isEligibleSeedRecord({ id: 'r4', isBenchmark: true })).toBe(false);
    expect(isEligibleSeedRecord({ id: 'r5', finalDecision: 'INCLUDE' })).toBe(false);
    expect(isEligibleSeedRecord({ id: 'r6', stage2Decision: 'INCLUDE' })).toBe(false);
    expect(isEligibleSeedRecord({ id: 'r7', humanStage2Decision: 'EXCLUDE' })).toBe(false);
    expect(isEligibleSeedRecord({ id: 'r8' })).toBe(false);
  });

  it('matches citations to existing project records by DOI or Title+Year', () => {
    const records = [
      {
        id: 'rec-1',
        doi: '10.1109/ACCESS.2023.01',
        title: 'Edge digital twin deployment on STM32',
        year: 2023,
      },
      {
        id: 'rec-2',
        doi: '10.1016/j.agwat.2022.02',
        title: 'Precision irrigation using LoRaWAN',
        year: 2022,
      },
      {
        id: 'rec-3',
        doi: null,
        title: 'Aquaculture monitoring without DOI',
        year: 2021,
      },
      {
        id: 'rec-4',
        doi: null,
        title: 'Sensor network latency analysis',
        year: null,
      },
    ];

    // 1. DOI match (case insensitive, url prefix stripped)
    const match1 = matchCitationToRecord(
      {
        doi: 'https://doi.org/10.1109/access.2023.01',
        title: 'Different Title in citation',
        year: 2023,
      },
      records
    );
    expect(match1).toEqual({ matchedRecordId: 'rec-1', matchedBy: 'DOI' });

    // 2. Title + Year match when citation DOI is missing or different
    const match2 = matchCitationToRecord(
      {
        doi: null,
        title: 'Precision irrigation using LoRaWAN',
        year: 2022,
      },
      records
    );
    expect(match2).toEqual({
      matchedRecordId: 'rec-2',
      matchedBy: 'TITLE_YEAR',
    });

    // 3. Normalized Title + Year match with punctuation differences
    const match3 = matchCitationToRecord(
      {
        doi: '10.9999/different-doi',
        title: 'Precision Irrigation: Using LoRaWAN!',
        year: 2022,
      },
      records
    );
    expect(match3).toEqual({
      matchedRecordId: 'rec-2',
      matchedBy: 'TITLE_YEAR',
    });

    // 4. No match when year differs or record has no year
    const match4 = matchCitationToRecord(
      {
        doi: null,
        title: 'Aquaculture monitoring without DOI',
        year: 2020,
      },
      records
    );
    expect(match4).toBeNull();

    // 5. Match by exact normalized title when year is null on both
    const match5 = matchCitationToRecord(
      {
        doi: null,
        title: 'Sensor network latency analysis',
        year: null,
      },
      records
    );
    expect(match5).toEqual({
      matchedRecordId: 'rec-4',
      matchedBy: 'TITLE_YEAR',
    });
  });

  it('evaluates a snowball citation batch with dedupe, self-citation and cross-seed overlap', () => {
    const seedRecordId = 'seed-paper-1';
    const existingProjectRecords = [
      {
        id: 'seed-paper-1',
        doi: '10.1000/seed1',
        title: 'Seed Study on Digital Twins',
        year: 2020,
      },
      {
        id: 'rec-existing-db',
        doi: '10.1000/db-record',
        title: 'Existing DB Record on Edge Computing',
        year: 2021,
      },
      {
        id: 'rec-from-seed2',
        doi: '10.1000/seed2-found',
        title: 'Paper Found by Seed 2 Previously',
        year: 2022,
      },
    ];

    const existingSnowballLinks = [
      {
        seedRecordId: 'seed-paper-2',
        foundRecordId: 'rec-from-seed2',
        direction: 'BACKWARD' as const,
      },
    ];

    const citations: SnowballParsedCitation[] = [
      // 1. Invalid empty citation
      {
        title: '   ',
        rawRow: {},
      },
      // 2. Self citation (cites the seed study itself)
      {
        title: 'Seed Study on Digital Twins',
        doi: '10.1000/seed1',
        year: 2020,
        rawRow: { title: 'Seed Study on Digital Twins' },
      },
      // 3. Existing project record with cross-seed overlap (also cited by seed-paper-2)
      {
        title: 'Paper Found by Seed 2 Previously',
        doi: '10.1000/seed2-found',
        year: 2022,
        rawRow: { title: 'Paper Found by Seed 2 Previously' },
      },
      // 4. Duplicate within batch of row 3 (same DOI)
      {
        title: 'Paper Found by Seed 2 Previously (Duplicate entry)',
        doi: '10.1000/seed2-found',
        year: 2022,
        rawRow: { title: 'Duplicate' },
      },
      // 5. Matched existing record from database searches
      {
        title: 'Existing DB Record on Edge Computing',
        doi: '10.1000/db-record',
        year: 2021,
        rawRow: {},
      },
      // 6. Brand new citation matching missing benchmark
      {
        title: 'Cross-scale generative adversarial learning networks for intelligent hierarchical control',
        doi: '10.1016/j.icheatmasstransfer.2025.109878',
        year: 2025,
        authors: 'Bin Chen',
        venue: 'Int. J. Heat Mass Transfer',
        rawRow: {},
      },
      // 7. Duplicate within batch of row 6 (same Title + Year)
      {
        title: 'Cross-scale generative adversarial learning networks for intelligent hierarchical control',
        year: 2025,
        doi: null,
        rawRow: {},
      },
    ];

    const evaluation = evaluateSnowballBatch({
      seedRecordId,
      direction: 'BACKWARD',
      citations,
      existingProjectRecords,
      existingSnowballLinks,
    });

    expect(evaluation.totalRows).toBe(7);
    expect(evaluation.invalidRowsCount).toBe(1);
    expect(evaluation.validRowsCount).toBe(6);
    expect(evaluation.selfCitationCount).toBe(1); // row 2
    expect(evaluation.crossSeedOverlapCount).toBe(2); // row 3 and duplicate row 4
    expect(evaluation.duplicateExistingCount).toBe(3); // row 2 (self/existing), row 3, row 5
    expect(evaluation.duplicateWithinBatchCount).toBe(2); // row 4 and row 7
    expect(evaluation.newRecordsCount).toBe(1); // row 6
    expect(evaluation.evaluatedRows[5]?.matchedBenchmarkKey).toBe('chen-2025');
  });

  it('computes PRISMA other-methods metrics accurately', () => {
    const iterations = [
      { id: 'it-1', direction: 'BACKWARD' as const },
      { id: 'it-2', direction: 'BACKWARD' as const },
      { id: 'it-3', direction: 'FORWARD' as const },
    ];

    const links = [
      {
        seedRecordId: 'seed-1',
        foundRecordId: 'found-new-1',
        direction: 'BACKWARD' as const,
        isNewRecord: true,
      },
      {
        seedRecordId: 'seed-1',
        foundRecordId: 'found-overlap-db',
        direction: 'BACKWARD' as const,
        isNewRecord: false,
      },
      {
        seedRecordId: 'seed-2',
        foundRecordId: 'found-overlap-db',
        direction: 'FORWARD' as const,
        isNewRecord: false,
      },
      {
        seedRecordId: 'seed-2',
        foundRecordId: 'found-new-2',
        direction: 'FORWARD' as const,
        isNewRecord: true,
      },
    ];

    const metrics = computeSnowballPrismaMetrics({
      iterations,
      links,
      uniqueSeedCount: 2,
      totalDbRecordsCount: 50,
    });

    expect(metrics.totalSeeds).toBe(2);
    expect(metrics.backwardIterations).toBe(2);
    expect(metrics.forwardIterations).toBe(1);
    expect(metrics.totalCitationsIdentified).toBe(4);
    expect(metrics.uniqueRecordsAdded).toBe(2);
    expect(metrics.overlapWithDbSearches).toBe(1);
    expect(metrics.crossSeedOverlaps).toBe(1);
  });
});
