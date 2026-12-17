import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import { listEligibleCanonicalRecordsForStage } from '../use-cases/run-stage-helper';
import {
  getStudyGroupingDetail,
  linkCompanionStudyRecord,
  unlinkCompanionStudyRecord,
} from '../use-cases/study-grouping-use-cases';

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

describe('D23 Study Grouping (Companion & Primary Reports)', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
  });

  it('enforces human Stage 2 inclusion and required rationale note when linking', async () => {
    const p = createProject(container, { name: 'Study Grouping Project', description: '' });
    if (!p.ok) throw new Error('project failed');
    const projectId = p.value.id;
    seedProtocolFromDocs(container, projectId);

    const r1 = createManualRecord(container, projectId, {
      title: 'Primary Journal Paper',
      year: '2025',
      doi: '10.1000/primary.1',
      authors: 'Smith, A.',
      venue: 'IEEE Trans',
    });
    const r2 = createManualRecord(container, projectId, {
      title: 'Companion Workshop Paper',
      year: '2024',
      doi: '10.1000/companion.1',
      authors: 'Smith, A.',
      venue: 'Workshop Conf',
    });
    if (!r1.ok || !r2.ok || !r1.value.recordId || !r2.value.recordId) throw new Error('records failed');
    const r1Id = r1.value.recordId;
    const r2Id = r2.value.recordId;

    // Attempting without note
    const noNoteRes = linkCompanionStudyRecord(container, projectId, {
      recordId: r2Id,
      primaryStudyRecordId: r1Id,
      note: '   ',
    });
    expect(noNoteRes.ok).toBe(false);
    if (!noNoteRes.ok) expect(noNoteRes.error).toContain('rationale note is required');

    // Attempting before human Stage 2 decisions
    const notIncludedRes = linkCompanionStudyRecord(container, projectId, {
      recordId: r2Id,
      primaryStudyRecordId: r1Id,
      note: 'Extended version',
    });
    expect(notIncludedRes.ok).toBe(false);
    if (!notIncludedRes.ok) expect(notIncludedRes.error).toContain('human Stage 2 INCLUDE');

    // Record human Stage 2 decisions for both
    recordHumanDecisions(container, projectId, r1Id);
    recordHumanDecisions(container, projectId, r2Id);

    // Now link succeeds
    const linkRes = linkCompanionStudyRecord(container, projectId, {
      recordId: r2Id,
      primaryStudyRecordId: r1Id,
      note: 'Journal version with full methodology and code',
    });
    expect(linkRes.ok).toBe(true);

    const updatedComp = container.identification.findRecordById(projectId, r2Id);
    expect(updatedComp?.primaryStudyRecordId).toBe(r1Id);

    // Detail check
    const detail = getStudyGroupingDetail(container, projectId, r2Id);
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.value.isCompanion).toBe(true);
      expect(detail.value.primaryRecord?.id).toBe(r1Id);
    }
  });

  it('excludes companion reports from Stage 3 and Stage 4 scope', async () => {
    const p = createProject(container, { name: 'Scope Exclusion Project', description: '' });
    if (!p.ok) throw new Error('project failed');
    const projectId = p.value.id;
    const proto = seedProtocolFromDocs(container, projectId);
    if (!proto.ok) throw new Error('proto failed');
    freezeProtocol(container, projectId, proto.value.id);

    const r1 = createManualRecord(container, projectId, { title: 'Primary Study 1', year: '2025' });
    const r2 = createManualRecord(container, projectId, { title: 'Companion Report 1', year: '2024' });
    if (!r1.ok || !r2.ok || !r1.value.recordId || !r2.value.recordId) throw new Error('records failed');
    const r1Id = r1.value.recordId;
    const r2Id = r2.value.recordId;

    // Attach PDFs
    const pdfBytes1 = await createSimpleTestPdf('Primary Study 1', 'Paper content with digital twin latency');
    const pdfBytes2 = await createSimpleTestPdf('Companion Report 1', 'Paper content with digital twin latency');
    await attachManualFullText(container, projectId, {
      recordId: r1Id,
      fileName: 'primary.pdf',
      rawContent: pdfBytes1,
    });
    await attachManualFullText(container, projectId, {
      recordId: r2Id,
      fileName: 'companion.pdf',
      rawContent: pdfBytes2,
    });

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

    // Before link: both are eligible for Stage 3 & Stage 4
    const eligibleBeforeS3 = listEligibleCanonicalRecordsForStage(container, projectId, 'STAGE_3');
    expect(eligibleBeforeS3.map((r) => r.id).sort()).toEqual([r1Id, r2Id].sort());

    // Link r2 as companion to r1
    const linkRes = linkCompanionStudyRecord(container, projectId, {
      recordId: r2Id,
      primaryStudyRecordId: r1Id,
      note: 'Conference antecedent',
    });
    expect(linkRes.ok).toBe(true);

    // After link: only primary r1 is eligible for Stage 3 & Stage 4
    const eligibleAfterS3 = listEligibleCanonicalRecordsForStage(container, projectId, 'STAGE_3');
    expect(eligibleAfterS3.map((r) => r.id)).toEqual([r1Id]);

    const eligibleAfterS4 = listEligibleCanonicalRecordsForStage(container, projectId, 'STAGE_4');
    expect(eligibleAfterS4.map((r) => r.id)).toEqual([r1Id]);

    // Review queue query for Stage 3 excludes companion
    const reviewItems = container.screening.getReviewQueuePage(projectId, {
      stage: 'STAGE_3',
      protocolVersionId: proto.value.id,
      filter: 'ALL_SCREENED',
      sort: 'NEWEST_RESULT',
      limit: 10,
    });
    expect(reviewItems.items.some((i) => i.record.id === r2Id)).toBe(false);

    // Unlink restores companion to Stage 3 / 4 eligibility
    const unlinkRes = unlinkCompanionStudyRecord(container, projectId, { recordId: r2Id });
    expect(unlinkRes.ok).toBe(true);

    const eligibleRestoredS3 = listEligibleCanonicalRecordsForStage(container, projectId, 'STAGE_3');
    expect(eligibleRestoredS3.map((r) => r.id).sort()).toEqual([r1Id, r2Id].sort());
  });
});
