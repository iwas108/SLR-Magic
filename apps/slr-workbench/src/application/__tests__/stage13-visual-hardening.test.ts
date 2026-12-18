import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CodingRecordEntity } from '@/domain/coding/types';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { Codebook } from '@/domain/protocol/codebook-types';
import type { ProtocolVersion } from '@/domain/protocol/protocol-version';
import { computeProjectCodebookMetrics } from '@/application/use-cases/codebook-metrics-use-case';
import { getTwinAnatomyScenes } from '@/application/use-cases/twin-anatomy-use-case';

function loadRepoFile(relPath: string): string {
  const direct = path.resolve(process.cwd(), relPath);
  const full = fs.existsSync(direct) ? direct : path.resolve(process.cwd(), '..', relPath);
  return fs.readFileSync(full, 'utf8');
}

const PROJECT = {
  id: 'proj-13',
  name: 'Stage 13 Hardening Study',
  shortCode: 'S13',
  activeProtocolVersionId: 'pv-13',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const REAL_CODEBOOK = JSON.parse(loadRepoFile('docs/codebook_v2_draft.json')) as Codebook;
const REAL_TEMPLATE_YAML = loadRepoFile('templates/edge-dt-anatomy.v2.yaml');

const PROTOCOL: ProtocolVersion = {
  id: 'pv-13',
  projectId: 'proj-13',
  semver: '1.0.0',
  status: 'FROZEN',
  prompts: {
    stage1: { systemPrompt: '', userPrompt: '' },
    stage2: { systemPrompt: '', userPrompt: '' },
    stage3: {
      systemPrompt: '',
      userPrompt: '**Q1 Rigor.** Clear.\n**Q2 Clarity.** Clear.\n**Q3 Reproducibility.** Clear.',
    },
    stage4: { systemPrompt: '', userPrompt: '' },
  },
  schemas: { stage1: {}, stage2: {}, stage3: {}, stage4: {} },
  codebook: {
    ...REAL_CODEBOOK,
    fields: [
      ...REAL_CODEBOOK.fields,
      {
        id: 'platform',
        section: 'Tech',
        question: 'Target platform',
        type: 'single_choice',
        codes: [
          { code: 'ESP32', label: 'ESP32' },
          { code: 'STM32', label: 'STM32' },
        ],
      },
    ],
  },
  createdAt: '2026-01-01T00:00:00.000Z',
} as unknown as ProtocolVersion;

function makeCoding(id: string, recordId: string, coderType: 'AI' | 'HUMAN', code: string): CodingRecordEntity {
  return {
    id,
    projectId: 'proj-13',
    recordId,
    protocolVersionId: 'pv-13',
    codebookVersion: REAL_CODEBOOK.version ?? '2.3.0',
    coderType,
    codingRole: 'FULL_REVIEW',
    status: 'VALID',
    supersededBy: null,
    studyStatus: coderType === 'HUMAN' ? 'VERIFIED' : 'DRAFT',
    payload: {
      evidence: [{ id: 'e1', quote: `Uses ${code}`, location: 'p.1', page: 1, quote_verified: 'EXACT' }],
      fields: { platform: { codes: [code], evidence_ids: ['e1'] } },
    },
    derived: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as unknown as CodingRecordEntity;
}

function makeRecord(id: string, title: string): CanonicalRecord {
  return {
    id,
    projectId: 'proj-13',
    title,
    authors: 'Doe, J.',
    year: 2025,
    venue: 'IEEE IoT',
    doi: `10.1000/${id}`,
    abstract: '',
    sourceDb: 'OpenAlex',
    searchArm: 'DATABASE',
    createdAt: '2026-01-01T00:00:00.000Z',
  } as unknown as CanonicalRecord;
}

describe('Stage 13: Visual Studio & Codebook Metrics Hardening', () => {
  it('deduplicates AI+HUMAN coding, applies Stage 3 QA + PRISMA + rubric max, and filters blind-locked records', () => {
    const codingRecords = [
      makeCoding('c-ai-1', 'r1', 'AI', 'ESP32'),
      makeCoding('c-hu-1', 'r1', 'HUMAN', 'STM32'),
      makeCoding('c-ai-2', 'r2', 'AI', 'ESP32'),
    ];
    const records = [makeRecord('r1', 'Paper 1'), makeRecord('r2', 'Paper 2 (Locked)')];

    const res = computeProjectCodebookMetrics(
      {
        projects: { findById: () => PROJECT } as never,
        protocols: { listByProject: () => [PROTOCOL], findById: () => PROTOCOL } as never,
        coding: { listAllCurrent: () => codingRecords, listAll: () => codingRecords } as never,
        identification: { listRecords: () => records } as never,
        validation: {
          listSamples: () => [
            { id: 's1', projectId: 'proj-13', sampleType: 'STAGE4_INDEPENDENT_CORE', targetSize: 1, supersededAt: null },
          ],
          listSampleMembers: () => [
            { id: 'm1', sampleId: 's1', projectId: 'proj-13', recordId: 'r2', status: 'ACTIVE', addedAt: '2026-01-01T00:00:00.000Z' },
          ],
        } as never,
        auditEvents: { listByProject: () => [] } as never,
        reporting: {
          getStage3QualityScoresByRecord: () => new Map([['r1', { Q1: 2, Q2: 2, Q3: 1 }]]),
          getPrismaFlowData: () => ({
            databaseSearches: [{ sourceDb: 'OpenAlex', count: 10 }],
            databaseHitsReported: 10,
            databaseRecordsAfterPreRemoval: 8,
            databaseDuplicatesRemoved: 2,
            otherMethodsRecordsIdentified: 0,
            otherMethodsDuplicatesRemoved: 0,
            stage1Decisions: [],
            retrievalEvents: [],
            stage2Decisions: [],
            stage3Decisions: [],
            finalIncludedRecordIds: new Set(['r1']),
            studyGroupingMap: new Map(),
            codedRecordIds: new Set(['r1']),
          }),
        } as never,
      },
      'proj-13',
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.totalCodedStudies).toBe(1);
    expect(res.value.portableRecords[0]?.id).toBe('r1');
    expect(res.value.portableRecords[0]?.extracted.platform).toEqual(['STM32']);
    expect(res.value.portableRecords[0]?.quality).toEqual({ Q1: 2, Q2: 2, Q3: 1 });
    expect(res.value.qaRubricMaxByKey).toEqual({ Q1: 2, Q2: 2, Q3: 2 });
    expect(res.value.prismaCounts.studiesIncludedInReview).toBe(1);
    expect(typeof res.value.prismaCounts.recordsScreened).toBe('number');
  });

  it('computes dynamic qaMaxTotal in getTwinAnatomyScenes from Stage 3 protocol rubric', () => {
    const codingRecords = [makeCoding('c1', 'r1', 'HUMAN', 'STM32')];
    const res = getTwinAnatomyScenes(
      {
        projects: { findById: () => PROJECT } as never,
        protocols: { listByProject: () => [PROTOCOL], findById: () => PROTOCOL } as never,
        coding: { listAllCurrent: () => codingRecords, listAll: () => codingRecords } as never,
        identification: { listRecords: () => [makeRecord('r1', 'Paper 1')] } as never,
        reporting: { getIncludedStudiesData: () => [] } as never,
        templateLoader: {
          listTemplateFiles: () => [
            { fileName: 'edge-dt-anatomy.v2.yaml', yamlText: REAL_TEMPLATE_YAML, sha256: 'abc12345' },
          ],
          readTemplateFileByName: () => ({
            fileName: 'edge-dt-anatomy.v2.yaml',
            yamlText: REAL_TEMPLATE_YAML,
            sha256: 'abc12345',
          }),
        } as never,
        validation: { listSamples: () => [], listSampleMembers: () => [] } as never,
        auditEvents: { listByProject: () => [] } as never,
        clock: { now: () => '2026-01-01T00:00:00.000Z' } as never,
        screening: { listStageResultsSummary: () => [], listHumanDecisions: () => [] } as never,
        fulltexts: { listByProject: () => [] } as never,
      },
      'proj-13',
      {
        preloaded: {
          dataset: {
            items: [
              {
                recordId: 'r1',
                shortId: 'r1',
                citationKey: 'Doe2025',
                title: 'Paper 1',
                year: 2025,
                codingRecord: codingRecords[0]!,
                coderType: 'HUMAN',
                companionRecordIds: [],
              },
            ],
            blindLockState: {
              lockedRecordIds: new Set(),
              reasonByRecordId: new Map(),
              preDrawLockActive: false,
              activeSampleLocked: false,
            },
            activeProtocolId: 'pv-13',
          } as never,
          includedRows: [],
          provenanceById: new Map(),
        },
      },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.scenes[0]?.qaMaxTotal).toBe(3);
  });
});
