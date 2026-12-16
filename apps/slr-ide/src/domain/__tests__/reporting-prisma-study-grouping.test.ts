import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '../reporting/prisma-flow';
import { renderPrisma2020Svg } from '../reporting/prisma-svg';

describe('domain/reporting/prisma-flow - D23 Study Grouping', () => {
  it('correctly accounts for companion reports in PRISMA flow and SVG (D23)', () => {
    // 3 included reports in total: 2 primary studies, 1 companion
    const finalIncluded = new Set(['rec-1', 'rec-2', 'rec-companion']);
    const studyGroupingMap = new Map<string, string>([
      ['rec-companion', 'rec-1'], // rec-companion belongs to rec-1
    ]);

    const metrics = computePrisma2020Flow({
      databaseSearches: [{ hitsReported: 10, rowsImported: 10 }],
      databaseRecordsIdentified: 10,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [
        { recordId: 'rec-1', decision: 'INCLUDE' },
        { recordId: 'rec-2', decision: 'INCLUDE' },
        { recordId: 'rec-companion', decision: 'INCLUDE' },
      ],
      retrievalEvents: [
        { recordId: 'rec-1', retrieved: true },
        { recordId: 'rec-2', retrieved: true },
        { recordId: 'rec-companion', retrieved: true },
      ],
      stage2Decisions: [
        { recordId: 'rec-1', decision: 'INCLUDE' },
        { recordId: 'rec-2', decision: 'INCLUDE' },
        { recordId: 'rec-companion', decision: 'INCLUDE' },
      ],
      stage3Decisions: [
        { recordId: 'rec-1', qaBand: 'HIGH' },
        { recordId: 'rec-companion', qaBand: 'MODERATE' }, // pre-existing companion QA must be excluded
      ],
      finalIncludedRecordIds: finalIncluded,
      studyGroupingMap,
      codedRecordIds: new Set(['rec-1']),
    });

    expect(metrics.totalStudiesIncluded).toBe(2);
    expect(metrics.totalReportsOfIncludedStudies).toBe(3);
    expect(metrics.additionalReportsOfIncludedStudies).toBe(1);
    // QA counts: rec-companion QA is ignored, rec-1 is HIGH, rec-2 is unassessed
    expect(metrics.qaBandCounts.high).toBe(1);
    expect(metrics.qaBandCounts.moderate).toBe(0);
    expect(metrics.qaBandCounts.unassessed).toBe(1); // 2 total studies - 1 assessed = 1

    const svg = renderPrisma2020Svg(metrics);
    expect(svg).toContain('Studies included in review: n = 2');
    expect(svg).toContain('Reports of included studies: n = 3');
    expect(svg).toContain('• Additional report of included studies: n = 1');

    // Plural check (2 additional reports)
    const svgPlural = renderPrisma2020Svg({
      ...metrics,
      additionalReportsOfIncludedStudies: 2,
    });
    expect(svgPlural).toContain('• Additional reports of included studies: n = 2');
  });
});
