import { describe, expect, it } from 'vitest';
import { validatePrisma2020 } from '@slr-magic/visual';
import type { CodingRecordEntity } from '@/domain/coding/types';
import { createContainer } from '@/infra/container';
import { exportSlrViewerSnapshotV2 } from '../use-cases/archive-v2-use-cases';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { mirrorHumanCodingToHitl, mirrorHumanScreeningToHitl } from '../use-cases/hitl-sync-bridge';
import { submitHumanStage1Decision, submitHumanStage3Decision } from '../use-cases/review-use-cases';

describe('T1: Human Authority Bridge (ReviewScreen + CodingScreen -> hitl_decisions -> .slr-viewer)', () => {
  it('mirrors human screening, QA, and Stage 4 coding with quotes into hitl_decisions and conserved PRISMA 13/13 snapshots', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const proj = createProject(container, { name: 'T1 Authority Bridge', domainContext: 'engineering_edge_dt' });
      if (!proj.ok) throw new Error('Project creation failed');
      const projectId = proj.value.id;

      const seeded = seedProtocolFromDocs(container, projectId);
      if (!seeded.ok) throw new Error(seeded.error);
      const frozen = freezeProtocol(container, projectId, seeded.value.id);
      if (!frozen.ok) throw new Error(frozen.error);
      const pvId = seeded.value.id;

      const r1 = createManualRecord(container, projectId, {
        title: 'Edge Predictive DT on ESP32-S3',
        authors: 'Muller H',
        year: '2025',
        doi: '10.5555/t1.001',
        abstract: 'Empirical evaluation on 512 KB SRAM MCU.',
      });
      const r2 = createManualRecord(container, projectId, {
        title: 'Non-Empirical Commentary',
        authors: 'Adams P',
        year: '2024',
        doi: '10.5555/t1.002',
        abstract: 'Opinion essay.',
      });
      if (!r1.ok || !r2.ok || !r1.value.recordId || !r2.value.recordId) {
        throw new Error('Record creation failed');
      }

      const s1Inc = submitHumanStage1Decision(container, projectId, {
        recordId: r1.value.recordId,
        stage: 'STAGE_1',
        mode: 'STANDARD',
        decision: 'INCLUDE',
        exclusionCodes: [],
        rationale: 'Meets empirical DT scope',
        protocolVersionId: pvId,
      });
      const s1Exc = submitHumanStage1Decision(container, projectId, {
        recordId: r2.value.recordId,
        stage: 'STAGE_1',
        mode: 'STANDARD',
        decision: 'EXCLUDE',
        exclusionCodes: ['EC-2'],
        rationale: 'Non-empirical essay',
        protocolVersionId: pvId,
      });
      expect(s1Inc.ok).toBe(true);
      expect(s1Exc.ok).toBe(true);

      const s3Qa = submitHumanStage3Decision(container, projectId, {
        recordId: r1.value.recordId,
        mode: 'STANDARD',
        qaScores: {
          QA1: 1,
          QA2: 1,
          QA3: 1,
          QA4: 1,
          QA5: 0.5,
          QA6: 1,
          QA7: 1,
          QA8: 1,
        },
        rationale: 'Solid empirical bench',
        protocolVersionId: pvId,
      });
      expect(s3Qa.ok).toBe(true);

      const firstField = seeded.value.codebook.fields[0]!;
      const firstCode = firstField.codes?.[0]?.code ?? 'PRIMARY';
      const savedCoding = reviewCodingRecord(container, {
        projectId,
        recordId: r1.value.recordId,
        protocolVersionId: pvId,
        reviewerId: 'human-lead',
        payload: {
          evidence: [
            {
              id: 'ev1',
              page: 2,
              location: 'Page 2, Section 2',
              quote: 'Runs on ESP32-S3 with 512 KB SRAM.',
            },
          ],
          fields: {
            [firstField.id]: {
              codes: [firstCode],
              evidence_ids: ['ev1'],
            },
          },
        },
      });
      expect(savedCoding.coderType).toBe('HUMAN');
      expect(savedCoding.payload.evidence.length).toBeGreaterThanOrEqual(1);

      const snapRes = exportSlrViewerSnapshotV2(
        { ...container, coding: container.coding },
        { projectId, protocolVersionId: pvId, stage: 4 },
      );
      expect(snapRes.ok).toBe(true);
      if (!snapRes.ok) throw new Error(snapRes.error);

      const first = snapRes.value.records.find((r) => r.id === r1.value.recordId)!;
      expect(first.finalDecision).toBe('INCLUDE');
      expect(first.provenanceBadge).toBe('HUMAN_VERIFIED');
      expect(first.verifiedQuotes?.some((q) => q.pageNumber === 2 && q.quoteText.includes('ESP32-S3'))).toBe(true);
      expect(first.quality['QA1']).toBe(1);
      expect(snapRes.value.dataBlockSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(snapRes.value.workbench?.schemaVersion).toBe('slr-workbench-archive/2.0');
      expect((snapRes.value.workbench?.prisma as { svg?: string })?.svg).toContain('Identification of studies via databases and registers');
      expect(snapRes.value.workbench?.codebookMetrics).toBeTruthy();

      const prisma = validatePrisma2020({
        identifiedDatabases: snapRes.value.prismaCounts.identifiedDatabases!,
        identifiedRegisters: 0,
        identifiedOtherMethods: 0,
        duplicatesRemoved: 0,
        automationIneligible: 0,
        otherRemovedBeforeScreening: 0,
        recordsScreened: snapRes.value.prismaCounts.recordsScreened!,
        recordsExcludedTitleAbstract: snapRes.value.prismaCounts.recordsExcludedTitleAbstract!,
        reportsSoughtForRetrieval: snapRes.value.prismaCounts.reportsSoughtForRetrieval!,
        reportsNotRetrieved: 0,
        reportsAssessedForEligibility: snapRes.value.prismaCounts.reportsAssessedForEligibility!,
        reportsExcludedWithReasons: {},
        studiesIncludedInReview: snapRes.value.prismaCounts.studiesIncludedInReview!,
      });
      expect(prisma.valid).toBe(true);

      // Revising Stage 3 QA & Stage 4 FULL_REVIEW upserts cleanly; BLIND_CORE_CHECK does not overwrite
      const s3QaRevised = submitHumanStage3Decision(container, projectId, {
        recordId: r1.value.recordId,
        mode: 'STANDARD',
        qaScores: { QA1: 1, QA2: 1, QA3: 1, QA4: 1, QA5: 1, QA6: 1, QA7: 1, QA8: 1 },
        rationale: 'Updated QA score',
        protocolVersionId: pvId,
      });
      expect(s3QaRevised.ok).toBe(true);

      reviewCodingRecord(container, {
        projectId,
        recordId: r1.value.recordId,
        protocolVersionId: pvId,
        reviewerId: 'human-lead',
        codingRole: 'FULL_REVIEW',
        payload: {
          evidence: [{ id: 'ev1', page: 3, location: 'Page 3', quote: 'Updated latency 4.2 ms on ESP32-S3.' }],
          fields: { [firstField.id]: { codes: [firstCode], evidence_ids: ['ev1'] } },
        },
      });
      reviewCodingRecord(container, {
        projectId,
        recordId: r1.value.recordId,
        protocolVersionId: pvId,
        reviewerId: 'blind-reviewer',
        codingRole: 'BLIND_CORE_CHECK',
        payload: {
          evidence: [{ id: 'evb', page: 5, location: 'Page 5', quote: 'Blind core quote should stay isolated.' }],
          fields: { [firstField.id]: { codes: [firstCode], evidence_ids: ['evb'] } },
        },
      });

      const s4Hitl = container.hitlDecisions
        .listByProtocolStage(projectId, pvId, 4)
        .filter((d) => d.paperId === r1.value.recordId);
      expect(s4Hitl).toHaveLength(1);
      expect(s4Hitl[0]!.verifiedQuotes[0]?.quoteText).toContain('Updated latency 4.2 ms');
    } finally {
      await container.close();
    }
  });

  it('covers Stage 2/3 screening and Stage 4 measurement/item_list extraction branches in hitl-sync-bridge', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const p = createProject(container, { name: 'T1 Branches' });
      if (!p.ok) throw new Error('Project creation failed');
      const pid = p.value.id;
      const seeded = seedProtocolFromDocs(container, pid);
      if (!seeded.ok) throw new Error(seeded.error);
      const pvId = seeded.value.id;

      mirrorHumanScreeningToHitl({}, pid, {
        id: 'd0', projectId: pid, recordId: 'r0', stage: 'STAGE_2', mode: 'STANDARD', sampleId: null, decision: 'INCLUDE',
        primaryCode: null, allCodes: [], rationale: '', qaScoresJson: null, qaTotal: null, qaBand: null,
        protocolVersionId: pvId, createdAt: '2026-01-01T00:00:00Z',
      });
      mirrorHumanScreeningToHitl(container, pid, {
        id: 'd1', projectId: pid, recordId: 'r1', stage: 'STAGE_2', mode: 'STANDARD', sampleId: null, decision: 'INCLUDE',
        primaryCode: null, allCodes: [], rationale: '', qaScoresJson: '{bad', qaTotal: null, qaBand: null,
        protocolVersionId: null, createdAt: '2026-01-01T00:00:00Z',
      }, null);
      mirrorHumanScreeningToHitl(container, pid, {
        id: 'd2', projectId: pid, recordId: 'r1', stage: 'STAGE_2', mode: 'STANDARD', sampleId: null, decision: 'INCLUDE',
        primaryCode: null, allCodes: [], rationale: '', qaScoresJson: '{bad', qaTotal: null, qaBand: null,
        protocolVersionId: pvId, createdAt: '2026-01-01T00:00:00Z',
      });
      mirrorHumanScreeningToHitl(container, pid, {
        id: 'd3', projectId: pid, recordId: 'r2', stage: 'STAGE_3', mode: 'STANDARD', sampleId: null, decision: 'INCLUDE',
        primaryCode: null, allCodes: [], rationale: 'QA', qaScoresJson: '{invalid', qaTotal: null, qaBand: null,
        protocolVersionId: pvId, createdAt: '2026-01-01T00:00:00Z',
      });

      const baseRecord = {
        id: 'cr1', projectId: pid, recordId: 'r1', protocolVersionId: pvId,
        coderType: 'HUMAN' as const, coderId: '', codebookVersion: '1.0.0', codebookSha256: 'abc',
        promptTemplateId: 'stage4_system', promptHash: 'h', llmAuditLogId: null,
        validation: { status: 'VALID' as const, flags: [], unverifiedQuotes: [] },
        derived: {} as CodingRecordEntity['derived'],
        studyStatus: 'VERIFIED' as const, status: 'VALID' as const, codingRole: 'FULL_REVIEW' as const,
        supersededBy: null, createdAt: '2026-01-01T00:00:00Z',
        payload: {
          evidence: [
            { id: 'ev1', location: 'page 4', quote: 'Quoted on page 4' },
            { id: 'ev2', location: 'Sec 1', quote: '   ' },
          ],
          fields: {
            m1: { status: 'CODED' as const, value: '5.2', unit: 'ms', evidence_ids: ['ev1'] },
            m2: { status: 'NR' as const, value: '', unit: '', evidence_ids: [] },
            il: { status: 'CODED' as const, items: [{ metric_verbatim: 'L1', evidence_ids: ['ev1'] }, { dimension: 'MEM' }, {}] },
          },
        },
      };
      mirrorHumanCodingToHitl(container, pid, { ...baseRecord, coderType: 'AI' }, seeded.value.codebook);
      mirrorHumanCodingToHitl(container, pid, { ...baseRecord, protocolVersionId: '' }, seeded.value.codebook);
      mirrorHumanCodingToHitl(container, pid, baseRecord, seeded.value.codebook);

      const s2 = container.hitlDecisions.listByProtocolStage(pid, pvId, 2);
      const s4 = container.hitlDecisions.listByProtocolStage(pid, pvId, 4);
      expect(s2).toHaveLength(1);
      expect(s4).toHaveLength(1);
      expect(s4[0]!.extracted['m1']).toBe('5.2 ms');
      expect(s4[0]!.verifiedQuotes[0]?.pageNumber).toBe(4);
    } finally {
      await container.close();
    }
  });
});
