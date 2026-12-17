import type { SnowballLinkDto, SnowballPrismaMetrics } from './types';

function escapeCsv(val: string): string {
  if (
    val.includes(',') ||
    val.includes('"') ||
    val.includes('\n') ||
    val.includes('\r')
  ) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function generateSnowballLinksCsv(
  links: ReadonlyArray<SnowballLinkDto>
): string {
  const headers = [
    'Link_ID',
    'Iteration_Number',
    'Direction',
    'Seed_Record_ID',
    'Seed_Title',
    'Found_Record_ID',
    'Found_Title',
    'Found_Authors',
    'Found_Year',
    'Found_DOI',
    'Is_New_Record',
    'Created_At',
  ];

  const rows = links.map((l) => [
    escapeCsv(l.id),
    escapeCsv(String(l.iterationNumber)),
    escapeCsv(l.direction),
    escapeCsv(l.seedRecordId),
    escapeCsv(l.seedTitle),
    escapeCsv(l.foundRecordId),
    escapeCsv(l.foundTitle),
    escapeCsv(l.foundAuthors ?? ''),
    escapeCsv(l.foundYear !== null ? String(l.foundYear) : ''),
    escapeCsv(l.foundDoi ?? ''),
    escapeCsv(l.isNewRecord ? 'YES' : 'NO'),
    escapeCsv(l.createdAt),
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

export function generateSnowballPrismaMetricsCsv(
  metrics: SnowballPrismaMetrics
): string {
  const headers = ['Metric', 'Count'];
  const rows = [
    ['Total Seed Studies', String(metrics.totalSeeds)],
    ['Backward Iterations (References)', String(metrics.backwardIterations)],
    ['Forward Iterations (Citing)', String(metrics.forwardIterations)],
    ['Total Citations Identified', String(metrics.totalCitationsIdentified)],
    ['Unique Records Added to Project', String(metrics.uniqueRecordsAdded)],
    ['Overlap with Database Searches', String(metrics.overlapWithDbSearches)],
    ['Cross-Seed Citation Overlaps', String(metrics.crossSeedOverlaps)],
  ];

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}
