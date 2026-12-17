import { describe, expect, it } from 'vitest';
import { SlrArchiveV2Schema, SlrViewerSnapshotV2Schema } from '@slr-magic/contracts';
import {
  STUDIO_CHART_CATALOG,
  aggregateCodebookFieldMetrics,
  buildStudioChartOption,
  compileTemplate3dScene,
  renderPrisma2020Svg,
  renderTemplate2dFallbackSvg,
  validatePrisma2020,
} from '@slr-magic/visual';
import { createContainer } from '@/infra/container';
import {
  exportSlrArchiveV2,
  exportSlrViewerSnapshotV2,
  importSlrArchiveV2,
} from '../use-cases/archive-v2-use-cases';
import { createCustomProtocol } from '../use-cases/custom-protocol-use-cases';
import { pinEdgeCase } from '../use-cases/edge-case-use-cases';
import { createGroundTruthDataset } from '../use-cases/ground-truth-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { updateProjectWorkflowConfig } from '../use-cases/project-workflow-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol } from '../use-cases/protocol-use-cases';
import { updateRollingQcConfig } from '../use-cases/rolling-qc-use-cases';
import { matchLocalPdfToRecord } from '@/domain/reporting/local-pdf-matcher';
import { importSnapshotFromText } from '../../../../slr-viewer/src/lib/v2/importSnapshotV2';
import { hydrateWorkbenchDb } from '../../../../slr-viewer/src/lib/v2/hydrateWorkbenchDb';
import {
  M7_FULL_CODEBOOK,
  loadInterRaterModules,
  runTrackAStageRoundTrip,
  stage4AppraiseFixture,
} from './m7-cross-app-e2e-helpers';

describe('M7: Cross-App End-to-End Integration (@slr-magic/workbench -> inter-rater -> viewer -> visual)', () => {
  it('executes full v2.0 lifecycle across all 5 workspaces with SHA-256, PRISMA 13/13, 3D, and isolation parity', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const mods = await loadInterRaterModules();

    try {
      const p1 = createProject(container, {
        name: 'Climate Policy E2E',
        domainContext: 'environmental_policy',
      });
      const p2 = createProject(container, {
        name: 'Isolated Sibling Project',
        domainContext: 'biomedical_clinical',
      });
      if (!p1.ok || !p2.ok) throw new Error('Project creation failed');
      const projectId = p1.value.id;

      expect(
        updateProjectWorkflowConfig(container, projectId, {
          domainContext: 'environmental_policy',
          researchQuestions: [
            { id: 'RQ1', text: 'Which carbon pricing instruments reduce industrial emissions?' },
            { id: 'RQ2', text: 'What causal designs are used across jurisdictions?' },
          ],
        }).ok,
      ).toBe(true);

      const protoRes = createCustomProtocol(container, projectId, {
        codebookDefinition: M7_FULL_CODEBOOK,
        researchQuestions: [
          { id: 'RQ1', question: 'Which carbon pricing instruments reduce industrial emissions?' },
          { id: 'RQ2', question: 'What causal designs are used across jurisdictions?' },
        ],
        criteria: [
          {
            code: 'EC1',
            stage: 'STAGE_1_2_BOTH',
            title: 'Empirical causal study',
            excludeIf: 'Non-empirical editorial or simulation-only commentary',
          },
        ],
      });
      if (!protoRes.ok) throw new Error(protoRes.error);
      if (!freezeProtocol(container, projectId, protoRes.value.id).ok) {
        throw new Error('Freeze protocol failed');
      }
      const protocolVersionId = protoRes.value.id;

      container.coding.insertAmendment(projectId, {
        id: 'amend-m7-1',
        projectId,
        fromProtocolVersion: protocolVersionId,
        toProtocolVersion: protocolVersionId,
        fieldId: 'codebook.sectors',
        fromCode: 'Energy',
        newCode: 'Power',
        newLabel: 'Power Sector',
        rationale: 'Standardize sector label post-pilot',
        author: 'chair-lead',
        affectedRecordsCount: 2,
        createdAt: '2026-12-13T10:00:00Z',
      });

      const r1 = createManualRecord(container, projectId, {
        title: 'Carbon Tax Effects on European Steel Manufacturing',
        authors: 'Muller H; Weber L',
        year: '2025',
        doi: '10.5555/climate.001',
        abstract: 'Difference-in-differences evaluation over 8 years.',
      });
      const r2 = createManualRecord(container, projectId, {
        title: 'Regional Cap-and-Trade in Power and Transport',
        authors: 'Chen Y; Kim S',
        year: '2024',
        doi: '10.5555/climate.002',
        abstract: 'Panel quasi-experimental evaluation over 6 years.',
      });
      const r3 = createManualRecord(container, projectId, {
        title: 'Editorial Perspective on Global Climate Treaties',
        authors: 'Adams P',
        year: '2023',
        doi: '10.5555/climate.003',
        abstract: 'Editorial opinion piece with no empirical data.',
      });
      if (!r1.ok || !r2.ok || !r3.ok || !r1.value.recordId || !r2.value.recordId || !r3.value.recordId) {
        throw new Error('Manual record creation failed');
      }
      const allPaperIds = [r1.value.recordId, r2.value.recordId, r3.value.recordId];
      const includedPaperIds = [r1.value.recordId, r2.value.recordId];

      expect(
        createGroundTruthDataset(container, projectId, {
          name: 'Climate Pilot GT',
          stage: 'STAGE_1',
          source: 'MANUAL',
          items: [
            {
              id: 'gt-item-1',
              recordId: r1.value.recordId,
              title: 'Carbon Tax Effects on European Steel Manufacturing',
              abstract: 'Difference-in-differences evaluation over 8 years.',
              expectedDecision: 'INCLUDE',
            },
            {
              id: 'gt-item-2',
              recordId: r3.value.recordId,
              title: 'Editorial Perspective on Global Climate Treaties',
              abstract: 'Editorial opinion piece with no empirical data.',
              expectedDecision: 'EXCLUDE',
            },
          ],
        }).ok,
      ).toBe(true);

      expect(
        pinEdgeCase(container, projectId, {
          recordId: r3.value.recordId,
          title: 'Editorial Perspective on Global Climate Treaties',
          reason: 'Borderline policy commentary without empirical data',
          expectedDecision: 'EXCLUDE',
          stage: 'STAGE_1',
          source: 'MANUAL',
        }).ok,
      ).toBe(true);

      expect(
        updateRollingQcConfig(container, projectId, {
          batchSize: 2,
          fnAlertThreshold: 0.05,
          stage: 'STAGE_1',
        }).ok,
      ).toBe(true);

      // Track A Stages 1, 3, and 4 round-trips via @slr-magic/inter-rater
      await runTrackAStageRoundTrip(container, mods, {
        projectId, protocolVersionId, stage: 1, paperIds: allPaperIds,
        appraiseFn: (slot, pid) =>
          pid === r3.value.recordId
            ? slot === 'rev-alice'
              ? { Human_Decision: 'Exclude', Human_EC_Trigger: 'EC1', Human_Rationale: 'Editorial' }
              : { Human_Decision: 'Include', Human_Rationale: 'Needs closer look' }
            : { Human_Decision: 'Include', Human_Rationale: 'Empirical climate study' },
        resolutions: {
          [r3.value.recordId]: {
            decision: 'EXCLUDE', rationale: '[EC1] Editorial commentary',
            extracted: { _exclusionCode: 'EC1' }, quality: {}, verifiedQuotes: [],
          },
        },
      });
      await runTrackAStageRoundTrip(container, mods, {
        projectId, protocolVersionId, stage: 3, paperIds: includedPaperIds,
        appraiseFn: () => ({
          Human_Decision: 'Include', Human_Rationale: 'Passes QA thresholds',
          Human_QA_Scores: {
            'QA-1': { value: 1, evidence: 'Clear empirical aims' },
            'QA-2': { value: 1, evidence: 'Identification strategy documented' },
          },
        }),
        resolutions: {},
      });
      await runTrackAStageRoundTrip(container, mods, {
        projectId, protocolVersionId, stage: 4, paperIds: includedPaperIds,
        appraiseFn: (_slot, pid) => stage4AppraiseFixture(pid === r1.value.recordId),
        resolutions: {},
      });

      // IDE -> SLR-Viewer .slr-viewer v2.0 Snapshot & Full @slr-magic/visual + Viewer Pipeline
      const snapRes = exportSlrViewerSnapshotV2(
        { ...container, coding: container.coding },
        { projectId, protocolVersionId, stage: 4 },
      );
      expect(snapRes.ok).toBe(true);
      if (!snapRes.ok) throw new Error(snapRes.error);
      expect(SlrViewerSnapshotV2Schema.safeParse(snapRes.value).success).toBe(true);

      const viewerImport = await importSnapshotFromText(JSON.stringify(snapRes.value));
      expect(viewerImport.ok).toBe(true);
      if (!viewerImport.ok) throw new Error(viewerImport.error.message);
      const snapshot = viewerImport.snapshot;
      expect(snapshot.amendments).toHaveLength(1);
      expect(snapshot.protocol.researchQuestions).toHaveLength(2);
      expect(snapshot.provenanceSummary.totalIncluded).toBe(2);
      expect(snapshot.provenanceSummary.humanVerifiedCount).toBe(2);

      const firstRec = snapshot.records.find((r) => r.id === r1.value.recordId)!;
      expect(firstRec.extracted.policy_instrument).toBe('Carbon Tax');
      expect(firstRec.quality['QA-1']).toBeDefined();
      expect(firstRec.verifiedQuotes?.[0]?.pageNumber).toBe(3);

      const prismaCountsFull = {
        identifiedDatabases: snapshot.prismaCounts.identifiedDatabases ?? 0, identifiedRegisters: snapshot.prismaCounts.identifiedRegisters ?? 0,
        identifiedOtherMethods: snapshot.prismaCounts.identifiedOtherMethods ?? 0, duplicatesRemoved: snapshot.prismaCounts.duplicatesRemoved ?? 0,
        automationIneligible: snapshot.prismaCounts.automationIneligible ?? 0, otherRemovedBeforeScreening: snapshot.prismaCounts.otherRemovedBeforeScreening ?? 0,
        recordsScreened: snapshot.prismaCounts.recordsScreened ?? 0, recordsExcludedTitleAbstract: snapshot.prismaCounts.recordsExcludedTitleAbstract ?? 0,
        reportsSoughtForRetrieval: snapshot.prismaCounts.reportsSoughtForRetrieval ?? 0, reportsNotRetrieved: snapshot.prismaCounts.reportsNotRetrieved ?? 0,
        reportsAssessedForEligibility: snapshot.prismaCounts.reportsAssessedForEligibility ?? 0, reportsExcludedWithReasons: {},
        studiesIncludedInReview: snapshot.prismaCounts.studiesIncludedInReview ?? 0, snowballingAdded: snapshot.prismaCounts.snowballingAdded ?? 0,
      };
      const prismaValidation = validatePrisma2020(prismaCountsFull);
      expect(prismaValidation.valid).toBe(true);
      expect(prismaValidation.invariantCount).toBe(13);
      expect(snapshot.prismaCounts.identifiedDatabases).toBe(3);
      expect(snapshot.prismaCounts.recordsExcludedTitleAbstract).toBe(1);
      expect(snapshot.prismaCounts.studiesIncludedInReview).toBe(2);
      expect(renderPrisma2020Svg(prismaCountsFull)).toContain('13/13 PASS');

      const hydratedDb = hydrateWorkbenchDb(snapshot);
      expect(hydratedDb.prisma.svg).toContain('Identification of studies via databases and registers');
      expect(hydratedDb.codebookMetrics).toBeTruthy();

      const metrics = aggregateCodebookFieldMetrics(snapshot.records, snapshot.protocol.codebook.fields[1]!);
      expect(Math.round(metrics.metrics.reduce((acc, m) => acc + m.tagSharePct, 0) * 10) / 10).toBe(100);
      expect(STUDIO_CHART_CATALOG).toHaveLength(19);
      for (const chart of STUDIO_CHART_CATALOG) {
        const opt = buildStudioChartOption(chart.id, {
          records: snapshot.records,
          fields: snapshot.protocol.codebook.fields,
          primaryFieldKey: 'sectors',
          numericFieldKey: 'sample_years',
        });
        expect(Array.isArray(opt.series)).toBe(true);
      }

      for (const layout of ['grid_pillars', 'cluster_spheres', 'temporal_ribbon'] as const) {
        const scene = compileTemplate3dScene(
          {
            templateId: `m7-${layout}`,
            title: `Climate Policy (${layout})`,
            primaryAxisFieldKey: 'policy_instrument',
            layout,
            palette: ['#2563eb', '#16a34a'],
          },
          snapshot.records,
          snapshot.protocol.codebook.fields,
        );
        expect(scene.nodes.length).toBeGreaterThan(0);
        expect(renderTemplate2dFallbackSvg(scene)).toContain('<svg');
      }

      expect(firstRec.verifiedQuotes?.some((q) => q.pageNumber === 3 && q.quoteText.includes('14%'))).toBe(true);
      const matched = matchLocalPdfToRecord(
        { fileName: `${firstRec.id}.pdf`, sha256: 'abc' },
        [{ recordId: firstRec.id, shortId: firstRec.id, title: firstRec.title, expectedFiles: [{ fileName: `${firstRec.id}.pdf`, fileSha256: 'abc', pageCount: 1, sizeBytes: 1024 }], derivativeSha256s: [] }],
      );
      expect(matched.recordId).toBe(firstRec.id);

      const archiveRes = exportSlrArchiveV2({ ...container, coding: container.coding }, projectId);
      if (!archiveRes.ok) throw new Error(archiveRes.error);
      expect(SlrArchiveV2Schema.safeParse(archiveRes.value).success).toBe(true);
      expect(archiveRes.value.amendments).toHaveLength(1);
      expect(importSlrArchiveV2({ ...container, coding: container.coding }, archiveRes.value).ok).toBe(true);
      expect(
        exportSlrViewerSnapshotV2(
          { ...container, coding: container.coding },
          { projectId: p2.value.id, protocolVersionId, stage: 4 },
        ).ok,
      ).toBe(false);
    } finally {
      await container.close();
    }
  });
});
