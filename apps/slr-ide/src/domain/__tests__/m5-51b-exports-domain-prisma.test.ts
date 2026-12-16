import { describe, expect, it } from 'vitest';
import {
  countCsvDataRows,
  generatePrismaCountsCsv,
  generatePrismaCountsJson,
} from '@/domain/reporting/additional-exports';
import { compileDecisionsLogMarkdown } from '@/domain/reporting/decisions-log';
import {
  buildProtocolFilesPackage,
  serializeProtocolFilesJson,
} from '@/domain/reporting/protocol-files-export';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import type { ProtocolVersion } from '@/domain/protocol/protocol-version';

function makeMetrics(overrides: Partial<Prisma2020FlowMetrics> = {}): Prisma2020FlowMetrics {
  return {
    databasesSearchedCount: 3,
    databaseHitsReported: 100,
    databaseRecordsIdentified: 100,
    databaseDuplicatesRemoved: 10,
    databaseRecordsScreened: 90,
    otherMethodsRecordsIdentified: 20,
    otherMethodsDuplicatesRemoved: 2,
    stage1Screened: 90,
    stage1Excluded: 70,
    stage1ExclusionReasons: [{ code: 'EC-1', label: 'Off-topic', count: 70 }],
    otherStage1Excluded: 10,
    otherStage1ExclusionReasons: [{ code: 'EC-1', label: 'Off-topic', count: 10 }],
    fulltextReportsSought: 20,
    fulltextReportsNotRetrieved: 2,
    fulltextNotRetrievedReasons: [{ reason: 'PAYWALL', count: 2 }],
    fulltextReportsAssessed: 18,
    fulltextReportsExcluded: 12,
    stage2ExclusionReasons: [{ code: 'EC-6', label: 'No eval', count: 12 }],
    otherMethodsReportsSought: 8,
    otherMethodsReportsNotRetrieved: 1,
    otherMethodsReportsAssessed: 7,
    otherMethodsReportsExcluded: 5,
    otherMethodsStudiesIncluded: 2,
    totalStudiesIncluded: 8,
    totalReportsOfIncludedStudies: 9,
    qaBandCounts: { high: 5, moderate: 2, low: 1, unassessed: 0 },
    awaitingStage1Screening: 0,
    awaitingRetrieval: 0,
    awaitingStage2Assessment: 0,
    totalAwaiting: 0,
    stage3QualityAppraisalExcluded: 0,
    studiesCodedInStage4: 7,
    reconciliation: {
      isConsistent: true,
      status: 'Consistent',
      totalAwaiting: 0,
      databaseScreeningDiff: 0,
      retrievalDiff: 0,
      eligibilityDiff: 0,
    },
    ...overrides,
  };
}

function makeProtocol(withCodebookVersion = true): ProtocolVersion {
  return {
    id: 'pv-1',
    projectId: 'proj-1',
    versionNumber: 2,
    semver: '1.4.1',
    status: 'FROZEN',
    frozenAt: '2026-11-30T10:00:00.000Z',
    parentVersionId: null,
    qaThresholds: { highMin: 6, moderateMin: 4 },
    changeNote: 'init',
    stageSettingsSnapshot: null,
    contentSha256: 'abc123',
    criteria: [],
    prompts: {
      stage1: { systemPrompt: 's1 sys\r\nline2', userPrompt: 's1 usr' },
      stage2: { systemPrompt: 's2 sys', userPrompt: 's2 usr' },
      stage3: { systemPrompt: 's3 sys', userPrompt: 's3 usr' },
      stage4: { systemPrompt: 's4 sys', userPrompt: 's4 usr' },
    },
    schemas: {
      stage1: { type: 'object' },
      stage2: { type: 'object' },
      stage3: { type: 'object' },
      stage4: {
        type: 'object',
        properties: {
          evidence: {},
          fields: { type: 'object', properties: {}, required: [] },
        },
        required: ['evidence', 'fields'],
      },
    },
    codebook: {
      codebook_id: 'cb-1',
      version: withCodebookVersion ? '2.3.0' : '',
      unit_of_analysis: 'study',
      global_rules: [],
      fields: [],
    },
    createdAt: '2026-11-30T09:00:00.000Z',
  };
}

describe('M5.51b domain exports — PRISMA, decisions log & protocol files', () => {
  it('generatePrismaCountsCsv and generatePrismaCountsJson cover optional and required PRISMA fields', () => {
    const minimal = makeMetrics({
      reconciliation: {
        isConsistent: false,
        status: 'Mismatch',
        totalAwaiting: 0,
        databaseScreeningDiff: 1,
        retrievalDiff: 0,
        eligibilityDiff: 0,
      },
    });
    const minCsv = generatePrismaCountsCsv(minimal);
    expect(countCsvDataRows(minCsv)).toBe(43);
    expect(minCsv).toContain('Reconciliation,All,"Consistent (1=yes, 0=no)",0,Mismatch');
    const minJson = JSON.parse(generatePrismaCountsJson(minimal));
    expect(minJson.projectName).toBeNull();
    expect(minJson.inclusion.databaseStudiesIncluded).toBe(6);

    const full = makeMetrics({
      projectName: 'SLR Edge',
      searchDateSummary: 'Searches 13–14 Oct',
      stageSources: { stage1: 'v1.0.0', stage2: 'v1.0.0', stage3: 'v1.0.0', stage4: 'v1.4.1' },
      databaseTotalIdentified: 150,
      databaseAutomationRemoved: 30,
      databaseOtherRemoved: 20,
      databaseRecordsAfterPreRemoval: 100,
      otherMethodsAutomationRemoved: 2,
      otherMethodsAutomationReason: 'Preprints',
      otherMethodsOtherRemoved: 1,
      otherMethodsUniqueRecords: 17,
      stage1Included: 20,
      otherStage1Screened: 18,
      otherStage1Included: 8,
      otherMethodsNotRetrievedReasons: [{ reason: 'BROKEN_URL', count: 1 }],
      stage2ModelOnly: 10,
      stage2HumanReviewed: 8,
      stage2HumanOverridden: 1,
      stage2AnyCodeExclusionReasons: [{ code: 'EC-6', label: 'No eval', count: 12 }],
      otherMethodsExclusionReasons: [{ code: 'EC-7', label: 'Not edge', count: 5 }],
      otherStage2ModelOnly: 5,
      otherStage2HumanReviewed: 2,
      otherStage2HumanOverridden: 0,
      otherMethodsStage2AnyCodeExclusionReasons: [{ code: 'EC-7', label: 'Not edge', count: 5 }],
      databaseStudiesIncluded: 6,
      databaseReportsOfIncludedStudies: 6,
      otherMethodsReportsOfIncludedStudies: 3,
    });
    const fullCsv = generatePrismaCountsCsv(full);
    expect(countCsvDataRows(fullCsv)).toBe(43);
    expect(fullCsv).toContain('Preprints');
    const fullJson = JSON.parse(generatePrismaCountsJson(full));
    expect(fullJson.projectName).toBe('SLR Edge');
    expect(fullJson.stage2.otherMethods.anyCodeReasons).toHaveLength(1);
  });

  it('compileDecisionsLogMarkdown extracts D1-D10, D11-D12, D13+ and handles missing sections', () => {
    const emptyMd = compileDecisionsLogMarkdown({
      readmeMd: '# No decisions heading',
      d11d12Md: '',
      codebookV2DecisionsMd: '# No decisions',
    });
    expect(emptyMd).toContain('# Methodological Decisions Log (None)');
    expect(emptyMd).toContain('_D1–D10 section unavailable._');

    const fullMd = compileDecisionsLogMarkdown({
      readmeMd: '## 3. Decisions\r\n- D1: rule\n- D2a: sub\n- D2b: sub2\n- D10: last\n## 4. Next\nignored',
      d11d12Md: '## D11–D12\n- D11: x\n- D12: y',
      codebookV2DecisionsMd: '## Decisions\n- D13: z\n- D39: end\n## Still open: none',
    });
    expect(fullMd).toContain('# Methodological Decisions Log (D1–D39)');
    expect(fullMd).not.toContain('ignored');
  });

  it('buildProtocolFilesPackage and serializeProtocolFilesJson include hashes and fallback semver', () => {
    const pkg = buildProtocolFilesPackage(makeProtocol(true));
    expect(pkg.some((f) => f.path === 'protocol/codebook_v2.3.0.json')).toBe(true);
    expect(pkg.some((f) => f.path === 'protocol/protocol_hashes.json')).toBe(true);

    const fallbackJson = JSON.parse(serializeProtocolFilesJson(makeProtocol(false)));
    expect(fallbackJson.codebookVersion).toBe('1.4.1');
  });
});
