import { describe, expect, it } from 'vitest';
import {
  buildReplicationManifest,
  generateEvidenceQuotesCsv,
  generateMethodsLogJson,
  generateScreeningLongCsv,
} from '../reporting/replication-bundle';

describe('domain/reporting/replication-bundle', () => {
  it('generates RFC 4180 compliant CSV for screening long format with proper escaping', () => {
    const csv = generateScreeningLongCsv([
      {
        recordId: 'rec-1',
        title: 'Edge Digital Twins in Agriculture, IoT & ML: A "Survey"',
        authors: 'Smith, J.; Doe, A.',
        year: 2024,
        doi: '10.1109/AGRI.2024.01',
        stage1Decision: 'INCLUDE',
        stage1Reason: null,
        stage1Quote: 'Digital twin prototype with real-time latency < 100 ms.',
        stage2Decision: 'INCLUDE',
        stage2Reason: null,
        stage3Decision: 'INCLUDE',
        stage3QaBand: 'HIGH',
        finalStatus: 'INCLUDED',
        finalStatusLabel: 'Included in review',
      },
      {
        recordId: 'rec-2',
        title: 'Simple Excluded Title',
        authors: null,
        year: null,
        doi: null,
        stage1Decision: 'EXCLUDE',
        stage1Reason: 'EC-1',
        stage1Quote: null,
        stage2Decision: null,
        stage2Reason: null,
        stage3Decision: null,
        stage3QaBand: null,
        finalStatus: 'EXCLUDED_STAGE_1',
        finalStatusLabel: 'Excluded at Title/Abstract screening (EC-1)',
      },
    ]);

    expect(csv).toContain('Record_ID,Identification_Arm,Title,Authors,Year,DOI');
    expect(csv).toContain('"Edge Digital Twins in Agriculture, IoT & ML: A ""Survey"""');
    expect(csv).toContain('"Smith, J.; Doe, A."');
    expect(csv).toContain('10.1109/AGRI.2024.01');
    expect(csv).toContain('EXCLUDED_STAGE_1');
  });

  it('generates RFC 4180 compliant CSV for evidence quotes', () => {
    const csv = generateEvidenceQuotesCsv([
      {
        recordId: 'rec-1',
        stage: 'STAGE1',
        criterionOrField: 'EC-1',
        codeOrDecision: 'EXCLUDE',
        quote: 'This paper is a conceptual position paper with no empirical trial.',
        pageNumber: 1,
      },
      {
        recordId: 'rec-2',
        stage: 'STAGE4',
        criterionOrField: 'physical_twin_type',
        codeOrDecision: 'EMULATED',
        quote: 'Hardware-in-the-loop emulation testbed, described in Section 3.',
        pageNumber: 5,
      },
    ]);

    expect(csv).toContain('Record_ID,Stage,Criterion_Or_Field,Code_Or_Decision,Verbatim_Quote,Page_Number');
    expect(csv).toContain('"Hardware-in-the-loop emulation testbed, described in Section 3."');
    expect(csv).toContain('5');
  });

  it('generates methods log JSON and builds replication manifest with SHA-256 hashes', () => {
    const logJson = generateMethodsLogJson([
      {
        stage: 'STAGE1',
        runId: 'run-1',
        protocolVersion: '1.0.0',
        promptHash: 'abc123hash',
        modelId: 'mock-provider',
        thinkingLevel: 'HIGH',
        startedAt: '2026-10-18T10:00:00Z',
        completedAt: '2026-10-18T10:05:00Z',
        recordsProcessed: 50,
        totalCostUsd: 0.12,
        promptTokensTotal: 50000,
        candidateTokensTotal: 10000,
      },
      {
        stage: 'STAGE1',
        runId: 'run-2',
        protocolVersion: '1.0.0',
        promptHash: 'abc123hash',
        modelId: 'mock-provider',
        thinkingLevel: 'HIGH',
        startedAt: '2026-10-18T09:00:00Z',
        completedAt: '2026-10-18T10:10:00Z',
        recordsProcessed: 20,
        totalCostUsd: 0.05,
        promptTokensTotal: 20000,
        candidateTokensTotal: 4000,
      },
      {
        stage: 'STAGE_4',
        runId: 'run-3',
        protocolVersion: '1.0.0',
        promptHash: 'abc123hash',
        modelId: 'mock-provider',
        thinkingLevel: 'HIGH',
        startedAt: '2026-10-18T11:00:00Z',
        completedAt: '2026-10-18T11:05:00Z',
        recordsProcessed: 10,
        totalCostUsd: 0.02,
        promptTokensTotal: 1000,
        candidateTokensTotal: 500,
      },
      {
        stage: 'STAGE_4',
        runId: 'run-4',
        protocolVersion: '1.0.0',
        promptHash: 'abc123hash',
        modelId: 'mock-provider',
        thinkingLevel: 'HIGH',
        startedAt: '2026-10-18T10:50:00Z',
        completedAt: '2026-10-18T11:10:00Z',
        recordsProcessed: 10,
        totalCostUsd: 0.02,
        promptTokensTotal: 1000,
        candidateTokensTotal: 500,
        tier: 'BATCH',
        temperature: 0.5,
        maxOutputTokens: 16384,
        protocolSha256: 'custom-sha',
        codebookVersion: 'v2.0.0',
        priceListDate: '2026-10-25',
      },
      {
        stage: 'STAGE2',
        runId: 'run-5',
        protocolVersion: '1.0.0',
        promptHash: 'abc123hash',
        modelId: 'mock-provider',
        thinkingLevel: 'NONE',
        startedAt: '2026-10-18T12:00:00Z',
        completedAt: '2026-10-18T12:05:00Z',
        recordsProcessed: 5,
        totalCostUsd: 0.01,
        promptTokensTotal: 500,
        candidateTokensTotal: 200,
      },
    ]);

    expect(logJson).toContain('"stage": "STAGE1"');
    expect(logJson).toContain('"stage": "STAGE_4"');
    expect(logJson).toContain('"stage": "STAGE2"');
    expect(logJson).toContain('"totalCostUsd": 0.17');
    const parsedLog = JSON.parse(logJson) as {
      stages: Array<{
        stage: string;
        modelId: string | string[];
        thinkingLevel: string | string[];
        temperature: number | number[];
        maxOutputTokens: number | number[];
        codebookVersion: string | string[];
        priceListDate: string | string[];
        numberOfCalls: number;
        protocolVersions: Array<{ version: string; sha256: string; numberOfCalls: number; totalCostUsd: number }>;
        protocolVersion?: unknown;
        protocolSha256?: unknown;
        tiersUsed: string[];
        tiers: Array<{ tier: string; numberOfCalls: number }>;
      }>;
    };
    const s4Stage = parsedLog.stages.find((s) => s.stage === 'STAGE_4');
    expect(s4Stage?.tiersUsed).toEqual(['Flex', 'Batch']);
    expect(s4Stage?.tiers).toHaveLength(2);
    expect(s4Stage?.protocolVersion).toBeUndefined();
    expect(s4Stage?.protocolSha256).toBeUndefined();
    expect(s4Stage?.protocolVersions).toHaveLength(2);
    expect(s4Stage?.protocolVersions.reduce((sum, pv) => sum + pv.numberOfCalls, 0)).toBe(s4Stage?.numberOfCalls);
    expect(s4Stage?.modelId).toBe('mock-provider');
    expect(s4Stage?.thinkingLevel).toBe('HIGH');
    expect(s4Stage?.temperature).toEqual([0.5, 1]);
    expect(s4Stage?.maxOutputTokens).toEqual([16384, 32768]);
    expect(s4Stage?.codebookVersion).toEqual(['v2.0.0', 'v1.0.0']);
    expect(s4Stage?.priceListDate).toEqual(['2026-10-25', '2026-10-22']);

    const manifest = buildReplicationManifest({
      projectId: 'proj-1',
      projectName: 'Digital Twin SLR',
      exportTimestamp: '2026-10-18T12:00:00Z',
      protocolVersion: '1.0.0',
      protocolSha256: 'protohash999',
      counts: {
        canonicalRecords: 50,
        stage1ScreenedRecords: 50,
        fulltextReportsAssessed: 30,
        studiesIncluded: 20,
        reportsOfIncludedStudies: 20,
        codingRecordsOfRecord: 20,
        otherMethodsRecordsIdentified: 0,
      },
      fileContents: [
        { path: 'methods_log.json', content: logJson, count: 1, unit: 'file' },
        { path: 'screening_long.csv', content: 'header\nrow1\n', count: 1, unit: 'rows' },
      ],
    });

    expect(manifest.manifestVersion).toBe('1.0');
    expect(manifest.projectId).toBe('proj-1');
    expect(manifest.files.length).toBe(2);
    expect(manifest.files[0]?.path).toBe('methods_log.json');
    expect(manifest.files[0]?.count).toBe(1);
    expect(manifest.files[0]?.unit).toBe('file');
    expect(manifest.files[0]?.sha256).toBeDefined();
    expect(manifest.files[0]?.sizeBytes).toBeGreaterThan(0);
  });

  it('supports sha256Override and sizeBytesOverride in buildReplicationManifest', () => {
    const manifest = buildReplicationManifest({
      projectId: 'p1',
      projectName: 'Proj',
      exportTimestamp: '2026-11-24T00:00:00Z',
      protocolVersion: '1.0.0',
      protocolSha256: 'abc',
      counts: {
        canonicalRecords: 1,
        stage1ScreenedRecords: 1,
        fulltextReportsAssessed: 1,
        studiesIncluded: 1,
        reportsOfIncludedStudies: 1,
        codingRecordsOfRecord: 1,
        otherMethodsRecordsIdentified: 0,
      },
      fileContents: [
        { path: 'prisma_2020_flow.svg', content: '<svg/>' },
        {
          path: 'prisma_2020_flow.pdf',
          content: 'base64-placeholder',
          sha256Override: '0'.repeat(64),
          sizeBytesOverride: 4242,
        },
      ],
    });
    expect(manifest.files[0]?.sizeBytes).toBe(6);
    expect(manifest.files[1]).toEqual({
      path: 'prisma_2020_flow.pdf',
      sha256: '0'.repeat(64),
      sizeBytes: 4242,
    });
  });
});
