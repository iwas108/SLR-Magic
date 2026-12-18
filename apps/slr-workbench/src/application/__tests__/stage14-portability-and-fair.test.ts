import { describe, expect, it } from 'vitest';
import {
  exportSlrArchiveV2,
  exportSlrViewerSnapshotV2,
  importSlrArchiveV2,
} from '@/application/use-cases/archive-v2-use-cases';
import {
  buildFairAndManuscriptBundleFiles,
  exportFairManuscriptArtifact,
} from '@/application/use-cases/replication-bundle-fair-files';
import {
  buildConservedPrismaCounts,
  mapContractCriteriaToEligibility,
} from '@/application/use-cases/archive-v2-mappers';
import { computeProjectCodebookMetrics } from '@/application/use-cases/codebook-metrics-use-case';
import { toPortableRecords } from '@/application/use-cases/codebook-metrics-portable';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import { createContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createCustomProtocol } from '../use-cases/custom-protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';

describe('Stage 14: Lossless .slr-archive v2.0, .slr-viewer v2.0 & FAIR Bundle', () => {
  it('round-trips authors, venue, distinct IC/EC criteria, qaThresholds, qaRubric, amendments, consistencyRuns, and consensus precedence', async () => {
    const c = await createContainer({ dbPath: ':memory:' });
    try {
    const proj = createProject(c, { name: 'Lossless Archive Study', domainContext: 'edge_ai' });
    if (!proj.ok) throw new Error(proj.error);
    const projectId = proj.value.id;

    const proto = createCustomProtocol(c, projectId, {
      researchQuestions: [{ id: 'RQ1', question: 'How does Edge AI perform?' }],
      criteria: [
        { code: 'IC1', stage: 'STAGE_1_2_BOTH', title: 'Uses Edge AI', excludeIf: 'Exclude if not: Uses Edge AI' },
        { code: 'EC1', stage: 'STAGE_1_2_BOTH', title: 'Simulation only', excludeIf: 'Exclude simulation only' },
      ],
      codebookDefinition: {
        version: '1.0.0',
        fields: [{ key: 'hw', label: 'Hardware', description: 'MCU', type: 'enum', required: true, enumValues: ['ESP32'], requireQuoteGrounding: false }],
      },
    });
    if (!proto.ok) throw new Error(proto.error);
    const pvId = proto.value.id;
    c.protocols.updateDraft(projectId, {
      ...proto.value,
      qaThresholds: { highMin: 6, moderateMin: 4 },
      prompts: {
        ...proto.value.prompts,
        stage3: { ...proto.value.prompts.stage3, userPrompt: '**QA1 Rigor.** Clear rubric.' },
      },
    });

    const rec = createManualRecord(c, projectId, {
      title: 'Comma Author Paper',
      authors: 'Smith, John; Doe, Jane',
      year: '2025',
      venue: 'IEEE IoT Journal',
      doi: '10.1000/comma',
      abstract: 'Abstract text',
    });
    if (!rec.ok || !rec.value.recordId) throw new Error('record failed');
    const paperId = rec.value.recordId;

    c.hitlDecisions.insertDecision(projectId, {
      id: 'd-s1', projectId, protocolVersionId: pvId, paperId, stage: 1, reviewerId: 'human-1', track: 'TRACK_A_BLIND',
      decision: 'INCLUDE', rationale: 'S1', extracted: {}, quality: {}, verifiedQuotes: [],
      provenanceBadge: 'PENDING', signedAt: '2026-01-01T00:00:00.000Z',
    });
    c.hitlDecisions.insertDecision(projectId, {
      id: 'd-s4', projectId, protocolVersionId: pvId, paperId, stage: 4, reviewerId: 'human-1', track: 'TRACK_A_BLIND',
      decision: 'INCLUDE', rationale: 'S4 verified', extracted: { hw: 'ESP32' }, quality: { QA1: 2 },
      verifiedQuotes: [], provenanceBadge: 'HUMAN_VERIFIED', signedAt: '2026-01-02T00:00:00.000Z',
    });
    c.coding.insertAmendment(projectId, {
      id: 'am-1', projectId, fromProtocolVersion: pvId, toProtocolVersion: pvId,
      fieldId: 'hw', fromCode: 'MCU', newCode: 'ESP32', newLabel: 'ESP32', affectedRecordsCount: 1,
      rationale: 'Clarified target', author: 'researcher', createdAt: '2026-01-02T00:00:00.000Z',
    });
    c.modelConsistencyRuns.insertRun(projectId, {
      id: 'run-1', projectId, protocolVersionId: pvId, stage: 4, runGroupId: 'rg-1',
      modelProfileIds: ['m1', 'm2'], fleissKappa: 0.85, krippendorffAlpha: 0.84,
      percentAgreement: 0.92, quoteGroundingRate: 0.95, createdAt: '2026-01-02T00:00:00.000Z',
      summaryJson: '{}',
    });

    const exported = exportSlrArchiveV2({ ...c, consistencyRuns: c.modelConsistencyRuns }, projectId);
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    expect(exported.value.records[0]?.authors).toEqual(['Smith, John', 'Doe, Jane']);
    expect(exported.value.records[0]?.venue).toBe('IEEE IoT Journal');
    expect(exported.value.records[0]?.provenanceBadge).toBe('HUMAN_VERIFIED');
    expect(exported.value.protocols[0]?.inclusionCriteria).toEqual([{ id: 'IC1', text: 'Uses Edge AI' }]);
    expect(exported.value.protocols[0]?.exclusionCriteria).toEqual([{ id: 'EC1', text: 'Exclude simulation only' }]);
    expect(exported.value.protocols[0]?.qaRubric?.length).toBeGreaterThan(0);

    const imported = importSlrArchiveV2({ ...c, consistencyRuns: c.modelConsistencyRuns }, exported.value);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    const newProjId = imported.value.projectId;
    const newRecs = c.identification.listRecords(newProjId);
    expect(newRecs[0]?.venue).toBe('IEEE IoT Journal');
    expect(c.coding.listAmendments(newProjId)).toHaveLength(1);
    const newProtos = c.protocols.listByProject(newProjId);
    expect(newProtos[0]?.qaThresholds.highMin).toBe(6);
    expect(c.modelConsistencyRuns.listByProtocolStage(newProjId, newProtos[0]!.id)).toHaveLength(1);

    const snap = exportSlrViewerSnapshotV2({ ...c, consistencyRuns: c.modelConsistencyRuns }, {
      projectId, protocolVersionId: pvId, stage: 4,
    });
    expect(snap.ok).toBe(true);
    if (!snap.ok) return;
    expect(snap.value.amendments).toHaveLength(1);
    expect(snap.value.dataBlockSha256).toMatch(/^[a-f0-9]{64}$/);
    } finally {
      c.close();
    }
  });

  it('generates FAIR metadata, PRISMA checklist, Table 1, RIS, and CSL-JSON bundle entries', () => {
    const metrics = {
      projectName: 'FAIR Test',
      searchDateSummary: '2026-01-01',
      databasesSearchedCount: 1,
      databaseHitsReported: 5,
      databaseTotalIdentified: 5,
      databaseRecordsAfterPreRemoval: 5,
      databaseRecordsIdentified: 5,
      databaseDuplicatesRemoved: 0,
      databaseRecordsScreened: 5,
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      otherMethodsUniqueRecords: 0,
      otherMethodsReportsSought: 0,
      otherMethodsReportsNotRetrieved: 0,
      otherMethodsReportsAssessed: 0,
      otherMethodsReportsExcluded: 0,
      otherMethodsExclusionReasons: [],
      otherMethodsStudiesIncluded: 0,
      otherMethodsReportsOfIncludedStudies: 0,
      otherMethodsAdditionalReports: 0,
      stage1Screened: 5,
      stage1Excluded: 3,
      stage1Included: 2,
      stage1AwaitingHumanDecision: 0,
      stage1NotYetScreened: 0,
      stage1ExclusionReasons: [],
      fulltextReportsSought: 2,
      fulltextReportsNotRetrieved: 0,
      fulltextNotRetrievedReasons: [],
      fulltextReportsAssessed: 2,
      fulltextReportsExcluded: 1,
      stage2ExclusionReasons: [],
      stage3QualityAppraisalExcluded: 0,
      totalStudiesIncluded: 1,
      totalReportsOfIncludedStudies: 1,
      additionalReportsOfIncludedStudies: 0,
      studiesCodedInStage4: 1,
      awaitingStage1Screening: 0,
      awaitingRetrieval: 0,
      awaitingStage2Assessment: 0,
      totalAwaiting: 0,
      qaBandCounts: { high: 1, moderate: 0, low: 0, unassessed: 0 },
      rmnLatencyCounts: { R: 1, M: 0, N: 0 },
      reconciliation: { isConsistent: true, status: 'PASS', totalAwaiting: 0, databaseScreeningDiff: 0, retrievalDiff: 0, eligibilityDiff: 0 },
    } as unknown as Prisma2020FlowMetrics;

    const files = buildFairAndManuscriptBundleFiles({
      projectName: 'FAIR Test',
      protocolSemver: '1.0.0',
      hasFrozenProtocol: true,
      metrics,
      includedRows: [],
      codedStudiesCount: 1,
      humanVerifiedCount: 1,
      hasValidationRun: true,
      exportTimestamp: '2026-12-18T00:00:00.000Z',
      existingFiles: [{ path: 'prisma_counts.csv', content: 'a,b\n1,2', encoding: 'utf8' }],
    });
    const paths = files.map((f) => f.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'prisma_2020_checklist.md',
        'prisma_2020_checklist.csv',
        'table1_included_studies.md',
        'table1_included_studies.csv',
        'included_studies.ris',
        'included_studies.csl.json',
        'CITATION.cff',
        'datapackage.json',
      ]),
    );
  });

  it('exports individual FAIR manuscript artifacts and returns null for unknown types or missing project', async () => {
    const c = await createContainer({ dbPath: ':memory:' });
    try {
      const proj = createProject(c, { name: 'Artifact Export Test' });
      if (!proj.ok) throw new Error(proj.error);
      const pid = proj.value.id;
      expect(exportFairManuscriptArtifact(c, 'missing', 'table1_markdown')).toBeNull();
      expect(exportFairManuscriptArtifact(c, pid, 'unknown_type')).toBeNull();
      for (const t of [
        'table1_markdown',
        'table1_csv',
        'included_studies_ris',
        'included_studies_csl_json',
        'prisma_checklist_md',
        'prisma_checklist_csv',
        'citation_cff',
        'fair_datapackage',
      ]) {
        const res = exportFairManuscriptArtifact(c, pid, t);
        expect(res).not.toBeNull();
        expect(typeof res?.content).toBe('string');
      }
      const noProtoMetrics = computeProjectCodebookMetrics(c, pid);
      expect(noProtoMetrics.ok).toBe(true);
      const s1Counts = buildConservedPrismaCounts({
        rawRecords: [{ id: 'r1' } as never, { id: 'r2' } as never],
        stage: 1,
        stage1Decisions: [],
        activeStageDecisions: [{ paperId: 'r1', decision: 'INCLUDE' } as never],
      });
      expect(s1Counts.recordsExcludedTitleAbstract).toBe(1);
      const dupCrit = mapContractCriteriaToEligibility({
        inclusionCriteria: [{ id: 'IC1', text: 'A' }, { id: 'IC1', text: 'B' }],
        exclusionCriteria: [{ id: 'IC1', text: 'C' }],
      } as never);
      expect(dupCrit.map((x) => x.code)).toEqual(['IC1', 'IC1_1', 'IC1_2']);
      const portableExtra = toPortableRecords(
        [
          {
            id: 'cr-x',
            projectId: pid,
            recordId: 'r-x',
            protocolVersionId: 'pv',
            codebookVersion: '1.0.0',
            coderType: 'HUMAN',
            codingRole: 'FULL_REVIEW',
            status: 'VALID',
            supersededBy: null,
            studyStatus: 'VERIFIED',
            payload: {
              evidence: [{ id: 'e1', quote: 'Item quote', location: 'p.1', page: 1, quote_verified: 'FUZZY' }],
              fields: {
                items_f: { status: 'CODED', items: [{ metric_verbatim: 'Latency', evidence_ids: ['e1'] }] },
                nr_f: { status: 'NR', value: 'NR', evidence_ids: [] },
                nr_coded_f: { status: 'CODED', value: 'NR', evidence_ids: [] },
              },
            },
            derived: {},
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          } as never,
        ],
        { codebook_id: 'cb', version: '1.0.0', unit_of_analysis: 'study', global_rules: [], fields: [] },
        new Map(),
      );
      expect(portableExtra[0]?.extracted.items_f).toEqual(['Latency']);
      expect(portableExtra[0]?.extracted.nr_f).toBeUndefined();
      expect(portableExtra[0]?.extracted.nr_coded_f).toBe('CODED');
    } finally {
      c.close();
    }
  });
});
