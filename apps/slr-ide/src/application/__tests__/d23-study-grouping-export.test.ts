import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import {
  getStudyGroupingDetail,
  linkCompanionStudyRecord,
} from '../use-cases/study-grouping-use-cases';
import { exportCodingWideCsv } from '../use-cases/coding-amendment-use-cases';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import type { Stage4Payload } from '@/domain/coding/types';

function recordHumanDecisions(
  container: AppContainer,
  projectId: string,
  recordId: string
) {
  const nowIso = container.clock.nowIso();
  container.screening.insertHumanDecision(projectId, {
    id: `dec-s1-${recordId}`,
    projectId,
    recordId,
    stage: 'STAGE_1',
    mode: 'STANDARD',
    sampleId: null,
    decision: 'INCLUDE',
    primaryCode: 'NONE',
    allCodes: [],
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: 'Stage 1 include',
    protocolVersionId: null,
    createdAt: nowIso,
  });
  container.screening.insertHumanDecision(projectId, {
    id: `dec-s2-${recordId}`,
    projectId,
    recordId,
    stage: 'STAGE_2',
    mode: 'STANDARD',
    sampleId: null,
    decision: 'INCLUDE',
    primaryCode: 'NONE',
    allCodes: [],
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: 'Stage 2 include',
    protocolVersionId: null,
    createdAt: nowIso,
  });
}

describe('D23 Study Grouping (Stage 4 Export & PRISMA Accounting)', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
  });

  it('preserves pre-existing Stage 3/4 results on companion, excludes them from exports/PRISMA, and dual-cites in export', async () => {
    const p = createProject(container, { name: 'PreExisting Results Project', description: '' });
    if (!p.ok) throw new Error('project failed');
    const projectId = p.value.id;
    const proto = seedProtocolFromDocs(container, projectId);
    if (!proto.ok) throw new Error('proto failed');
    freezeProtocol(container, projectId, proto.value.id);

    const r1 = createManualRecord(container, projectId, {
      title: 'Primary Study Journal',
      year: '2025',
      doi: '10.1001/primary.doi',
    });
    const r2 = createManualRecord(container, projectId, {
      title: 'Companion Workshop',
      year: '2024',
      doi: '10.1001/companion.doi',
    });
    if (!r1.ok || !r2.ok || !r1.value.recordId || !r2.value.recordId) throw new Error('records failed');
    const r1Id = r1.value.recordId;
    const r2Id = r2.value.recordId;

    const pdfBytes1 = await createSimpleTestPdf('Primary Study Journal', 'Paper test content');
    const pdfBytes2 = await createSimpleTestPdf('Companion Workshop', 'Paper test content');
    await attachManualFullText(container, projectId, { recordId: r1Id, fileName: 'p.pdf', rawContent: pdfBytes1 });
    await attachManualFullText(container, projectId, { recordId: r2Id, fileName: 'c.pdf', rawContent: pdfBytes2 });

    container.fulltexts.insertRetrievalEvent(projectId, {
      id: `ret-${r1Id}`,
      projectId,
      recordId: r1Id,
      status: 'RETRIEVED',
      source: 'MANUAL',
      notRetrievedReason: null,
      fileId: null,
      detailJson: '{}',
      createdAt: container.clock.nowIso(),
    });
    container.fulltexts.insertRetrievalEvent(projectId, {
      id: `ret-${r2Id}`,
      projectId,
      recordId: r2Id,
      status: 'RETRIEVED',
      source: 'MANUAL',
      notRetrievedReason: null,
      fileId: null,
      detailJson: '{}',
      createdAt: container.clock.nowIso(),
    });

    recordHumanDecisions(container, projectId, r1Id);
    recordHumanDecisions(container, projectId, r2Id);

    const nowIso = container.clock.nowIso();
    // Simulate pre-existing Stage 3 human QA decision and Stage 4 coding record on companion r2
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-s3-comp',
      projectId,
      recordId: r2Id,
      stage: 'STAGE_3',
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: 'NONE',
      allCodes: [],
      qaScoresJson: JSON.stringify({}),
      qaTotal: 8,
      qaBand: 'HIGH',
      rationale: 'Pre-existing companion QA',
      protocolVersionId: proto.value.id,
      createdAt: nowIso,
    });

    const payload: Stage4Payload = {
      evidence: [],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: [] },
      },
    };
    container.coding.insertCodingRecord(projectId, {
      id: 'coding-comp',
      projectId,
      recordId: r2Id,
      coderType: 'HUMAN',
      coderId: 'human-user',
      protocolVersionId: proto.value.id,
      codebookVersion: '1.0.0',
      codebookSha256: 'sha-codebook',
      promptTemplateId: 'tpl',
      promptHash: 'hash',
      llmAuditLogId: null,
      payload,
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {
        status_LATENCY: 'N',
        status_MEMORY: 'N',
        status_ENERGY: 'N',
        status_THERMAL: 'N',
        status_NETWORK: 'N',
        status_COMPUTE_UTIL: 'N',
        status_SIZE_MASS: 'N',
        lowest_twin_tier: 'NR',
        agri_label: 'Non-agricultural',
        full_footprint: false,
        hil_flag: false,
      },
      status: 'VALID',
      supersededBy: null,
      createdAt: nowIso,
    });

    // Also record coding on primary r1
    container.coding.insertCodingRecord(projectId, {
      id: 'coding-primary',
      projectId,
      recordId: r1Id,
      coderType: 'HUMAN',
      coderId: 'human-user',
      protocolVersionId: proto.value.id,
      codebookVersion: '1.0.0',
      codebookSha256: 'sha-codebook',
      promptTemplateId: 'tpl',
      promptHash: 'hash',
      llmAuditLogId: null,
      payload,
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {
        status_LATENCY: 'R',
        status_MEMORY: 'N',
        status_ENERGY: 'N',
        status_THERMAL: 'N',
        status_NETWORK: 'N',
        status_COMPUTE_UTIL: 'N',
        status_SIZE_MASS: 'N',
        lowest_twin_tier: 'MCU',
        agri_label: 'Non-agricultural',
        full_footprint: false,
        hil_flag: false,
      },
      status: 'VALID',
      supersededBy: null,
      createdAt: nowIso,
    });

    // Now link r2 as companion to r1
    const linkRes = linkCompanionStudyRecord(container, projectId, {
      recordId: r2Id,
      primaryStudyRecordId: r1Id,
      note: 'Conference antecedent to primary journal',
    });
    expect(linkRes.ok).toBe(true);

    // Detail flags pre-existing Stage 3/4 results
    const detail = getStudyGroupingDetail(container, projectId, r2Id);
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.value.hasPreExistingStage3Or4Results).toBe(true);
    }

    // Stage 4 CSV export: excludes companion r2 row, and r1 includes companion DOIs and companion IDs!
    const wideCsv = exportCodingWideCsv(container, projectId);
    const wideLines = wideCsv.trim().split('\n');
    expect(wideLines[0]).toContain('companion_record_ids');
    expect(wideLines[0]).toContain('companion_dois');

    // Only primary r1 should be present in data rows
    const r1WideRow = wideLines.find((l) => l.startsWith(r1Id));
    expect(r1WideRow).toBeDefined();
    expect(r1WideRow).toContain(r2Id);
    expect(r1WideRow).toContain('10.1001/companion.doi');

    const r2WideRow = wideLines.find((l) => l.startsWith(r2Id));
    expect(r2WideRow).toBeUndefined(); // Excluded companion row!

    // PRISMA query accounting: 1 study included, 2 reports of included studies, 1 additional report
    const prismaData = container.reporting.getPrismaFlowData(projectId, proto.value.id);
    const prismaMetrics = computePrisma2020Flow(prismaData);
    expect(prismaMetrics.totalStudiesIncluded).toBe(1);
    expect(prismaMetrics.totalReportsOfIncludedStudies).toBe(2);
    expect(prismaMetrics.additionalReportsOfIncludedStudies).toBe(1);
    // Companion pre-existing QA is excluded from QA counts
    expect(prismaMetrics.qaBandCounts.high).toBe(0);
    expect(prismaMetrics.qaBandCounts.unassessed).toBe(1);
  });
});
