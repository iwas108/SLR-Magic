import { describe, expect, it } from 'vitest';
import {
  SlrViewerSnapshotV2Schema,
  type CodebookDefinition,
} from '@slr-magic/contracts';
import {
  STUDIO_CHART_CATALOG,
  aggregateCodebookFieldMetrics,
  buildStudioChartOption,
  compileTemplate3dScene,
  renderTemplate2dFallbackSvg,
  validatePrisma2020,
} from '@slr-magic/visual';
import { computeReviewBundleSha256 } from '@/domain/hitl/hitl-governance';
import { createContainer } from '@/infra/container';
import {
  exportSlrArchiveV2,
  exportSlrViewerSnapshotV2,
  importSlrArchiveV2,
} from '../use-cases/archive-v2-use-cases';
import { createCustomProtocol } from '../use-cases/custom-protocol-use-cases';
import { exportAuthoritativeCohort } from '../use-cases/hitl-shared';
import {
  computeTrackAInterRaterAgreement,
  exportBlindedReviewBundleV2,
} from '../use-cases/hitl-track-a-use-cases';
import { adjudicateOrVerifyPaperTrackB } from '../use-cases/hitl-track-b-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol } from '../use-cases/protocol-use-cases';

const CODEBOOK: CodebookDefinition = {
  version: '2.0.0',
  fields: [
    {
      key: 'study_design',
      label: 'Study Design',
      description: 'Clinical study design',
      type: 'multi_enum',
      required: true,
      enumValues: ['RCT', 'COHORT'],
      requireQuoteGrounding: true,
    },
    {
      key: 'sample_size',
      label: 'Sample Size',
      description: 'Number of enrolled patients',
      type: 'number_with_unit',
      required: true,
      unit: 'patients',
      requireQuoteGrounding: false,
    },
  ],
};

describe('WP-024: Cross-Package E2E (Track A + Track B + Visual + Archive v2.0)', () => {
  it('executes full v2.0 pipeline across projects, HITL tracks, @slr-magic/visual, and .slr-archive/.slr-viewer', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const p1 = createProject(container, {
        name: 'Clinical E2E Primary',
        domainContext: 'biomedical_clinical',
      });
      const p2 = createProject(container, {
        name: 'Clinical E2E Isolated',
        domainContext: 'biomedical_clinical',
      });
      if (!p1.ok || !p2.ok) throw new Error('Project creation failed');
      const projectId = p1.value.id;

      const protoRes = createCustomProtocol(container, projectId, {
        codebookDefinition: CODEBOOK,
        researchQuestions: [{ id: 'RQ1', question: 'What clinical designs are reported?' }],
      });
      if (!protoRes.ok) throw new Error(protoRes.error);
      const frozen = freezeProtocol(container, projectId, protoRes.value.id);
      if (!frozen.ok) throw new Error(frozen.error);
      const protocolVersionId = protoRes.value.id;

      const r1 = createManualRecord(container, projectId, {
        title: 'Randomized Trial of Device A',
        authors: 'Smith J; Doe A',
        year: '2025',
        doi: '10.1000/rct-1',
        abstract: 'A randomized trial with 120 patients.',
      });
      const r2 = createManualRecord(container, projectId, {
        title: 'Prospective Cohort Study B',
        authors: 'Lee K',
        year: '2024',
        doi: '10.1000/cohort-2',
        abstract: 'A cohort study with 85 patients.',
      });
      if (!r1.ok || !r2.ok || !r1.value.recordId || !r2.value.recordId) {
        throw new Error('Manual record creation failed');
      }
      const paperIds = [r1.value.recordId, r2.value.recordId];

      // Track B: AI PROPOSALs stay non-authoritative until human adjudication
      container.llmProposals.insertProposal(projectId, {
        id: 'prop-1',
        projectId,
        paperId: paperIds[0]!,
        protocolVersionId,
        stage: 2,
        modelProfileId: 'ollama-qwen',
        runGroupId: 'rg-e2e',
        authority: 'PROPOSAL',
        decision: 'INCLUDE',
        rationale: 'Meets clinical criteria',
        extracted: {},
        quality: {},
        quoteSpans: [{ fieldKey: 'ic1', pageNumber: 1, quoteText: '120 patients', verified: true }],
        groundingStatus: 'VERIFIED',
        schemaValid: true,
        tokenUsageJson: '{}',
        costUsd: 0,
        createdAt: '2026-12-10T10:00:00Z',
      });

      const beforeHuman = exportAuthoritativeCohort(container, {
        projectId,
        protocolVersionId,
        stage: 2,
        cohortPaperIds: paperIds,
      });
      expect(beforeHuman.ok).toBe(true);
      if (beforeHuman.ok) {
        expect(beforeHuman.value.decisions).toHaveLength(0);
      }

      const adj = adjudicateOrVerifyPaperTrackB(container, {
        projectId,
        protocolVersionId,
        stage: 2,
        paperId: paperIds[0]!,
        reviewerId: 'lead-researcher',
        decision: 'INCLUDE',
        rationale: 'Verified RCT inclusion',
        extracted: { study_design: ['RCT'], sample_size: 120 },
        quality: { rigor: 5 },
        verifiedQuotes: [{ fieldKey: 'study_design', pageNumber: 1, quoteText: '120 patients', verified: true }],
      });
      expect(adj.ok).toBe(true);

      // Track A: Blinded .slr-review v2.0 bundles + IRR + cross-project isolation
      const bA = exportBlindedReviewBundleV2(container, {
        projectId,
        protocolVersionId,
        stage: 2,
        reviewerSlotId: 'rev-A',
        paperIds,
      });
      const bB = exportBlindedReviewBundleV2(container, {
        projectId,
        protocolVersionId,
        stage: 2,
        reviewerSlotId: 'rev-B',
        paperIds,
      });
      if (!bA.ok || !bB.ok) throw new Error('Blinded export failed');

      const signBundle = (base: typeof bA.value, revId: string) => {
        const updated = {
          ...base,
          decisions: paperIds.map((pid, idx) => ({
            id: `dec_${revId}_${idx}`,
            projectId,
            paperId: pid,
            protocolVersionId,
            reviewerId: revId,
            track: 'TRACK_A_BLIND' as const,
            stage: 2,
            decision: idx === 0 ? 'INCLUDE' : 'EXCLUDE',
            rationale: 'Blinded review',
            extracted: {},
            quality: {},
            verifiedQuotes: [],
            provenanceBadge: 'HUMAN_VERIFIED' as const,
            signedAt: '2026-12-10T11:00:00Z',
          })),
        };
        return {
          ...updated,
          bundleSha256: computeReviewBundleSha256(updated as unknown as Record<string, unknown>),
        };
      };

      const irr = computeTrackAInterRaterAgreement(container, {
        projectId,
        protocolVersionId,
        stage: 2,
        reviewerBundles: [signBundle(bA.value, 'rev-A'), signBundle(bB.value, 'rev-B')],
      });
      expect(irr.ok).toBe(true);

      const isolatedCheck = exportSlrViewerSnapshotV2(container, {
        projectId: p2.value.id,
        protocolVersionId,
        stage: 2,
      });
      expect(isolatedCheck.ok).toBe(false);

      // Export .slr-viewer v2.0 snapshot & feed directly into @slr-magic/visual
      const snapRes = exportSlrViewerSnapshotV2(container, {
        projectId,
        protocolVersionId,
        stage: 2,
      });
      expect(snapRes.ok).toBe(true);
      if (!snapRes.ok) throw new Error(snapRes.error);
      expect(SlrViewerSnapshotV2Schema.safeParse(snapRes.value).success).toBe(true);
      const firstExported = snapRes.value.records.find((r) => r.id === paperIds[0]!);
      expect(firstExported?.rationale).toBe('Verified RCT inclusion');
      expect(firstExported?.extracted).toEqual({ study_design: ['RCT'], sample_size: 120 });
      expect(firstExported?.quality).toEqual({ rigor: 5 });
      expect(firstExported?.verifiedQuotes).toHaveLength(1);

      const enrichedRecords = snapRes.value.records.map((rec, idx) => ({
        ...rec,
        extracted: idx === 0 ? { study_design: ['RCT'], sample_size: 120 } : { study_design: ['COHORT'], sample_size: 85 },
      }));
      const metrics = aggregateCodebookFieldMetrics(enrichedRecords, snapRes.value.protocol.codebook.fields[0]!);
      expect(metrics.metrics).toHaveLength(2);
      expect(STUDIO_CHART_CATALOG).toHaveLength(19);
      for (const desc of STUDIO_CHART_CATALOG) {
        const opt = buildStudioChartOption(desc.id, {
          records: enrichedRecords,
          fields: snapRes.value.protocol.codebook.fields,
          primaryFieldKey: 'study_design',
          numericFieldKey: 'sample_size',
        });
        expect(Array.isArray(opt.series)).toBe(true);
      }

      const prisma = validatePrisma2020({
        identifiedDatabases: 10,
        identifiedRegisters: 0,
        identifiedOtherMethods: 0,
        duplicatesRemoved: 2,
        automationIneligible: 0,
        otherRemovedBeforeScreening: 0,
        recordsScreened: 8,
        recordsExcludedTitleAbstract: 6,
        reportsSoughtForRetrieval: 2,
        reportsNotRetrieved: 0,
        reportsAssessedForEligibility: 2,
        reportsExcludedWithReasons: { 'Wrong design': 1 },
        studiesIncludedInReview: 1,
      });
      expect(prisma.valid).toBe(true);

      const scene = compileTemplate3dScene(
        {
          templateId: 'e2e-tpl',
          title: 'Clinical Study Design',
          primaryAxisFieldKey: 'study_design',
          layout: 'grid_pillars',
          palette: ['#2563eb', '#16a34a'],
        },
        enrichedRecords,
        snapRes.value.protocol.codebook.fields,
      );
      expect(renderTemplate2dFallbackSvg(scene)).toContain('<svg');

      // Round-trip .slr-archive v2.0
      const archiveRes = exportSlrArchiveV2(container, projectId);
      if (!archiveRes.ok) throw new Error(archiveRes.error);
      const imported = importSlrArchiveV2(container, archiveRes.value);
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        expect(imported.value.importedProtocols).toBe(1);
        expect(imported.value.importedRecords).toBe(2);
        expect(imported.value.importedDecisions).toBe(5);
        expect(container.protocols.listByProject(imported.value.projectId)).toHaveLength(1);
        expect(container.identification.listRecords(imported.value.projectId)).toHaveLength(2);
      }
    } finally {
      await container.close();
    }
  });
});
