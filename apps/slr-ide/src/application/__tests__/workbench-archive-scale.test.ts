import { gunzipSync, gzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { sanitizeWorkbenchArchive } from '@/domain/reporting/workbench-archive-sanitizer';
import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';

describe('M5.53 Read-Only Workbench Archive 10,000-record scale benchmark', () => {
  it('sanitizes, gzips, and decompresses a 10,000-record archive cleanly', () => {
    const startMs = performance.now();
    const recordCount = 10_000;
    const records = Array.from({ length: recordCount }, (_, idx) => ({
      id: `rec-${idx}`,
      projectId: 'proj-scale',
      canonicalIntoId: null,
      primaryStudyRecordId: null,
      title: `Edge Digital Twin Study #${idx}: Physical-to-Virtual Synchronization`,
      authors: `Author ${idx}, A.; Coauthor ${idx}, B.`,
      year: 2020 + (idx % 7),
      venue: 'IEEE Transactions on Industrial Informatics',
      doi: `10.1000/scale.${idx}`,
      abstract: `Copyrighted abstract text ${idx} that must be stripped.`,
      createdAt: '2026-12-01T00:00:00.000Z',
    }));

    const journeyRecords = Array.from({ length: recordCount }, (_, idx) => ({
      recordId: `rec-${idx}`,
      shortId: `rec-${idx}`.slice(-8),
      title: records[idx]!.title,
      authors: records[idx]!.authors,
      year: records[idx]!.year,
      doi: records[idx]!.doi,
      arm: 'DATABASES' as const,
      sourceDb: idx % 2 === 0 ? 'Scopus' : 'IEEE Xplore',
      canonicalIntoId: null,
      primaryStudyRecordId: null,
      isBenchmark: idx < 10,
      terminalBucket: idx < 2500 ? ('db_included' as const) : ('db_excluded_s1' as const),
      terminalLabel: idx < 2500 ? 'Included' : 'Stage 1 excluded (EC-3)',
      primaryReason: idx < 2500 ? null : 'EC-3',
      decisionActor: 'AI_ONLY' as const,
      qaBand: idx < 2500 ? 'HIGH' : null,
      codingStatus: idx < 500 ? ('CODED' as const) : ('NA' as const),
      rCount: idx < 500 ? 4 : null,
      buckets: ['db_identified', 'db_screened'] as const,
      steps: [
        { stage: 'IN' as const, status: 'PASSED' as const, summary: 'Scopus' },
        { stage: 'DEDUP' as const, status: 'PASSED' as const, summary: 'Unique' },
        { stage: 'S1' as const, status: idx < 2500 ? ('PASSED' as const) : ('EXCLUDED' as const), summary: 'S1' },
      ],
    }));

    const raw = {
      schemaVersion: 'slr-workbench-archive/2.0',
      meta: {
        projectName: 'Scale 10k Project',
        protocolSemver: '1.0.0',
        codebookVersion: '2.3.0',
        variant: 'full',
        exportedAt: '2026-12-05T00:00:00.000Z',
        dataBlockSha256: 'scale-sha',
        withheldRecordCount: 0,
        includeHumanNotes: true,
        recordCount,
        studyCount: 500,
        appCommitHash: 'scale',
        protocolVersions: ['v1.0.0#1'],
        template: 'edge-dt-anatomy.v2.yaml',
        blindLock: { active: false, withheldRecordCount: 0 },
      },
      project: { id: 'proj-scale', name: 'Scale 10k', description: '', createdAt: '2026-12-01', updatedAt: '2026-12-01' },
      protocols: { versions: [] },
      prisma: {
        metrics: {} as WorkbenchArchiveDb['prisma']['metrics'],
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
        activeProtocolVersionId: null,
        activeProtocolSemver: null,
        availableProtocols: [],
      },
      reportsSummary: null,
      exportCounts: null,
      journey: {
        flowAll: {} as WorkbenchArchiveDb['journey']['flowAll'],
        flowDatabases: {} as WorkbenchArchiveDb['journey']['flowDatabases'],
        flowOtherMethods: {} as WorkbenchArchiveDb['journey']['flowOtherMethods'],
        records: journeyRecords,
        sourceRows: [],
        sourceDbs: ['Scopus', 'IEEE Xplore'],
        detailsByRecordId: {},
      },
      twinAnatomy: { templates: [], activeTemplate: 'edge-dt-anatomy.v2.yaml', data: null },
      records: { items: records, sourceDbs: ['Scopus', 'IEEE Xplore'], detailsByRecordId: {} },
      review: { stage1: null, stage2: null, stage3: null, sourceDetailsByRecordId: {} },
      validation: {
        workbench: null,
        modelVsHumanByRunId: {},
        codingAgreementCsv: { detail: '', summary: '' },
        independentCoreCsv: { detail: '', summary: '' },
        stage3AgreementCsv: '',
      },
      coding: { workbench: null, exports: { long: '', wide: '', supplement: '', agreement: '' } },
      reportExports: {},
      runs: [],
    } as unknown as WorkbenchArchiveDb;

    const sanitized = sanitizeWorkbenchArchive(raw, true);
    const json = JSON.stringify(sanitized);
    expect(json).not.toContain('Copyrighted abstract text');

    const gz = gzipSync(new TextEncoder().encode(json), { level: 6 });
    const roundTrip = JSON.parse(new TextDecoder().decode(gunzipSync(gz))) as WorkbenchArchiveDb;
    const elapsedMs = performance.now() - startMs;

    expect(roundTrip.records.items).toHaveLength(recordCount);
    expect(roundTrip.journey.records).toHaveLength(recordCount);
    expect(gz.byteLength).toBeGreaterThan(10_000);
    expect(elapsedMs).toBeLessThan(15_000);
  });
});
