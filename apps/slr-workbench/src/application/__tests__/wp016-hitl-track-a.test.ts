import { describe, expect, it } from 'vitest';
import { SignedConsensusBundleV2Schema } from '@slr-magic/contracts';
import { computeReviewBundleSha256 } from '@/domain/hitl/hitl-governance';
import { createContainer } from '@/infra/container';
import {
  computeTrackAInterRaterAgreement,
  exportBlindedReviewBundleV2,
  importSignedTrackAConsensus,
} from '../use-cases/hitl-track-a-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { updateProjectWorkflowConfig } from '../use-cases/project-workflow-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';

describe('WP-016 Track A Multi-Human .slr-review v2.0 Workflows', () => {
  it('exports blinded .slr-review v2.0 bundles, rejects tampering, computes Track A IRR, and imports signed consensus with project isolation', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const p1 = createProject(container, { name: 'Track A Primary' });
      const p2 = createProject(container, { name: 'Track A Isolated' });
      if (!p1.ok || !p2.ok) throw new Error('Project creation failed');

      const seed = seedProtocolFromDocs(container, p1.value.id);
      if (!seed.ok) throw new Error('Seed failed');
      const frozen = freezeProtocol(container, p1.value.id, seed.value.id);
      if (!frozen.ok) throw new Error('Freeze failed');

      const r1 = createManualRecord(container, p1.value.id, {
        title: 'Study One', authors: 'A.', year: '2025', doi: '10.1/one', abstract: 'Abstract 1',
      });
      const r2 = createManualRecord(container, p1.value.id, {
        title: 'Study Two', authors: 'B.', year: '2025', doi: '10.1/two', abstract: 'Abstract 2',
      });
      if (!r1.ok || !r2.ok || !r1.value.recordId || !r2.value.recordId) {
        throw new Error('Record creation failed');
      }
      const paperIds = [r1.value.recordId, r2.value.recordId];

      const bundleA = exportBlindedReviewBundleV2(container, {
        projectId: p1.value.id,
        protocolVersionId: seed.value.id,
        stage: 2,
        reviewerSlotId: 'reviewer-A',
        paperIds,
      });
      const bundleB = exportBlindedReviewBundleV2(container, {
        projectId: p1.value.id,
        protocolVersionId: seed.value.id,
        stage: 2,
        reviewerSlotId: 'reviewer-B',
        paperIds,
      });
      const bundleStage1 = exportBlindedReviewBundleV2(container, {
        projectId: p1.value.id,
        protocolVersionId: seed.value.id,
        stage: 1,
        reviewerSlotId: 'reviewer-s1',
        paperIds,
      });
      updateProjectWorkflowConfig(container, p1.value.id, {
        researchQuestions: [{ id: 'RQ1', text: 'Custom Track A RQ' }],
      });
      const bundleStage3 = exportBlindedReviewBundleV2(container, {
        projectId: p1.value.id,
        protocolVersionId: seed.value.id,
        stage: 3,
        reviewerSlotId: 'reviewer-s3',
        paperIds,
      });
      expect(bundleStage1.ok && bundleStage3.ok).toBe(true);
      if (bundleStage3.ok) {
        expect(bundleStage3.value.protocol.researchQuestions[0]?.question).toBe('Custom Track A RQ');
      }
      expect(bundleA.ok && bundleB.ok).toBe(true);
      if (!bundleA.ok || !bundleB.ok) return;

      expect(bundleA.value.protocol.exclusionCriteria.length).toBeGreaterThan(1);
      expect(bundleA.value.protocol.exclusionCriteria.some((c) => c.id === 'EC-4')).toBe(true);
      expect(bundleA.value.protocol.qaThresholds?.highMin).toBeGreaterThan(0);

      expect(Object.keys(bundleA.value.blindedRecords[0]!)).toEqual([
        'paperId',
        'title',
        'abstract',
        'year',
        'doi',
      ]);

      const withDecisions = (
        base: typeof bundleA.value,
        revId: string,
        d1: string,
        d2: string
      ) => {
        const makeDec = (idx: number, decision: string) => ({
          id: `d_${revId}_${idx + 1}`,
          projectId: p1.value.id,
          paperId: paperIds[idx]!,
          protocolVersionId: seed.value.id,
          reviewerId: revId,
          track: 'TRACK_A_BLIND' as const,
          stage: 2,
          decision,
          rationale: 'Checked criteria',
          extracted: {},
          quality: {},
          verifiedQuotes: [],
          provenanceBadge: 'HUMAN_VERIFIED' as const,
          signedAt: '2026-12-10T11:00:00Z',
        });
        const updated = { ...base, decisions: [makeDec(0, d1), makeDec(1, d2)] };
        return { ...updated, bundleSha256: computeReviewBundleSha256(updated as unknown as Record<string, unknown>) };
      };

      const completedA = withDecisions(bundleA.value, 'reviewer-A', 'INCLUDE', 'EXCLUDE');
      const completedB = withDecisions(bundleB.value, 'reviewer-B', 'INCLUDE', 'INCLUDE');

      const tampered = computeTrackAInterRaterAgreement(container, {
        projectId: p1.value.id,
        protocolVersionId: seed.value.id,
        stage: 2,
        reviewerBundles: [
          { ...completedA, bundleSha256: '0'.repeat(64) },
          completedB,
        ],
      });
      expect(tampered.ok).toBe(false);

      const irrRes = computeTrackAInterRaterAgreement(container, {
        projectId: p1.value.id,
        protocolVersionId: seed.value.id,
        stage: 2,
        reviewerBundles: [completedA, completedB],
      });
      expect(irrRes.ok).toBe(true);
      if (!irrRes.ok) return;
      expect(irrRes.value.percentAgreement).toBe(0.5);
      expect(irrRes.value.unanimousPaperIds).toEqual([paperIds[0]!]);
      expect(irrRes.value.disagreementPaperIds).toEqual([paperIds[1]!]);

      const consensusPayload = {
        schemaVersion: '2.0.0' as const,
        format: 'slr-review-consensus' as const,
        projectId: p1.value.id,
        protocolVersionId: seed.value.id,
        stage: 2,
        reviewerIds: ['reviewer-A', 'reviewer-B'],
        decisions: completedA.decisions.map((d, idx) => ({
          ...d,
          id: `consensus_${idx + 1}`,
          reviewerId: 'consensus-chair',
          decision: 'INCLUDE',
          rationale: 'Resolved consensus after Track A discussion',
        })),
        signedAt: '2026-12-10T12:00:00Z',
      };
      const signedConsensus = SignedConsensusBundleV2Schema.parse({
        ...consensusPayload,
        bundleSha256: computeReviewBundleSha256(consensusPayload as unknown as Record<string, unknown>),
      });

      const wrongProj = importSignedTrackAConsensus(container, {
        projectId: p2.value.id,
        bundle: signedConsensus,
      });
      expect(wrongProj.ok).toBe(false);

      const imported = importSignedTrackAConsensus(container, {
        projectId: p1.value.id,
        bundle: signedConsensus,
        cohortPaperIds: paperIds,
      });
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        expect(imported.value.importedCount).toBe(2);
        expect(imported.value.provenanceSummary.humanVerifiedCount).toBe(2);
      }
    } finally {
      container.close();
    }
  });
});
