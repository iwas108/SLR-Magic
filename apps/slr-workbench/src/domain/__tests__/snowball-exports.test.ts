import { describe, expect, it } from 'vitest';
import {
  generateSnowballLinksCsv,
  generateSnowballPrismaMetricsCsv,
} from '../snowballing/exports';
import type {
  SnowballLinkDto,
  SnowballPrismaMetrics,
} from '../snowballing/types';

describe('domain/snowballing/exports', () => {
  it('generates RFC 4180 CSV for citation links with proper escaping', () => {
    const links: SnowballLinkDto[] = [
      {
        id: 'link-1',
        iterationId: 'it-1',
        iterationNumber: 1,
        seedRecordId: 'seed-1',
        seedTitle: 'Digital Twin, Agriculture & IoT: A Survey',
        foundRecordId: 'rec-1',
        foundTitle: 'Edge Computing "Overview"\nwith embedded line break',
        foundAuthors: 'Smith, J.; Doe, A.',
        foundYear: 2023,
        foundDoi: '10.1109/ACCESS.2023.01',
        direction: 'BACKWARD',
        isNewRecord: true,
        createdAt: '2026-10-18T12:00:00Z',
      },
      {
        id: 'link-2',
        iterationId: 'it-1',
        iterationNumber: 1,
        seedRecordId: 'seed-1',
        seedTitle: 'Simple Title',
        foundRecordId: 'rec-2',
        foundTitle: 'Simple Found Title',
        foundAuthors: null,
        foundYear: null,
        foundDoi: null,
        direction: 'FORWARD',
        isNewRecord: false,
        createdAt: '2026-10-18T12:01:00Z',
      },
    ];

    const csv = generateSnowballLinksCsv(links);
    expect(csv).toContain('Link_ID,Iteration_Number,Direction');
    expect(csv).toContain('"Digital Twin, Agriculture & IoT: A Survey"');
    expect(csv).toContain('""Overview""');
    expect(csv).toContain('YES');
    expect(csv).toContain('NO');
  });

  it('generates PRISMA summary metrics CSV', () => {
    const metrics: SnowballPrismaMetrics = {
      totalSeeds: 3,
      backwardIterations: 3,
      forwardIterations: 3,
      totalCitationsIdentified: 85,
      uniqueRecordsAdded: 42,
      overlapWithDbSearches: 38,
      crossSeedOverlaps: 5,
    };

    const csv = generateSnowballPrismaMetricsCsv(metrics);
    expect(csv).toContain('Metric,Count');
    expect(csv).toContain('Total Seed Studies,3');
    expect(csv).toContain('Backward Iterations (References),3');
    expect(csv).toContain('Forward Iterations (Citing),3');
    expect(csv).toContain('Total Citations Identified,85');
    expect(csv).toContain('Unique Records Added to Project,42');
    expect(csv).toContain('Overlap with Database Searches,38');
    expect(csv).toContain('Cross-Seed Citation Overlaps,5');
  });
});
